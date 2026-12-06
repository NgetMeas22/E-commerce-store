import { Router } from 'express';
import { z } from 'zod';
import { Prisma, prisma } from '../../lib/prisma.js';
import { query } from '../../lib/validate.js';
import { can } from '../../lib/permissions.js';
import { requirePermission } from '../../middleware/auth.js';
import { imageSelect, pickImage, sizeRank } from '../catalog/serialize.js';
import { orderInclude, PAID_STATUSES, serializeOrder } from '../orders/serialize.js';

export const analyticsRouter = Router();

const RANGES = {
  '7d': { days: 7, unit: 'day' },
  '30d': { days: 30, unit: 'day' },
  '90d': { days: 91, unit: 'week' },
  '12m': { days: 365, unit: 'month' },
} as const;
type Unit = (typeof RANGES)[keyof typeof RANGES]['unit'];

/** IANA zone from the browser, so "today" means the shop owner's today. Unknown zones fall back to UTC. */
/** Low stock is 3 or fewer of an active product's variant. The dashboard lists all of them (up to the limit), grouped. */
const LOW_STOCK = { stock: { lte: 3 }, product: { active: true } } satisfies Prisma.ProductVariantWhereInput;
const LOW_STOCK_LIMIT = 400;

type LowStockVariant = Prisma.ProductVariantGetPayload<{
  include: { product: { select: { id: true; name: true; slug: true; art: true; images: { select: typeof imageSelect } } } };
}>;

/** One row per product colour, sizes in size order. Most urgent first: most sizes sold out, then most sizes low. */
function groupLowStock(variants: LowStockVariant[]) {
  const rows = new Map<string, { key: string; productId: string; product: string; art: string; image: ReturnType<typeof pickImage>; color: string; colorHex: string; sizes: { id: string; size: string; stock: number }[] }>();
  for (const v of variants) {
    const key = `${v.product.id}:${v.color}`;
    let row = rows.get(key);
    if (!row) {
      row = { key, productId: v.product.id, product: v.product.name, art: v.product.art, image: pickImage(v.product.images, v.color), color: v.color, colorHex: v.colorHex, sizes: [] };
      rows.set(key, row);
    }
    row.sizes.push({ id: v.id, size: v.size, stock: v.stock });
  }
  for (const row of rows.values()) row.sizes.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
  const out = (r: { sizes: { stock: number }[] }) => r.sizes.filter((s) => s.stock === 0).length;
  return [...rows.values()].sort((a, b) => out(b) - out(a) || b.sizes.length - a.sizes.length || a.product.localeCompare(b.product));
}

function validZone(tz: string | undefined) {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/**
 * Revenue and order counts per bucket, with empty buckets filled in. createdAt is stored as UTC
 * (timestamp without time zone), so it's converted explicitly rather than trusting the session zone.
 */
function series(from: Date, to: Date, unit: Unit, tz: string) {
  return prisma.$queryRaw<{ bucket: string; revenue: bigint; orders: number }[]>`
    WITH b AS (
      SELECT generate_series(
        date_trunc(${unit}, ${from.toISOString()}::timestamptz AT TIME ZONE ${tz}),
        date_trunc(${unit}, ${new Date(to.getTime() - 1).toISOString()}::timestamptz AT TIME ZONE ${tz}),
        ${`1 ${unit}`}::interval
      ) AS bucket
    )
    SELECT to_char(b.bucket, 'YYYY-MM-DD') AS bucket,
           COALESCE(SUM(o."totalCents") FILTER (WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')), 0)::bigint AS revenue,
           (COUNT(o.id) FILTER (WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')))::int AS orders
    FROM b
    LEFT JOIN "Order" o
      ON date_trunc(${unit}, (o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) = b.bucket
     AND o."createdAt" >= (${from.toISOString()}::timestamptz AT TIME ZONE 'UTC')
     AND o."createdAt" <  (${to.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    GROUP BY b.bucket
    ORDER BY b.bucket`;
}

/** Paid revenue, orders, average order, items sold and new customers between two moments. */
export async function totals(from: Date, to: Date) {
  const where = { status: { in: [...PAID_STATUSES] }, createdAt: { gte: from, lt: to } };
  const [revenue, orders, items, customers] = await Promise.all([
    prisma.order.aggregate({ where, _sum: { totalCents: true } }),
    prisma.order.count({ where }),
    prisma.orderItem.aggregate({ where: { order: where }, _sum: { quantity: true } }),
    prisma.user.count({ where: { role: 'CUSTOMER', createdAt: { gte: from, lt: to } } }),
  ]);
  const revenueCents = revenue._sum.totalCents ?? 0;
  return { revenueCents, orders, aovCents: orders ? Math.round(revenueCents / orders) : 0, itemsSold: items._sum.quantity ?? 0, newCustomers: customers };
}

analyticsRouter.get('/analytics', requirePermission('admin:access'), async (req, res) => {
  const q = query(req, z.object({ range: z.enum(Object.keys(RANGES) as [keyof typeof RANGES, ...(keyof typeof RANGES)[]]).default('30d'), tz: z.string().max(64).optional() }));
  const { days, unit } = RANGES[q.range];
  const tz = validZone(q.tz);
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400_000);
  const prevFrom = new Date(from.getTime() - days * 86400_000);
  const money = can(req.auth!.user.role, 'reports:view');
  const utc = { from: from.toISOString(), to: to.toISOString() };

  const [current, previous, now, before, statuses, categories, top, lowStock, lowStockCount, soldOutCount, recent] = await Promise.all([
    series(from, to, unit, tz),
    series(prevFrom, from, unit, tz),
    totals(from, to),
    totals(prevFrom, from),
    prisma.order.groupBy({ by: ['status'], where: { createdAt: { gte: from, lt: to } }, _count: { _all: true } }),
    prisma.$queryRaw<{ name: string | null; slug: string | null; revenue: bigint; units: number }[]>`
      SELECT c.name, c.slug, SUM(oi."unitPriceCents" * oi.quantity)::bigint AS revenue, SUM(oi.quantity)::int AS units
      FROM "OrderItem" oi
      JOIN "Order" o ON o.id = oi."orderId"
      LEFT JOIN "Product" p ON p.id = oi."productId"
      LEFT JOIN "Category" c ON c.id = p."categoryId"
      WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
        AND o."createdAt" >= (${utc.from}::timestamptz AT TIME ZONE 'UTC') AND o."createdAt" < (${utc.to}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY c.name, c.slug
      ORDER BY revenue DESC`,
    prisma.$queryRaw<{ productId: string | null; name: string; slug: string; art: string; colorHex: string; units: number; revenue: bigint }[]>`
      SELECT oi."productId", MAX(oi.name) AS name, MAX(oi.slug) AS slug, MAX(oi.art) AS art, MAX(oi."colorHex") AS "colorHex",
             SUM(oi.quantity)::int AS units, SUM(oi."unitPriceCents" * oi.quantity)::bigint AS revenue
      FROM "OrderItem" oi
      JOIN "Order" o ON o.id = oi."orderId"
      WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
        AND o."createdAt" >= (${utc.from}::timestamptz AT TIME ZONE 'UTC') AND o."createdAt" < (${utc.to}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY oi."productId"
      ORDER BY ${Prisma.raw(money ? 'revenue' : 'units')} DESC, units DESC
      LIMIT 6`,
    prisma.productVariant.findMany({
      where: LOW_STOCK,
      include: { product: { select: { id: true, name: true, slug: true, art: true, images: { orderBy: { sortOrder: 'asc' }, select: imageSelect } } } },
      orderBy: [{ stock: 'asc' }, { product: { name: 'asc' } }],
      take: LOW_STOCK_LIMIT,
    }),
    prisma.productVariant.count({ where: LOW_STOCK }),
    prisma.productVariant.count({ where: { ...LOW_STOCK, stock: 0 } }),
    prisma.order.findMany({ include: orderInclude, orderBy: { createdAt: 'desc' }, take: 6 }),
  ]);

  const topIds = top.map((t) => t.productId).filter((x): x is string => !!x);
  const photos = await prisma.productImage.findMany({ where: { productId: { in: topIds } }, orderBy: { sortOrder: 'asc' }, select: { ...imageSelect, productId: true } });
  const hide = <T>(v: T) => (money ? v : null);

  res.json({
    range: q.range,
    unit,
    timeZone: tz,
    canSeeRevenue: money,
    kpis: {
      revenueCents: hide(now.revenueCents),
      prevRevenueCents: hide(before.revenueCents),
      aovCents: hide(now.aovCents),
      prevAovCents: hide(before.aovCents),
      orders: now.orders,
      prevOrders: before.orders,
      itemsSold: now.itemsSold,
      prevItemsSold: before.itemsSold,
      newCustomers: now.newCustomers,
      prevNewCustomers: before.newCustomers,
    },
    // Previous-period buckets line up by position (bucket 1 of last period vs bucket 1 of this one).
    series: current.map((b, i) => ({
      date: b.bucket,
      revenueCents: hide(Number(b.revenue)),
      orders: b.orders,
      prevRevenueCents: hide(previous[i] ? Number(previous[i]!.revenue) : 0),
      prevOrders: previous[i]?.orders ?? 0,
    })),
    statuses: Object.fromEntries(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED'].map((s) => [s, statuses.find((x) => x.status === s)?._count._all ?? 0])),
    categories: categories.map((c) => ({ name: c.name ?? 'Removed products', slug: c.slug, revenueCents: hide(Number(c.revenue)), units: c.units })),
    topProducts: top.map((t) => ({
      productId: t.productId,
      name: t.name,
      slug: t.slug,
      art: t.art,
      colorHex: t.colorHex,
      image: pickImage(photos.filter((p) => p.productId === t.productId), null),
      units: t.units,
      revenueCents: hide(Number(t.revenue)),
    })),
    lowStock: groupLowStock(lowStock),
    lowStockCount,
    soldOutCount,
    recentOrders: recent.map((o) => serializeOrder(o)),
  });
});
