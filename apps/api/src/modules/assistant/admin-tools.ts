import crypto from 'node:crypto';
import type { FunctionDeclaration } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.js';
import { Prisma, prisma, type Role } from '../../lib/prisma.js';
import { can, type Permission } from '../../lib/permissions.js';
import { PAID_STATUSES } from '../orders/serialize.js';
import { sizeRank } from '../catalog/serialize.js';
import { allowedTransitions, ORDER_STATUSES, transitionError, type OrderStatusName } from '../orders/transitions.js';
import { totals } from '../admin/analytics.js';
import { bakongUsage } from '../payments/bakong.js';
import { findHelp } from './admin-help.js';
import { NOTE_GAP_DECLARATION, noteGapSchema, recordGap } from './insights.js';

/**
 * Krama in the back office: what the team can ask about. Every tool needs a permission and the model only receives the
 * tools the signed-in person's role allows (and each call is checked again). Lookups are read-only. Changes are only
 * ever *proposed* (propose_action): the person sees a card and confirms it, and the browser then calls the normal admin
 * endpoint, with its own permission checks, validation and audit log. Customer emails are masked: everything a tool
 * returns is sent to Gemini.
 */

export type ProposedAction =
  | { id: string; kind: 'order_status'; orderId: string; orderNumber: string; from: OrderStatusName; to: OrderStatusName }
  | { id: string; kind: 'set_stock'; variantId: string; product: string; color: string; size: string; sku: string; from: number; to: number }
  | { id: string; kind: 'product_visibility'; productId: string; product: string; from: boolean; to: boolean };

export type AdminContext = { userId: string; role: Role; locale: 'km' | 'en'; actions: ProposedAction[]; gapsNoted: number };

type Tool = {
  decl: FunctionDeclaration;
  /** Any one of these permissions makes the tool available. */
  needs: Permission[];
  schema: z.ZodType;
  run: (args: never, ctx: AdminContext) => Promise<unknown>;
};

const MAX_ACTIONS = 3;
const RANGES = ['today', '7d', '30d', '90d', '12m'] as const;
const DAYS: Record<(typeof RANGES)[number], number> = { today: 1, '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
const CATEGORY_SLUGS = ['tops', 'bottoms', 'outerwear', 'shoes', 'bags', 'watches', 'accessories'];

const usd = (cents: number | bigint | null | undefined) => Math.round(Number(cents ?? 0)) / 100;
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const pct = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null);
/** "j•••@gmail.com": enough to tell people apart, without sending addresses to the AI provider. */
export const maskEmail = (email: string) => {
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 1)}•••@${domain}`;
};
const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/** Start of today in Cambodia (UTC+7, no daylight saving). */
function cambodiaMidnight(now = new Date()) {
  const local = new Date(now.getTime() + 7 * 3600_000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - 7 * 3600_000);
}

function windowFor(range: (typeof RANGES)[number]) {
  const to = new Date();
  if (range === 'today') {
    const from = cambodiaMidnight(to);
    // Compared with yesterday up to the same time.
    return { from, to, prevFrom: new Date(from.getTime() - 86400_000), prevTo: new Date(to.getTime() - 86400_000) };
  }
  const span = DAYS[range] * 86400_000;
  const from = new Date(to.getTime() - span);
  return { from, to, prevFrom: new Date(from.getTime() - span), prevTo: from };
}

/** One product by slug or name; several matches come back as a question for the person. */
async function oneProduct(query: string) {
  const exact = await prisma.product.findUnique({ where: { slug: query.toLowerCase() } });
  if (exact) return { product: exact };
  const rows = await prisma.product.findMany({ where: { name: contains(query) }, take: 6, orderBy: { name: 'asc' } });
  const same = rows.find((r) => r.name.toLowerCase() === query.toLowerCase());
  if (same) return { product: same };
  if (rows.length === 1) return { product: rows[0]! };
  return { error: rows.length ? `Several products match: ${rows.map((r) => r.name).join(', ')}. Ask which one.` : 'No product with that name or slug.' };
}

const STATUS_ENUM = [...ORDER_STATUSES] as string[];

const TOOLS: Record<string, Tool> = {
  sales_summary: {
    needs: ['reports:view'],
    decl: {
      name: 'sales_summary',
      description: 'Revenue (paid, shipped and delivered orders only), orders, average order value, items sold and new customers for a period, compared with the period before.',
      parametersJsonSchema: { type: 'object', properties: { range: { type: 'string', enum: [...RANGES] } } },
    },
    schema: z.object({ range: z.enum(RANGES).default('7d') }),
    run: async ({ range }: { range: (typeof RANGES)[number] }) => {
      const w = windowFor(range);
      const [now, before] = await Promise.all([totals(w.from, w.to), totals(w.prevFrom, w.prevTo)]);
      const out = (t: typeof now) => ({ revenueUsd: usd(t.revenueCents), orders: t.orders, averageOrderUsd: usd(t.aovCents), itemsSold: t.itemsSold, newCustomers: t.newCustomers });
      return {
        range,
        from: day(w.from),
        to: day(w.to),
        ...out(now),
        previousPeriod: out(before),
        change: { revenuePct: pct(now.revenueCents, before.revenueCents), ordersPct: pct(now.orders, before.orders) },
        link: '/admin',
      };
    },
  },

  top_products: {
    needs: ['reports:view'],
    decl: {
      name: 'top_products',
      description: 'Best-selling products by revenue for a period (paid, shipped and delivered orders).',
      parametersJsonSchema: { type: 'object', properties: { range: { type: 'string', enum: [...RANGES] }, limit: { type: 'integer', minimum: 1, maximum: 10 } } },
    },
    schema: z.object({ range: z.enum(RANGES).default('30d'), limit: z.number().int().min(1).max(10).default(5) }),
    run: async ({ range, limit }: { range: (typeof RANGES)[number]; limit: number }) => {
      const { from } = windowFor(range);
      const rows = await prisma.$queryRaw<{ productId: string | null; name: string; units: number; revenue: bigint }[]>`
        SELECT oi."productId", MAX(oi.name) AS name, SUM(oi.quantity)::int AS units, SUM(oi."unitPriceCents" * oi.quantity)::bigint AS revenue
        FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
        WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED') AND o."createdAt" >= ${from}
        GROUP BY oi."productId" ORDER BY revenue DESC LIMIT ${limit}`;
      return { range, products: rows.map((r) => ({ name: r.name, units: r.units, revenueUsd: usd(r.revenue), link: r.productId ? `/admin/products/${r.productId}` : null })) };
    },
  },

  find_orders: {
    needs: ['orders:read'],
    decl: {
      name: 'find_orders',
      description:
        'Find orders by number, customer email or name, status, payments flagged for review, or recent days. Use status PAID for orders waiting to be shipped, PENDING for orders waiting for payment.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Order number (KR-…), email or customer name' },
          status: { type: 'string', enum: STATUS_ENUM },
          needsReview: { type: 'boolean', description: 'Only orders whose payment is flagged for staff review' },
          days: { type: 'integer', minimum: 1, maximum: 365 },
          limit: { type: 'integer', minimum: 1, maximum: 15 },
        },
      },
    },
    schema: z.object({
      query: z.string().trim().max(120).optional(),
      status: z.enum(ORDER_STATUSES).optional(),
      needsReview: z.boolean().optional(),
      days: z.number().int().min(1).max(365).optional(),
      limit: z.number().int().min(1).max(15).default(8),
    }),
    run: async (a: { query?: string; status?: OrderStatusName; needsReview?: boolean; days?: number; limit: number }) => {
      const q = a.query?.trim();
      const where: Prisma.OrderWhereInput = {
        AND: [
          q ? { OR: [{ number: { contains: q.toUpperCase().replace(/\s+/g, '') } }, { email: contains(q) }, { shipName: contains(q) }] } : {},
          a.status ? { status: a.status } : {},
          a.needsReview ? { payments: { some: { reviewReason: { not: null } } } } : {},
          a.days ? { createdAt: { gte: new Date(Date.now() - a.days * 86400_000) } } : {},
        ],
      };
      const [total, rows] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: a.limit,
          include: { _count: { select: { items: true } }, payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, provider: true, reviewReason: true } } },
        }),
      ]);
      return {
        total,
        orders: rows.map((o) => ({
          number: o.number,
          status: o.status,
          payment: o.payments[0] ? `${o.payments[0].provider} ${o.payments[0].status.toLowerCase()}` : null,
          needsReview: o.payments[0]?.reviewReason ?? undefined,
          totalUsd: usd(o.totalCents),
          customer: o.shipName,
          email: maskEmail(o.email),
          lines: o._count.items,
          placed: day(o.createdAt),
          link: `/admin/orders?q=${o.number}`,
        })),
      };
    },
  },

  order_detail: {
    needs: ['orders:read'],
    decl: {
      name: 'order_detail',
      description: 'Everything about one order: items, totals, status, payment attempts, where it ships (city and country), and which statuses it can move to.',
      parametersJsonSchema: { type: 'object', properties: { number: { type: 'string' } }, required: ['number'] },
    },
    schema: z.object({ number: z.string().trim().min(3).max(20) }),
    run: async ({ number }: { number: string }) => {
      const o = await prisma.order.findUnique({
        where: { number: number.toUpperCase().replace(/\s+/g, '') },
        include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
      });
      if (!o) return { error: 'No order with that number.' };
      return {
        number: o.number,
        status: o.status,
        canMoveTo: allowedTransitions(o.status as OrderStatusName),
        placed: o.createdAt.toISOString(),
        paidAt: o.paidAt?.toISOString() ?? null,
        customer: o.shipName,
        email: maskEmail(o.email),
        account: o.userId ? 'signed-in customer' : 'guest',
        shipsTo: [o.shipCity, o.shipCountry].filter(Boolean).join(', '),
        items: o.items.map((i) => ({ name: i.name, color: i.color, size: i.size, quantity: i.quantity, unitUsd: usd(i.unitPriceCents) })),
        totals: { subtotalUsd: usd(o.subtotalCents), shippingUsd: usd(o.shippingCents), taxUsd: usd(o.taxCents), totalUsd: usd(o.totalCents) },
        payments: o.payments.map((p) => ({
          provider: p.provider,
          status: p.status,
          testMode: p.testMode,
          amountUsd: usd(p.amountCents),
          created: p.createdAt.toISOString(),
          paidAt: p.paidAt?.toISOString() ?? null,
          failure: p.failureMessage ?? undefined,
          needsReview: p.reviewReason ?? undefined,
          refunded: p.refundedAt ? { at: p.refundedAt.toISOString(), reason: p.refundReason } : undefined,
        })),
        link: `/admin/orders?q=${o.number}`,
      };
    },
  },

  stock_report: {
    needs: ['products:read'],
    decl: {
      name: 'stock_report',
      description: 'Stock per colour and size (exact counts). Filter by product name or SKU, category, and sold out / low (1–3) / any.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Product name or SKU' },
          category: { type: 'string', enum: CATEGORY_SLUGS },
          filter: { type: 'string', enum: ['sold_out', 'low', 'low_or_sold_out', 'any'] },
          limit: { type: 'integer', minimum: 1, maximum: 30 },
        },
      },
    },
    schema: z.object({
      query: z.string().trim().max(120).optional(),
      category: z.enum(CATEGORY_SLUGS as [string, ...string[]]).optional(),
      filter: z.enum(['sold_out', 'low', 'low_or_sold_out', 'any']).default('low_or_sold_out'),
      limit: z.number().int().min(1).max(30).default(15),
    }),
    run: async (a: { query?: string; category?: string; filter: 'sold_out' | 'low' | 'low_or_sold_out' | 'any'; limit: number }) => {
      const stock = { sold_out: { equals: 0 }, low: { gte: 1, lte: 3 }, low_or_sold_out: { lte: 3 }, any: undefined }[a.filter];
      const where: Prisma.ProductVariantWhereInput = {
        product: { active: true, ...(a.category ? { category: { slug: a.category } } : {}) },
        ...(stock ? { stock } : {}),
        ...(a.query ? { OR: [{ sku: contains(a.query) }, { product: { name: contains(a.query) } }] } : {}),
      };
      const [total, soldOut, rows] = await Promise.all([
        prisma.productVariant.count({ where }),
        prisma.productVariant.count({ where: { ...where, stock: 0 } }),
        prisma.productVariant.findMany({ where, orderBy: [{ stock: 'asc' }, { product: { name: 'asc' } }], take: a.limit, include: { product: { select: { id: true, name: true } } } }),
      ]);
      return {
        matching: total,
        soldOut,
        variants: rows.map((v) => ({ product: v.product.name, color: v.color, size: v.size, sku: v.sku, stock: v.stock, link: `/admin/products/${v.product.id}` })),
        link: a.filter === 'sold_out' ? '/admin/inventory?stock=out' : a.filter === 'low' ? '/admin/inventory?stock=low' : '/admin/inventory',
      };
    },
  },

  product_detail: {
    needs: ['products:read'],
    decl: {
      name: 'product_detail',
      description: 'One or a few products by name or slug: price, active or hidden, category, stock per colour and size, and units sold in the last 30 days.',
      parametersJsonSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
    schema: z.object({ query: z.string().trim().min(2).max(120) }),
    run: async ({ query }: { query: string }) => {
      const rows = await prisma.product.findMany({
        where: { OR: [{ slug: query.toLowerCase() }, { name: contains(query) }] },
        take: 3,
        orderBy: { name: 'asc' },
        include: { variants: { orderBy: [{ color: 'asc' }, { size: 'asc' }] }, category: { select: { name: true } } },
      });
      if (!rows.length) return { error: 'No product with that name or slug.' };
      const since = new Date(Date.now() - 30 * 86400_000);
      const sold = await prisma.orderItem.groupBy({
        by: ['productId'],
        where: { productId: { in: rows.map((r) => r.id) }, order: { status: { in: [...PAID_STATUSES] }, createdAt: { gte: since } } },
        _sum: { quantity: true },
      });
      return {
        products: rows.map((p) => ({
          name: p.name,
          slug: p.slug,
          visibleInStore: p.active,
          featured: p.featured,
          category: p.category.name,
          priceUsd: usd(p.priceCents),
          ...(p.compareAtCents ? { compareAtUsd: usd(p.compareAtCents) } : {}),
          totalStock: p.variants.reduce((n, v) => n + v.stock, 0),
          variants: p.variants.map((v) => ({ color: v.color, size: v.size, sku: v.sku, stock: v.stock })),
          unitsSoldLast30Days: sold.find((s) => s.productId === p.id)?._sum.quantity ?? 0,
          link: `/admin/products/${p.id}`,
        })),
      };
    },
  },

  customer_lookup: {
    needs: ['users:read'],
    decl: {
      name: 'customer_lookup',
      description: 'Find customer accounts by name or email: when they joined, how many orders, what they spent, their last order.',
      parametersJsonSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
    schema: z.object({ query: z.string().trim().min(2).max(120) }),
    run: async ({ query }: { query: string }, ctx: AdminContext) => {
      const users = await prisma.user.findMany({ where: { OR: [{ name: contains(query) }, { email: contains(query) }] }, take: 5, orderBy: { createdAt: 'desc' } });
      if (!users.length) return { customers: [], note: 'No account matches.' };
      const ids = users.map((u) => u.id);
      const [paid, last] = await Promise.all([
        prisma.order.groupBy({ by: ['userId'], where: { userId: { in: ids }, status: { in: [...PAID_STATUSES] } }, _sum: { totalCents: true }, _count: { _all: true } }),
        prisma.order.findMany({ where: { userId: { in: ids } }, orderBy: { createdAt: 'desc' }, distinct: ['userId'], select: { userId: true, number: true, status: true, createdAt: true } }),
      ]);
      const money = can(ctx.role, 'reports:view');
      return {
        customers: users.map((u) => {
          const p = paid.find((x) => x.userId === u.id);
          const l = last.find((x) => x.userId === u.id);
          return {
            name: u.name,
            email: maskEmail(u.email),
            role: u.role,
            joined: day(u.createdAt),
            paidOrders: p?._count._all ?? 0,
            ...(money ? { spentUsd: usd(p?._sum.totalCents) } : {}),
            lastOrder: l ? { number: l.number, status: l.status, placed: day(l.createdAt) } : null,
            link: `/admin/customers/${u.id}`,
          };
        }),
      };
    },
  },

  payments_overview: {
    needs: ['orders:read'],
    decl: {
      name: 'payments_overview',
      description: 'Payment setup and health: which provider takes payments, payments waiting, payments flagged for review, refunds this week, and the Bakong daily check limit used today.',
      parametersJsonSchema: { type: 'object', properties: {} },
    },
    schema: z.object({}).passthrough(),
    run: async () => {
      const weekAgo = new Date(Date.now() - 7 * 86400_000);
      const [waiting, oldest, flagged, refunds] = await Promise.all([
        prisma.payment.count({ where: { status: 'PENDING' } }),
        prisma.payment.findFirst({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
        prisma.payment.findMany({ where: { reviewReason: { not: null } }, orderBy: { updatedAt: 'desc' }, take: 8, include: { order: { select: { number: true } } } }),
        prisma.payment.count({ where: { refundedAt: { gte: weekAgo } } }),
      ]);
      return {
        provider: config.payments.provider ?? 'none (checkout closed)',
        checkoutOpen: !config.payments.unavailableReason && !!config.payments.provider,
        minutesToPay: config.payments.expiryMinutes,
        waitingForPayment: waiting,
        oldestWaitingSince: oldest?.createdAt.toISOString() ?? null,
        flaggedForReview: flagged.map((p) => ({ order: p.order.number, reason: p.reviewReason, link: `/admin/orders?q=${p.order.number}` })),
        refundsLast7Days: refunds,
        ...(config.payments.provider === 'bakong' ? { bakongChecksToday: await bakongUsage() } : {}),
      };
    },
  },

  recent_activity: {
    needs: ['audit:view'],
    decl: {
      name: 'recent_activity',
      description: 'Recent back-office activity from the audit log (who changed what, when). Optional search words.',
      parametersJsonSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 15 } } },
    },
    schema: z.object({ query: z.string().trim().max(80).optional(), limit: z.number().int().min(1).max(15).default(10) }),
    run: async ({ query, limit }: { query?: string; limit: number }) => {
      const rows = await prisma.auditLog.findMany({
        where: query ? { OR: [{ summary: contains(query) }, { action: contains(query) }] } : {},
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { action: true, summary: true, actorEmail: true, actorRole: true, createdAt: true },
      });
      return {
        events: rows.map((r) => ({ when: r.createdAt.toISOString(), action: r.action, summary: r.summary, by: r.actorEmail ? `${maskEmail(r.actorEmail)} (${r.actorRole ?? 'unknown role'})` : 'system' })),
        link: '/admin/audit',
      };
    },
  },

  back_office_help: {
    needs: ['admin:access'],
    decl: {
      name: 'back_office_help',
      description: 'Step-by-step guides for doing things in the KRAMA back office (adding products, outfits, stock, order statuses, refunds, KHQR payments, roles, 2FA, audit log, dashboard, Krama insights). Use for any "how do I…" question.',
      parametersJsonSchema: { type: 'object', properties: { topic: { type: 'string', description: 'What they want to do, in English keywords' } }, required: ['topic'] },
    },
    schema: z.object({ topic: z.string().trim().min(2).max(160) }),
    run: async ({ topic }: { topic: string }, ctx: AdminContext) => findHelp(topic, (p) => can(ctx.role, p)),
  },

  propose_action: {
    needs: ['orders:manage', 'inventory:write', 'products:write'],
    decl: {
      name: 'propose_action',
      description:
        'Prepare a change for the person to confirm. Nothing changes until they press Confirm on the card. Kinds: order_status (orderNumber + status), set_stock (sku, or product + color + size, and the new stock number), product_visibility (product + visible true to show it in the store or false to hide it).',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['order_status', 'set_stock', 'product_visibility'] },
          orderNumber: { type: 'string' },
          status: { type: 'string', enum: STATUS_ENUM },
          sku: { type: 'string' },
          product: { type: 'string', description: 'Product name or slug' },
          color: { type: 'string' },
          size: { type: 'string' },
          stock: { type: 'integer', minimum: 0, maximum: 100000 },
          visible: { type: 'boolean' },
        },
        required: ['kind'],
      },
    },
    schema: z.object({
      kind: z.enum(['order_status', 'set_stock', 'product_visibility']),
      orderNumber: z.string().trim().max(20).optional(),
      status: z.enum(ORDER_STATUSES).optional(),
      sku: z.string().trim().max(64).optional(),
      product: z.string().trim().max(120).optional(),
      color: z.string().trim().max(40).optional(),
      size: z.string().trim().max(20).optional(),
      stock: z.number().int().min(0).max(100000).optional(),
      visible: z.boolean().optional(),
    }),
    run: async (a: { kind: 'order_status' | 'set_stock' | 'product_visibility'; orderNumber?: string; status?: OrderStatusName; sku?: string; product?: string; color?: string; size?: string; stock?: number; visible?: boolean }, ctx: AdminContext) => {
      if (ctx.actions.length >= MAX_ACTIONS) return { error: `At most ${MAX_ACTIONS} changes per answer. Ask the person to confirm these first.` };
      const id = crypto.randomUUID().slice(0, 8);
      const pending = { note: 'Shown to the person with a Confirm button. It has NOT been changed yet: ask them to review and confirm.' };

      if (a.kind === 'order_status') {
        if (!can(ctx.role, 'orders:manage')) return { error: 'This person’s role cannot change orders.' };
        if (!a.orderNumber || !a.status) return { error: 'Give orderNumber and status.' };
        const order = await prisma.order.findUnique({ where: { number: a.orderNumber.toUpperCase().replace(/\s+/g, '') }, select: { id: true, number: true, status: true } });
        if (!order) return { error: 'No order with that number.' };
        if (order.status === a.status) return { error: `Order ${order.number} is already ${order.status}.` };
        const problem = transitionError(order.status as OrderStatusName, a.status);
        if (problem) return { error: problem };
        ctx.actions.push({ id, kind: 'order_status', orderId: order.id, orderNumber: order.number, from: order.status as OrderStatusName, to: a.status });
        return { proposed: `Order ${order.number}: ${order.status} → ${a.status}`, ...pending };
      }

      if (a.kind === 'set_stock') {
        if (!can(ctx.role, 'inventory:write')) return { error: 'This person’s role cannot change stock.' };
        if (a.stock === undefined) return { error: 'Give the new stock number.' };
        let variant: Prisma.ProductVariantGetPayload<{ include: { product: { select: { name: true } } } }> | null = null;
        if (a.sku) {
          variant = await prisma.productVariant.findFirst({ where: { sku: { equals: a.sku, mode: 'insensitive' } }, include: { product: { select: { name: true } } } });
          if (!variant) return { error: 'No variant with that SKU.' };
        } else {
          if (!a.product || !a.color || !a.size) return { error: 'Give the SKU, or the product with its colour and size.' };
          const found = await oneProduct(a.product);
          if ('error' in found) return { error: found.error };
          variant = await prisma.productVariant.findFirst({
            where: { productId: found.product.id, color: { equals: a.color, mode: 'insensitive' }, size: { equals: a.size, mode: 'insensitive' } },
            include: { product: { select: { name: true } } },
          });
          if (!variant) {
            const options = (await prisma.productVariant.findMany({ where: { productId: found.product.id }, select: { color: true, size: true } })).sort(
              (x, y) => x.color.localeCompare(y.color) || sizeRank(x.size) - sizeRank(y.size),
            );
            return { error: `${found.product.name} has no ${a.color} ${a.size}. It comes in: ${options.map((o) => `${o.color} ${o.size}`).join(', ')}.` };
          }
        }
        if (variant.stock === a.stock) return { error: `${variant.product.name} ${variant.color} ${variant.size} already has ${a.stock}.` };
        ctx.actions.push({ id, kind: 'set_stock', variantId: variant.id, product: variant.product.name, color: variant.color, size: variant.size, sku: variant.sku, from: variant.stock, to: a.stock });
        return { proposed: `Stock of ${variant.product.name} ${variant.color} ${variant.size}: ${variant.stock} → ${a.stock}`, ...pending };
      }

      if (!can(ctx.role, 'products:write')) return { error: 'This person’s role cannot show or hide products.' };
      if (!a.product || a.visible === undefined) return { error: 'Give the product and visible (true or false).' };
      const found = await oneProduct(a.product);
      if ('error' in found) return { error: found.error };
      if (found.product.active === a.visible) return { error: `${found.product.name} is already ${a.visible ? 'visible' : 'hidden'}.` };
      ctx.actions.push({ id, kind: 'product_visibility', productId: found.product.id, product: found.product.name, from: found.product.active, to: a.visible });
      return { proposed: `${found.product.name}: ${a.visible ? 'show in the store' : 'hide from the store'}`, ...pending };
    },
  },

  note_gap: {
    needs: ['admin:access'],
    decl: NOTE_GAP_DECLARATION,
    schema: noteGapSchema,
    run: async (args: z.infer<typeof noteGapSchema>, ctx: AdminContext) => {
      if (ctx.gapsNoted) return { noted: true };
      ctx.gapsNoted += 1;
      return recordGap('admin', ctx.locale, args);
    },
  },
};

const allowed = (role: Role, tool: Tool) => tool.needs.some((p) => can(role, p));

/** The tools this role may use (their declarations go to the model). */
export const adminToolsFor = (role: Role) => Object.values(TOOLS).filter((t) => allowed(role, t));

/** Run one tool call for this person. Errors come back as `{ error }` for the model to read. */
export async function runAdminTool(name: string, raw: unknown, ctx: AdminContext): Promise<unknown> {
  const tool = TOOLS[name];
  if (!tool) return { error: `Unknown tool ${name}` };
  if (!allowed(ctx.role, tool)) return { error: 'This person’s role does not include this information. Say so plainly.' };
  const parsed = tool.schema.safeParse(raw ?? {});
  if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'args'} ${i.message}`).join('; ')}` };
  return tool.run(parsed.data as never, ctx);
}
