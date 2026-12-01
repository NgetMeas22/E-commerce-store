import { Router } from 'express';
import { z } from 'zod';
import { prisma, type Prisma } from '../../lib/prisma.js';
import { body, query } from '../../lib/validate.js';
import { notFound } from '../../lib/http.js';
import { requireAdmin } from '../../middleware/auth.js';
import { productListInclude, serializeDetailProduct } from '../catalog/serialize.js';
import { serializeOrder } from '../orders/routes.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

adminRouter.get('/stats', async (_req, res) => {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [revenue, orders, customers, products, lowStock, recent] = await Promise.all([
    prisma.order.aggregate({ where: { status: { not: 'CANCELLED' }, createdAt: { gte: since } }, _sum: { totalCents: true } }),
    prisma.order.count({ where: { createdAt: { gte: since } } }),
    prisma.user.count({ where: { role: 'CUSTOMER' } }),
    prisma.product.count({ where: { active: true } }),
    prisma.productVariant.findMany({
      where: { stock: { lte: 3 } },
      include: { product: { select: { name: true, slug: true } } },
      orderBy: { stock: 'asc' },
      take: 8,
    }),
    prisma.order.findMany({ include: { items: true }, orderBy: { createdAt: 'desc' }, take: 6 }),
  ]);
  res.json({
    revenue30dCents: revenue._sum.totalCents ?? 0,
    orders30d: orders,
    customers,
    activeProducts: products,
    lowStock: lowStock.map((v) => ({ id: v.id, product: v.product.name, slug: v.product.slug, color: v.color, size: v.size, stock: v.stock })),
    recentOrders: recent.map(serializeOrder),
  });
});

/* ---------- Products ---------- */

const variantSchema = z.object({
  color: z.string().trim().min(1).max(40),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1A1A1A'),
  size: z.string().trim().min(1).max(12),
  stock: z.number().int().min(0).max(100000),
});

const productSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes').max(120),
  description: z.string().trim().min(10).max(4000),
  priceCents: z.number().int().min(0),
  compareAtCents: z.number().int().min(0).nullable().optional(),
  categoryId: z.string().min(1),
  art: z.string().min(1).max(40),
  material: z.string().max(200).nullable().optional(),
  details: z.array(z.string().max(200)).max(20).default([]),
  featured: z.boolean().default(false),
  isNew: z.boolean().default(false),
  active: z.boolean().default(true),
  variants: z.array(variantSchema).min(1, 'Add at least one variant').max(200),
});

const skuFor = (slug: string, color: string, size: string) =>
  `${slug}-${color}-${size}`.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 80);

adminRouter.get('/products', async (req, res) => {
  const q = query(req, z.object({ q: z.string().optional() }));
  const where: Prisma.ProductWhereInput = q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {};
  const products = await prisma.product.findMany({ where, include: productListInclude, orderBy: { createdAt: 'desc' } });
  res.json({ products: products.map((p) => ({ ...serializeDetailProduct(p), totalStock: p.variants.reduce((s, v) => s + v.stock, 0) })) });
});

adminRouter.get('/products/:id', async (req, res) => {
  const p = await prisma.product.findUnique({ where: { id: String(req.params.id) }, include: productListInclude });
  if (!p) throw notFound('Product');
  res.json({ product: { ...serializeDetailProduct(p), categoryId: p.categoryId } });
});

adminRouter.post('/products', async (req, res) => {
  const { variants, ...data } = body(req, productSchema);
  const p = await prisma.product.create({
    data: { ...data, variants: { create: variants.map((v) => ({ ...v, sku: skuFor(data.slug, v.color, v.size) })) } },
    include: productListInclude,
  });
  res.status(201).json({ product: serializeDetailProduct(p) });
});

adminRouter.patch('/products/:id', async (req, res) => {
  const pid = String(req.params.id);
  const { variants, ...data } = body(req, productSchema.partial());
  const existing = await prisma.product.findUnique({ where: { id: pid }, include: { variants: true } });
  if (!existing) throw notFound('Product');
  const slug = data.slug ?? existing.slug;
  const p = await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id: pid }, data });
    if (variants) {
      // Upsert by (color, size); remove variants no longer listed (order history keeps snapshots).
      const keep = new Set(variants.map((v) => `${v.color}|${v.size}`));
      const toRemove = existing.variants.filter((v) => !keep.has(`${v.color}|${v.size}`));
      if (toRemove.length) await tx.productVariant.deleteMany({ where: { id: { in: toRemove.map((v) => v.id) } } });
      for (const v of variants) {
        await tx.productVariant.upsert({
          where: { productId_color_size: { productId: pid, color: v.color, size: v.size } },
          create: { ...v, productId: pid, sku: skuFor(slug, v.color, v.size) },
          update: { colorHex: v.colorHex, stock: v.stock },
        });
      }
    }
    return tx.product.findUniqueOrThrow({ where: { id: pid }, include: productListInclude });
  });
  res.json({ product: serializeDetailProduct(p) });
});

/** Soft delete: products referenced by orders are archived rather than removed. */
adminRouter.delete('/products/:id', async (req, res) => {
  const pid = String(req.params.id);
  const used = await prisma.orderItem.count({ where: { productId: pid } });
  if (used) {
    await prisma.product.update({ where: { id: pid }, data: { active: false } });
    return res.json({ archived: true });
  }
  await prisma.product.delete({ where: { id: pid } });
  res.json({ deleted: true });
});

/* ---------- Categories ---------- */

const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  tagline: z.string().trim().max(160).nullable().optional(),
  sortOrder: z.number().int().default(0),
});

adminRouter.post('/categories', async (req, res) => {
  const category = await prisma.category.create({ data: body(req, categorySchema) });
  res.status(201).json({ category });
});

adminRouter.patch('/categories/:id', async (req, res) => {
  const category = await prisma.category.update({ where: { id: String(req.params.id) }, data: body(req, categorySchema.partial()) });
  res.json({ category });
});

adminRouter.delete('/categories/:id', async (req, res) => {
  await prisma.category.delete({ where: { id: String(req.params.id) } });
  res.json({ deleted: true });
});

/* ---------- Orders ---------- */

const STATUSES = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'] as const;

adminRouter.get('/orders', async (req, res) => {
  const q = query(req, z.object({ status: z.enum(STATUSES).optional() }));
  const orders = await prisma.order.findMany({
    where: q.status ? { status: q.status } : {},
    include: { items: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json({ orders: orders.map(serializeOrder) });
});

adminRouter.patch('/orders/:id', async (req, res) => {
  const { status } = body(req, z.object({ status: z.enum(STATUSES) }));
  const order = await prisma.order.findUnique({ where: { id: String(req.params.id) }, include: { items: true } });
  if (!order) throw notFound('Order');
  const updated = await prisma.$transaction(async (tx) => {
    // Restock when an order moves into CANCELLED (and only once).
    if (status === 'CANCELLED' && order.status !== 'CANCELLED') {
      for (const item of order.items) {
        if (item.variantId) await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
      }
    }
    return tx.order.update({ where: { id: order.id }, data: { status }, include: { items: true } });
  });
  res.json({ order: serializeOrder(updated) });
});
