import { Router, type Request } from 'express';
import { z } from 'zod';
import { Prisma, prisma } from '../../lib/prisma.js';
import { body, id, idParam, query } from '../../lib/validate.js';
import { badRequest, conflict, HttpError, notFound } from '../../lib/http.js';
import { publicUser } from '../../lib/auth.js';
import { audit, AUDIT_ACTIONS } from '../../lib/audit.js';
import { can } from '../../lib/permissions.js';
import { authUserSelect, requirePermission } from '../../middleware/auth.js';
import { imageSelect, pickImage, productListInclude, serializeDetailProduct, sortSizes } from '../catalog/serialize.js';
import { assertSlugFree, uniqueSkus } from './catalog-tools.js';
import { orderInclude, PAID_STATUSES, serializeOrder } from '../orders/serialize.js';
import { ORDER_STATUSES as STATUSES, transitionError, type OrderStatusName as Status } from '../orders/transitions.js';
import { cancelUnpaidOrder, refundOrder } from '../payments/service.js';
import { bakongUsage } from '../payments/bakong.js';
import { config } from '../../config.js';
import { mediaRouter } from './media.js';
import { analyticsRouter } from './analytics.js';
import { adminLooksRouter } from './looks.js';
import { assistantInsightsRouter } from '../assistant/insights-routes.js';
import { assertDistinctVariants, auditProductCreated, checkNewProduct, createProduct, imageInput, productSchema, replaceImages, stockChanged, variantSchema, variantUpdateSchema } from './product-create.js';

export const adminRouter = Router();
// Everyone here is back-office staff; each route then requires its own permission.
adminRouter.use(requirePermission('admin:access'));
adminRouter.use(mediaRouter);
adminRouter.use(analyticsRouter);
adminRouter.use('/looks', adminLooksRouter);
adminRouter.use('/assistant', assistantInsightsRouter);

/* ---------- Shared list helpers ---------- */

const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(5).max(100).default(20),
  dir: z.enum(['asc', 'desc']).default('desc'),
  q: z.string().trim().max(120).optional(),
};
const ids = z.array(id).min(1, 'Select at least one row').max(200);
const pagination = (page: number, limit: number, total: number) => ({ page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
/** Escape LIKE wildcards in user search text. */
const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

adminRouter.get('/stats', async (req, res) => {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [revenue, orders, customers, products, lowStock, recent] = await Promise.all([
    prisma.order.aggregate({ where: { status: { in: [...PAID_STATUSES] }, createdAt: { gte: since } }, _sum: { totalCents: true } }),
    prisma.order.count({ where: { createdAt: { gte: since } } }),
    prisma.user.count({ where: { role: 'CUSTOMER' } }),
    prisma.product.count({ where: { active: true } }),
    prisma.productVariant.findMany({
      where: { stock: { lte: 3 }, product: { active: true } },
      include: { product: { select: { id: true, name: true, slug: true, art: true, images: { orderBy: { sortOrder: 'asc' }, select: imageSelect } } } },
      orderBy: { stock: 'asc' },
      take: 8,
    }),
    prisma.order.findMany({ include: orderInclude, orderBy: { createdAt: 'desc' }, take: 6 }),
  ]);
  res.json({
    revenue30dCents: can(req.auth!.user.role, 'reports:view') ? (revenue._sum.totalCents ?? 0) : null,
    orders30d: orders,
    customers,
    activeProducts: products,
    lowStock: lowStock.map((v) => ({
      id: v.id,
      productId: v.product.id,
      product: v.product.name,
      slug: v.product.slug,
      art: v.product.art,
      image: pickImage(v.product.images, v.color),
      color: v.color,
      colorHex: v.colorHex,
      size: v.size,
      stock: v.stock,
    })),
    recentOrders: recent.map((o) => serializeOrder(o)),
  });
});

/* ---------- Products ---------- */

const PRODUCT_SORTS = {
  created: (dir: Prisma.SortOrder) => [{ createdAt: dir }],
  updated: (dir: Prisma.SortOrder) => [{ updatedAt: dir }],
  name: (dir: Prisma.SortOrder) => [{ name: dir }],
  price: (dir: Prisma.SortOrder) => [{ priceCents: dir }, { name: 'asc' as const }],
} satisfies Record<string, (dir: Prisma.SortOrder) => Prisma.ProductOrderByWithRelationInput[]>;

adminRouter.get('/products', requirePermission('products:read'), async (req, res) => {
  const q = query(
    req,
    z.object({
      ...pageQuery,
      category: z.string().max(64).optional(),
      status: z.enum(['all', 'active', 'archived']).default('all'),
      stock: z.enum(['all', 'low', 'out']).default('all'),
      sort: z.enum(['created', 'updated', 'name', 'price', 'stock']).default('created'),
    }),
  );
  const base: Prisma.ProductWhereInput = {};
  if (q.q) {
    base.OR = [
      { name: { contains: q.q, mode: 'insensitive' } },
      { slug: { contains: q.q, mode: 'insensitive' } },
      { variants: { some: { sku: { contains: q.q, mode: 'insensitive' } } } },
    ];
  }
  if (q.category) base.categoryId = q.category;
  if (q.stock === 'low') base.variants = { some: { stock: { lte: 3 } } };
  if (q.stock === 'out') base.variants = { every: { stock: 0 } };
  const where: Prisma.ProductWhereInput = { ...base, ...(q.status !== 'all' ? { active: q.status === 'active' } : {}) };

  const skip = (q.page - 1) * q.limit;
  const [total, active, archived] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.count({ where: { ...base, active: true } }),
    prisma.product.count({ where: { ...base, active: false } }),
  ]);

  let products;
  if (q.sort === 'stock') {
    // Sort by total stock across variants: group, page the ids, then load those products.
    const groups = await prisma.productVariant.groupBy({
      by: ['productId'],
      where: { product: where },
      _sum: { stock: true },
      orderBy: [{ _sum: { stock: q.dir } }, { productId: 'asc' }],
      skip,
      take: q.limit,
    });
    const found = await prisma.product.findMany({ where: { id: { in: groups.map((g) => g.productId) } }, include: { ...productListInclude, category: true } });
    products = groups.map((g) => found.find((p) => p.id === g.productId)!).filter(Boolean);
  } else {
    products = await prisma.product.findMany({
      where,
      include: { ...productListInclude, category: true },
      orderBy: PRODUCT_SORTS[q.sort](q.dir),
      skip,
      take: q.limit,
    });
  }

  res.json({
    products: products.map((p) => {
      const firstColor = p.variants[0];
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        priceCents: p.priceCents,
        compareAtCents: p.compareAtCents,
        active: p.active,
        featured: p.featured,
        isNew: p.isNew,
        art: p.art,
        colorHex: firstColor?.colorHex ?? '#CCCCCC',
        image: pickImage(p.images, firstColor?.color),
        imageCount: p.images.length,
        category: { id: p.category.id, name: p.category.name, slug: p.category.slug },
        colorsCount: new Set(p.variants.map((v) => v.color)).size,
        variantsCount: p.variants.length,
        totalStock: p.variants.reduce((s, v) => s + v.stock, 0),
        lowVariants: p.variants.filter((v) => v.stock <= 3).length,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    }),
    pagination: pagination(q.page, q.limit, total),
    counts: { all: active + archived, active, archived },
  });
});

adminRouter.post('/products/bulk', requirePermission('products:write'), async (req, res) => {
  const data = body(req, z.object({ ids, action: z.enum(['activate', 'archive', 'feature', 'unfeature', 'delete']) }));
  const where = { id: { in: data.ids } };
  const logBulk = (detail: string) =>
    audit(req, { action: 'product.bulk', summary: `Bulk ${data.action}: ${detail}`, entityType: 'Product', metadata: { action: data.action, ids: data.ids } });
  if (data.action !== 'delete') {
    const patch = { activate: { active: true }, archive: { active: false }, feature: { featured: true }, unfeature: { featured: false } }[data.action];
    const r = await prisma.product.updateMany({ where, data: patch });
    await logBulk(`${r.count} product(s)`);
    return res.json({ updated: r.count });
  }
  // Products that appear in orders are archived instead of deleted, so order history stays intact.
  const used = await prisma.orderItem.findMany({ where: { productId: { in: data.ids } }, select: { productId: true }, distinct: ['productId'] });
  const usedIds = used.map((u) => u.productId!).filter(Boolean);
  const result = await prisma.$transaction(async (tx) => {
    const archived = await tx.product.updateMany({ where: { id: { in: usedIds } }, data: { active: false } });
    const deleted = await tx.product.deleteMany({ where: { id: { in: data.ids.filter((x) => !usedIds.includes(x)) } } });
    return { archived: archived.count, deleted: deleted.count };
  });
  await logBulk(`${result.deleted} deleted, ${result.archived} archived (have orders)`);
  res.json(result);
});

adminRouter.get('/products/:id', requirePermission('products:read'), async (req, res) => {
  const p = await prisma.product.findUnique({ where: { id: idParam(req.params.id) }, include: productListInclude });
  if (!p) throw notFound('Product');
  res.json({ product: { ...serializeDetailProduct(p), categoryId: p.categoryId } });
});

adminRouter.post('/products', requirePermission('products:write'), async (req, res) => {
  const input = body(req, productSchema);
  await checkNewProduct(input);
  const p = await prisma.$transaction((tx) => createProduct(tx, input));
  await auditProductCreated(req, p);
  res.status(201).json({ product: serializeDetailProduct(p) });
});

const productUpdateSchema = productSchema.partial().extend({ variants: z.array(variantUpdateSchema).min(1, 'Add at least one variant').max(200).optional() });

adminRouter.patch('/products/:id', requirePermission('products:write'), async (req, res) => {
  const pid = idParam(req.params.id);
  const { variants, images, ...data } = body(req, productUpdateSchema);
  const existing = await prisma.product.findUnique({ where: { id: pid }, include: { variants: true, images: { orderBy: { sortOrder: 'asc' } } } });
  if (!existing) throw notFound('Product');
  if (variants) assertDistinctVariants(variants);
  if (data.slug && data.slug !== existing.slug) await assertSlugFree(data.slug, pid);
  const slug = data.slug ?? existing.slug;
  const p = await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id: pid }, data });
    if (variants) {
      // Upsert by (color, size); remove variants no longer listed (order history keeps snapshots).
      const keep = new Set(variants.map((v) => `${v.color}|${v.size}`));
      const toRemove = existing.variants.filter((v) => !keep.has(`${v.color}|${v.size}`));
      if (toRemove.length) await tx.productVariant.deleteMany({ where: { id: { in: toRemove.map((v) => v.id) } } });
      const has = new Set(existing.variants.map((v) => `${v.color}|${v.size}`));
      const added = variants.filter((v) => !has.has(`${v.color}|${v.size}`));
      const skus = added.length ? await uniqueSkus(tx, slug, added) : [];
      const skuOf = new Map(added.map((v, i) => [`${v.color}|${v.size}`, skus[i]!]));
      for (const { stockWas, ...v } of variants) {
        const key = `${v.color}|${v.size}`;
        if (skuOf.has(key)) {
          await tx.productVariant.create({ data: { ...v, productId: pid, sku: skuOf.get(key)! } });
        } else if (stockWas === undefined) {
          await tx.productVariant.update({ where: { productId_color_size: { productId: pid, color: v.color, size: v.size } }, data: { colorHex: v.colorHex, stock: v.stock } });
        } else if (v.stock === stockWas) {
          // Stock untouched in the editor: keep the live number (orders may have reserved units meanwhile).
          await tx.productVariant.update({ where: { productId_color_size: { productId: pid, color: v.color, size: v.size } }, data: { colorHex: v.colorHex } });
        } else {
          const r = await tx.productVariant.updateMany({ where: { productId: pid, color: v.color, size: v.size, stock: stockWas }, data: { colorHex: v.colorHex, stock: v.stock } });
          if (r.count === 0) {
            const now = await tx.productVariant.findUniqueOrThrow({ where: { productId_color_size: { productId: pid, color: v.color, size: v.size } }, select: { stock: true } });
            throw stockChanged(v, now.stock);
          }
        }
      }
    }
    if (images) await replaceImages(tx, pid, images, data.name ?? existing.name);
    return tx.product.findUniqueOrThrow({ where: { id: pid }, include: productListInclude });
  });
  const written = variants?.map(({ stockWas, ...v }) => {
    const before = existing.variants.find((x) => x.color === v.color && x.size === v.size);
    return before && stockWas !== undefined && v.stock === stockWas ? { ...v, stock: before.stock } : v;
  });
  await auditProductEdit(req, existing, data, written, images);
  res.json({ product: serializeDetailProduct(p) });
});

const MAX_PRODUCT_PHOTOS = 12;

/**
 * Add new colourways to an existing product (e.g. the AI spotted that a new upload is the Oxford Shirt in Navy).
 * Each new colour gets the product's existing sizes with stock 0, and the photos are appended, tagged with their colour.
 */
adminRouter.post('/products/:id/colorways', requirePermission('products:write'), async (req, res) => {
  const pid = idParam(req.params.id);
  const data = body(
    req,
    z.object({
      assetIds: z.array(id).min(1, 'Add at least one photo').max(MAX_PRODUCT_PHOTOS),
      colors: z.array(z.object({ name: z.string().trim().min(1).max(40), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1A1A1A') })).min(1).max(8),
      /** Colour name per photo (same order as assetIds); defaults to the first colour. */
      imageColors: z.array(z.string().trim().max(40).nullable()).max(MAX_PRODUCT_PHOTOS).optional(),
      /** Alt text per photo (same order as assetIds). */
      alts: z.array(z.string().trim().max(200).nullable()).max(MAX_PRODUCT_PHOTOS).optional(),
    }),
  );
  const product = await prisma.product.findUnique({ where: { id: pid }, include: { variants: true, images: { orderBy: { sortOrder: 'asc' } } } });
  if (!product) throw notFound('Product');

  // Colours: reuse the product's own spelling for ones it already has; add the rest.
  const canonical = new Map(product.variants.map((v) => [v.color.toLowerCase(), v.color]));
  const newColors: { name: string; hex: string }[] = [];
  for (const c of data.colors) {
    const key = c.name.toLowerCase();
    if (canonical.has(key)) continue;
    canonical.set(key, c.name);
    newColors.push({ name: c.name, hex: c.hex.toUpperCase() });
  }
  const sizes = sortSizes(product.variants.map((v) => v.size));

  const assetIds = [...new Set(data.assetIds)].filter((a) => !product.images.some((i) => i.assetId === a));
  const assets = await prisma.mediaAsset.findMany({ where: { id: { in: assetIds } } });
  if (assets.length !== assetIds.length) throw badRequest('One of the photos no longer exists. Upload it again.', { fields: { assetIds: 'Upload missing photos again' } });
  if (product.images.length + assetIds.length > MAX_PRODUCT_PHOTOS) {
    throw badRequest(`${product.name} already has ${product.images.length} photos. A product can have up to ${MAX_PRODUCT_PHOTOS}.`);
  }
  const firstColor = canonical.get(data.colors[0]!.name.toLowerCase())!;
  const tagFor = (assetId: string) => {
    const i = data.assetIds.indexOf(assetId);
    const wanted = data.imageColors?.[i];
    return (wanted && canonical.get(wanted.toLowerCase())) || firstColor;
  };

  const p = await prisma.$transaction(async (tx) => {
    const rows = newColors.flatMap((c) => sizes.map((size) => ({ color: c.name, colorHex: c.hex, size })));
    if (rows.length) {
      const skus = await uniqueSkus(tx, product.slug, rows);
      await tx.productVariant.createMany({ data: rows.map((r, i) => ({ ...r, productId: pid, stock: 0, sku: skus[i]! })) });
    }
    if (assetIds.length) {
      const start = (product.images.at(-1)?.sortOrder ?? -1) + 1;
      await tx.productImage.createMany({
        data: assetIds.map((assetId, i) => {
          const a = assets.find((x) => x.id === assetId)!;
          const color = tagFor(assetId);
          const alt = data.alts?.[data.assetIds.indexOf(assetId)];
          return {
            productId: pid,
            assetId: a.id,
            url: a.url,
            width: a.width,
            height: a.height,
            blurDataUrl: a.blurDataUrl,
            transparent: a.transparent,
            color,
            alt: alt || `${product.name} in ${color}`,
            sortOrder: start + i,
          };
        }),
      });
    }
    await tx.product.update({ where: { id: pid }, data: { updatedAt: new Date() } });
    return tx.product.findUniqueOrThrow({ where: { id: pid }, include: productListInclude });
  });

  const added = newColors.map((c) => c.name);
  await audit(req, {
    action: 'product.updated',
    summary: `${product.name}: ${added.length ? `added ${added.join(', ')} (${added.length * sizes.length} variants, stock 0)` : 'no new colours'}${assetIds.length ? `, ${assetIds.length} photo(s)` : ''}`,
    entityType: 'Product',
    entityId: pid,
    metadata: { addedColors: added, sizes, photos: assetIds.length },
  });
  res.status(201).json({ product: serializeDetailProduct(p), added: { colors: added, variants: added.length * sizes.length, photos: assetIds.length } });
});

/** Soft delete: products referenced by orders are archived rather than removed. */
adminRouter.delete('/products/:id', requirePermission('products:write'), async (req, res) => {
  const pid = idParam(req.params.id);
  const used = await prisma.orderItem.count({ where: { productId: pid } });
  if (used) {
    const p = await prisma.product.update({ where: { id: pid }, data: { active: false } });
    await audit(req, { action: 'product.deleted', summary: `Archived ${p.name} (it has orders)`, entityType: 'Product', entityId: pid, metadata: { archived: true } });
    return res.json({ archived: true });
  }
  const p = await prisma.product.delete({ where: { id: pid } });
  await audit(req, { action: 'product.deleted', summary: `Deleted ${p.name}`, entityType: 'Product', entityId: pid });
  res.json({ deleted: true });
});

/* ---------- Categories ---------- */

const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  tagline: z.string().trim().max(160).nullable().optional(),
  sortOrder: z.number().int().default(0),
});

adminRouter.post('/categories', requirePermission('products:write'), async (req, res) => {
  const category = await prisma.category.create({ data: body(req, categorySchema) });
  res.status(201).json({ category });
});

adminRouter.patch('/categories/:id', requirePermission('products:write'), async (req, res) => {
  const category = await prisma.category.update({ where: { id: idParam(req.params.id) }, data: body(req, categorySchema.partial()) });
  res.json({ category });
});

adminRouter.delete('/categories/:id', requirePermission('products:write'), async (req, res) => {
  await prisma.category.delete({ where: { id: idParam(req.params.id) } });
  res.json({ deleted: true });
});

/* ---------- Orders ---------- */

/** Change an order's status by hand, within the rules in orders/transitions.ts. Cancelling an unpaid order restocks its items (only once). */
async function setOrderStatus(req: Request, orderId: string, status: Status) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound('Order');
  const problem = transitionError(order.status, status);
  if (problem) throw new HttpError(409, problem, 'ORDER_TRANSITION_NOT_ALLOWED');
  if (order.status !== status) {
    let changed: boolean;
    if (status === 'CANCELLED') {
      changed = await cancelUnpaidOrder(order.id, req, `Cancelled by staff (${req.auth!.user.email})`);
      if (!changed) throw conflict('This order was paid or closed a moment ago. Reload to see its current status.');
    } else {
      // Conditional on the status we checked, so two staff changing it at once can't skip a step unnoticed.
      changed = (await prisma.order.updateMany({ where: { id: order.id, status: order.status }, data: { status } })).count === 1;
      if (!changed) throw conflict('Someone else changed this order at the same time. Reload and try again.');
    }
    await audit(req, {
      action: 'order.status_changed',
      summary: `${order.number}: ${order.status} → ${status}${status === 'CANCELLED' ? ' (payment cancelled, items restocked)' : ''}`,
      entityType: 'Order',
      entityId: order.id,
      metadata: { from: order.status, to: status },
    });
  }
  return prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
}

/** Payment provider request quota for today (Bakong allows a fixed number of API requests per day). */
adminRouter.get('/payments/usage', requirePermission('orders:read'), async (_req, res) => {
  res.json({ usage: config.payments.provider === 'bakong' ? await bakongUsage() : null });
});

adminRouter.get('/orders', requirePermission('orders:read'), async (req, res) => {
  const q = query(
    req,
    z.object({
      ...pageQuery,
      status: z.enum(STATUSES).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      sort: z.enum(['created', 'total']).default('created'),
    }),
  );
  const base: Prisma.OrderWhereInput = {};
  if (q.q) {
    base.OR = [
      { number: { contains: q.q, mode: 'insensitive' } },
      { email: { contains: q.q, mode: 'insensitive' } },
      { shipName: { contains: q.q, mode: 'insensitive' } },
    ];
  }
  if (q.from || q.to) base.createdAt = { gte: q.from, lte: q.to ? new Date(q.to.getTime() + 86399999) : undefined };
  const where = { ...base, ...(q.status ? { status: q.status } : {}) };
  const [total, orders, groups] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      include: orderInclude,
      orderBy: q.sort === 'total' ? [{ totalCents: q.dir }, { createdAt: 'desc' }] : [{ createdAt: q.dir }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
    prisma.order.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(STATUSES.map((s) => [s, groups.find((g) => g.status === s)?._count._all ?? 0]));
  res.json({ orders: orders.map((o) => serializeOrder(o, { admin: true })), pagination: pagination(q.page, q.limit, total), counts });
});

adminRouter.get('/orders/:id', requirePermission('orders:read'), async (req, res) => {
  const order = await prisma.order.findUnique({ where: { id: idParam(req.params.id) }, include: orderInclude });
  if (!order) throw notFound('Order');
  res.json({ order: serializeOrder(order, { admin: true }) });
});

adminRouter.patch('/orders/:id', requirePermission('orders:manage'), async (req, res) => {
  const { status } = body(req, z.object({ status: z.enum(STATUSES) }));
  res.json({ order: serializeOrder(await setOrderStatus(req, idParam(req.params.id), status), { admin: true }) });
});

/** Same rules as one at a time; orders that can't make the move are skipped and listed with the reason. */
adminRouter.post('/orders/bulk', requirePermission('orders:manage'), async (req, res) => {
  const data = body(req, z.object({ ids, status: z.enum(STATUSES) }));
  const skipped: { id: string; reason: string }[] = [];
  let updated = 0;
  for (const oid of data.ids) {
    try {
      await setOrderStatus(req, oid, data.status);
      updated++;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      skipped.push({ id: oid, reason: e.message });
    }
  }
  res.json({ updated, skipped });
});

/**
 * Full refund. With a provider that can refund (the demo provider), the money is sent back through it. Otherwise staff
 * refund outside KRAMA (e.g. by bank transfer) and set `manual: true` to record it. Needs `orders:refund` (admins).
 */
adminRouter.post('/orders/:id/refund', requirePermission('orders:refund'), async (req, res) => {
  const data = body(req, z.object({ reason: z.string().trim().min(3, 'Say why it is refunded').max(300), manual: z.boolean().default(false) }));
  const orderId = idParam(req.params.id);
  await refundOrder(orderId, req, { reason: data.reason, manual: data.manual });
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
  res.json({ order: serializeOrder(order, { admin: true }) });
});

/* ---------- Customers ---------- */

const CUSTOMER_SORTS = {
  created: 'u."createdAt"',
  name: 'u.name',
  orders: '"orders"',
  spent: '"spentCents"',
  lastOrder: '"lastOrderAt"',
} as const;

adminRouter.get('/customers', requirePermission('users:read'), async (req, res) => {
  const q = query(
    req,
    z.object({
      ...pageQuery,
      role: z.enum(['all', 'CUSTOMER', 'STAFF', 'ADMIN', 'SUPER_ADMIN']).default('all'),
      sort: z.enum(Object.keys(CUSTOMER_SORTS) as [keyof typeof CUSTOMER_SORTS, ...(keyof typeof CUSTOMER_SORTS)[]]).default('created'),
    }),
  );
  const conditions = [Prisma.sql`TRUE`];
  if (q.q) conditions.push(Prisma.sql`(u.name ILIKE ${likeTerm(q.q)} OR u.email ILIKE ${likeTerm(q.q)})`);
  if (q.role !== 'all') conditions.push(Prisma.sql`u.role = ${q.role}::"Role"`);
  const where = Prisma.join(conditions, ' AND ');
  // Sort column and direction come from whitelists above, never from raw input.
  const orderBy = Prisma.raw(`${CUSTOMER_SORTS[q.sort]} ${q.dir === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, u.id ASC`);

  const [rows, totalRows] = await Promise.all([
    prisma.$queryRaw<{ id: string; name: string; email: string; role: string; createdAt: Date; orders: number; spentCents: bigint; lastOrderAt: Date | null }[]>`
      SELECT u.id, u.name, u.email, u.role, u."createdAt",
             COUNT(o.id)::int AS "orders",
             COALESCE(SUM(o."totalCents") FILTER (WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')), 0)::bigint AS "spentCents",
             MAX(o."createdAt") AS "lastOrderAt"
      FROM "User" u
      LEFT JOIN "Order" o ON o."userId" = u.id
      WHERE ${where}
      GROUP BY u.id
      ORDER BY ${orderBy}
      LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`,
    prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "User" u WHERE ${where}`,
  ]);
  res.json({
    customers: rows.map((r) => ({ ...r, spentCents: Number(r.spentCents) })),
    pagination: pagination(q.page, q.limit, totalRows[0]?.n ?? 0),
  });
});

adminRouter.get('/customers/:id', requirePermission('users:read'), async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: idParam(req.params.id) },
    include: { addresses: { orderBy: { isDefault: 'desc' } }, orders: { include: orderInclude, orderBy: { createdAt: 'desc' } } },
  });
  if (!user) throw notFound('Customer');
  const paid = user.orders.filter((o) => (PAID_STATUSES as readonly string[]).includes(o.status));
  res.json({
    customer: publicUser(user),
    addresses: user.addresses,
    orders: user.orders.map((o) => serializeOrder(o, { admin: true })),
    stats: {
      orders: user.orders.length,
      spentCents: paid.reduce((s, o) => s + o.totalCents, 0),
      averageCents: paid.length ? Math.round(paid.reduce((s, o) => s + o.totalCents, 0) / paid.length) : 0,
      lastOrderAt: user.orders[0]?.createdAt ?? null,
    },
  });
});

/* ---------- Inventory ---------- */

const INVENTORY_SORTS = {
  stock: (dir: Prisma.SortOrder) => [{ stock: dir }, { sku: 'asc' as const }],
  product: (dir: Prisma.SortOrder) => [{ product: { name: dir } }, { color: 'asc' as const }, { size: 'asc' as const }],
  sku: (dir: Prisma.SortOrder) => [{ sku: dir }],
} satisfies Record<string, (dir: Prisma.SortOrder) => Prisma.ProductVariantOrderByWithRelationInput[]>;

adminRouter.get('/inventory', requirePermission('products:read'), async (req, res) => {
  const q = query(
    req,
    z.object({
      ...pageQuery,
      dir: z.enum(['asc', 'desc']).default('asc'),
      category: z.string().max(64).optional(),
      stock: z.enum(['all', 'out', 'low', 'in']).default('all'),
      sort: z.enum(['stock', 'product', 'sku']).default('stock'),
    }),
  );
  const base: Prisma.ProductVariantWhereInput = {};
  if (q.q) {
    base.OR = [
      { sku: { contains: q.q, mode: 'insensitive' } },
      { color: { contains: q.q, mode: 'insensitive' } },
      { product: { name: { contains: q.q, mode: 'insensitive' } } },
    ];
  }
  if (q.category) base.product = { categoryId: q.category };
  const STOCK = { out: { stock: 0 }, low: { stock: { gte: 1, lte: 3 } }, in: { stock: { gt: 3 } } };
  const where = { ...base, ...(q.stock !== 'all' ? STOCK[q.stock] : {}) };
  const [total, variants, out, low, inStock] = await Promise.all([
    prisma.productVariant.count({ where }),
    prisma.productVariant.findMany({
      where,
      include: { product: { select: { id: true, name: true, slug: true, art: true, active: true, category: { select: { name: true } }, images: { orderBy: { sortOrder: 'asc' }, select: imageSelect } } } },
      orderBy: INVENTORY_SORTS[q.sort](q.dir),
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
    prisma.productVariant.count({ where: { ...base, ...STOCK.out } }),
    prisma.productVariant.count({ where: { ...base, ...STOCK.low } }),
    prisma.productVariant.count({ where: { ...base, ...STOCK.in } }),
  ]);
  res.json({
    variants: variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      color: v.color,
      colorHex: v.colorHex,
      size: v.size,
      stock: v.stock,
      product: { id: v.product.id, name: v.product.name, slug: v.product.slug, art: v.product.art, active: v.product.active, category: v.product.category.name },
      image: pickImage(v.product.images, v.color),
    })),
    pagination: pagination(q.page, q.limit, total),
    counts: { all: out + low + inStock, out, low, in: inStock },
  });
});

/**
 * Set one variant's stock. `from` is the number the page showed: the change is saved only while the database still
 * holds it, so units sold or reserved since the page loaded are never overwritten (409 STOCK_CHANGED instead).
 */
adminRouter.patch('/inventory/:id', requirePermission('inventory:write'), async (req, res) => {
  const { stock, from } = body(req, z.object({ stock: z.number().int().min(0).max(100000), from: z.number().int().min(0).max(100000).optional() }));
  const before = await prisma.productVariant.findUnique({ where: { id: idParam(req.params.id) }, include: { product: { select: { name: true } } } });
  if (!before) throw notFound('Variant');
  if (from === undefined) {
    await prisma.productVariant.update({ where: { id: before.id }, data: { stock } });
  } else {
    const r = await prisma.productVariant.updateMany({ where: { id: before.id, stock: from }, data: { stock } });
    if (r.count === 0) {
      const now = await prisma.productVariant.findUniqueOrThrow({ where: { id: before.id }, select: { stock: true } });
      throw stockChanged(before, now.stock);
    }
  }
  const was = from ?? before.stock;
  if (was !== stock) {
    await audit(req, {
      action: 'inventory.stock_changed',
      summary: `${before.product.name} (${before.color}, ${before.size}): stock ${was} → ${stock}`,
      entityType: 'ProductVariant',
      entityId: before.id,
      metadata: { sku: before.sku, from: was, to: stock },
    });
  }
  res.json({ variant: { id: before.id, stock } });
});

adminRouter.post('/inventory/bulk', requirePermission('inventory:write'), async (req, res) => {
  const data = body(req, z.object({ ids, mode: z.enum(['set', 'add']), value: z.number().int().min(-100000).max(100000) }));
  if (data.mode === 'set' && data.value < 0) throw badRequest('Stock cannot be negative', { fields: { value: 'Stock cannot be negative' } });
  const where = { id: { in: data.ids } };
  const updated = await prisma.$transaction(async (tx) => {
    const r = await tx.productVariant.updateMany({ where, data: data.mode === 'set' ? { stock: data.value } : { stock: { increment: data.value } } });
    // Removing more than is on hand bottoms out at zero.
    await tx.productVariant.updateMany({ where: { ...where, stock: { lt: 0 } }, data: { stock: 0 } });
    return r.count;
  });
  await audit(req, {
    action: 'inventory.stock_changed',
    summary: data.mode === 'set' ? `Set stock to ${data.value} for ${updated} variant(s)` : `Adjusted stock by ${data.value > 0 ? '+' : ''}${data.value} for ${updated} variant(s)`,
    entityType: 'ProductVariant',
    metadata: { mode: data.mode, value: data.value, ids: data.ids },
  });
  res.json({ updated });
});

/* ---------- Audit helpers ---------- */

type ProductBefore = Prisma.ProductGetPayload<{ include: { variants: true; images: true } }>;
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Log what an edit changed: prices and stock get their own entries, other fields are listed by name. */
async function auditProductEdit(
  req: Request,
  before: ProductBefore,
  data: Partial<Omit<z.infer<typeof productSchema>, 'variants' | 'images'>>,
  variants: z.infer<typeof variantSchema>[] | undefined,
  images: z.infer<typeof imageInput>[] | undefined,
) {
  const price = data.priceCents ?? before.priceCents;
  const compareAt = data.compareAtCents === undefined ? before.compareAtCents : (data.compareAtCents ?? null);
  if (price !== before.priceCents || compareAt !== before.compareAtCents) {
    const compareNote =
      compareAt !== before.compareAtCents ? `, compare-at ${before.compareAtCents ? money(before.compareAtCents) : 'none'} → ${compareAt ? money(compareAt) : 'none'}` : '';
    await audit(req, {
      action: 'product.price_changed',
      summary: `${before.name}: price ${money(before.priceCents)} → ${money(price)}${compareNote}`,
      entityType: 'Product',
      entityId: before.id,
      metadata: { from: { priceCents: before.priceCents, compareAtCents: before.compareAtCents }, to: { priceCents: price, compareAtCents: compareAt } },
    });
  }

  if (variants) {
    const old = new Map(before.variants.map((v) => [`${v.color} / ${v.size}`, v.stock]));
    const changes: { variant: string; from: number | null; to: number | null }[] = [];
    for (const v of variants) {
      const key = `${v.color} / ${v.size}`;
      const prev = old.get(key);
      if (prev !== v.stock) changes.push({ variant: key, from: prev ?? null, to: v.stock });
      old.delete(key);
    }
    for (const [key, prev] of old) changes.push({ variant: key, from: prev, to: null });
    if (changes.length) {
      await audit(req, {
        action: 'inventory.stock_changed',
        summary: `${before.name}: stock changed for ${changes.length} variant(s)`,
        entityType: 'Product',
        entityId: before.id,
        metadata: { changes: changes.slice(0, 60) },
      });
    }
  }

  const fields: string[] = (Object.keys(data) as (keyof typeof data)[]).filter(
    (k) => k !== 'priceCents' && k !== 'compareAtCents' && JSON.stringify(data[k] ?? null) !== JSON.stringify(before[k as keyof ProductBefore] ?? null),
  );
  const photosBefore = JSON.stringify(before.images.map((i) => [i.assetId, i.color]));
  if (images && JSON.stringify(images.map((i) => [i.assetId, i.color ?? null])) !== photosBefore) fields.push('photos');
  if (fields.length) {
    await audit(req, { action: 'product.updated', summary: `${before.name}: updated ${fields.join(', ')}`, entityType: 'Product', entityId: before.id, metadata: { fields } });
  }
}

/* ---------- Roles ---------- */

const ROLES = ['CUSTOMER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'] as const;

/** Only super admins change roles, and the last super admin can never be demoted. */
adminRouter.patch('/users/:id/role', requirePermission('roles:manage'), async (req, res) => {
  const { role } = body(req, z.object({ role: z.enum(ROLES) }));
  const targetId = idParam(req.params.id);
  // Serializable: two super admins demoting each other at the same moment can't both succeed.
  const { before, after } = await prisma.$transaction(
    async (tx) => {
      const target = await tx.user.findUnique({ where: { id: targetId }, select: authUserSelect });
      if (!target) throw notFound('User');
      if (target.role === role) return { before: target, after: target };
      if (target.role === 'SUPER_ADMIN' && (await tx.user.count({ where: { role: 'SUPER_ADMIN' } })) <= 1) {
        throw new HttpError(409, 'This is the only super admin. Make someone else a super admin first.', 'LAST_SUPER_ADMIN');
      }
      return { before: target, after: await tx.user.update({ where: { id: targetId }, data: { role }, select: authUserSelect }) };
    },
    { isolationLevel: 'Serializable' },
  );
  if (before.role !== after.role) {
    await audit(req, {
      action: 'user.role_changed',
      summary: `${after.email}: ${before.role} → ${after.role}`,
      entityType: 'User',
      entityId: after.id,
      metadata: { from: before.role, to: after.role },
    });
  }
  res.json({ user: publicUser(after) });
});

/* ---------- Audit log ---------- */

adminRouter.get('/audit', requirePermission('audit:view'), async (req, res) => {
  const q = query(
    req,
    z.object({
      ...pageQuery,
      limit: z.coerce.number().int().min(5).max(200).default(50),
      action: z.string().trim().max(60).optional(),
      actor: z.string().trim().max(160).optional(),
      entityType: z.string().trim().max(40).optional(),
      entityId: id.optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    }),
  );
  const where: Prisma.AuditLogWhereInput = {};
  // "auth" matches every auth.* action; a full name matches exactly.
  if (q.action) where.action = q.action.includes('.') ? q.action : { startsWith: `${q.action}.` };
  if (q.actor) where.actorEmail = { contains: q.actor, mode: 'insensitive' };
  if (q.q) where.summary = { contains: q.q, mode: 'insensitive' };
  if (q.entityType) where.entityType = q.entityType;
  if (q.entityId) where.entityId = q.entityId;
  if (q.from || q.to) where.createdAt = { gte: q.from, lte: q.to ? new Date(q.to.getTime() + 86399999) : undefined };
  const [total, entries] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { createdAt: q.dir }, skip: (q.page - 1) * q.limit, take: q.limit }),
  ]);
  res.json({ entries, pagination: pagination(q.page, q.limit, total), actions: AUDIT_ACTIONS });
});
