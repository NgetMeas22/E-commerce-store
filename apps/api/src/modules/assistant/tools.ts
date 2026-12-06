import type { FunctionDeclaration } from '@google/genai';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { buildWhere } from '../catalog/routes.js';
import { productListInclude, serializeDetailProduct, serializeListProduct, type ListProductDTO } from '../catalog/serialize.js';
import { lookOrder, slotToApi } from '../looks/routes.js';
import { NOTE_GAP_DECLARATION, noteGapSchema, recordGap } from './insights.js';

/**
 * What Krama can look up. Read-only: no tool changes the store (note_gap only records a question Krama couldn't answer). Arguments come from the model, so every tool
 * validates them; results are compact facts with no addresses, phone numbers or emails.
 */

export type ToolContext = {
  /** The signed-in customer, if any. Order lookups are limited to what this person may see. */
  userId: string | null;
  /** Products Krama chose to show as cards under its reply (in order, at most 4). */
  shown: string[];
  /** Every product a tool returned this turn (slug → name), so products named in the reply can get cards too. */
  found?: Map<string, string>;
  /** The page language, kept with any gap Krama notes. */
  locale?: 'km' | 'en';
  /** Gaps noted this reply (one is enough). */
  gapsNoted?: number;
};

const CATEGORY_SLUGS = ['tops', 'bottoms', 'outerwear', 'shoes', 'bags', 'watches', 'accessories'];
const MAX_CARDS = 4;

export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'search_products',
    description:
      'Search the KRAMA catalogue (active products only). The catalogue is in English: translate Khmer words to short English keywords first (e.g. "អាវយឺតខ្មៅ" → "black tee"). Use few words; try again with fewer or different words if nothing is found.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'English keywords: item type, colour, material. e.g. "linen shirt", "white sneaker"' },
        category: { type: 'string', enum: CATEGORY_SLUGS },
        minPriceUsd: { type: 'number' },
        maxPriceUsd: { type: 'number' },
        size: { type: 'string', description: 'Only products with this size in stock, e.g. "M", "42", "32"' },
        onSale: { type: 'boolean' },
        newIn: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 8 },
      },
    },
  },
  {
    name: 'get_product',
    description: 'Full details of one product: description, material, details, and which colour/size combinations are in stock. Use before giving size advice.',
    parametersJsonSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] },
  },
  {
    name: 'list_outfits',
    description: 'Styled outfits from the store ("Try the look"): each with its pieces and prices. Use for outfit or styling ideas.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'track_order',
    description:
      'Order status. Signed-in customers: call without arguments for their recent orders, or with an order number. Guests: need BOTH the order number (like KR-0AB12CD) and the email used at checkout.',
    parametersJsonSchema: {
      type: 'object',
      properties: { orderNumber: { type: 'string' }, email: { type: 'string' } },
    },
  },
  {
    name: 'show_products',
    description: `Show product cards (photo, price, Add to bag) under your reply. Call it whenever you recommend specific products. Up to ${MAX_CARDS} slugs from search or outfit results.`,
    parametersJsonSchema: { type: 'object', properties: { slugs: { type: 'array', items: { type: 'string' }, maxItems: MAX_CARDS } }, required: ['slugs'] },
  },
  NOTE_GAP_DECLARATION,
];

const usd = (cents: number) => Math.round(cents) / 100;

function productSummary(p: ListProductDTO) {
  return {
    slug: p.slug,
    name: p.name,
    priceUsd: usd(p.priceCents),
    ...(p.compareAtCents ? { wasUsd: usd(p.compareAtCents) } : {}),
    category: p.category.name,
    colors: p.colors.map((c) => (c.inStock ? c.name : `${c.name} (sold out)`)),
    sizes: p.sizes,
    inStock: p.inStock,
    isNew: p.isNew,
    rating: p.ratingCount ? Number(p.rating.toFixed(1)) : null,
  };
}

const STATUS_TEXT: Record<string, string> = {
  PENDING: 'placed, waiting for payment',
  PAID: 'paid, being prepared',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
};

type OrderRow = Awaited<ReturnType<typeof findOrders>>[number];
const findOrders = (where: { userId?: string; number?: string }, take: number) =>
  prisma.order.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take,
    include: { items: { select: { name: true, color: true, size: true, quantity: true } }, payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } } },
  });

function orderSummary(o: OrderRow, owner: boolean) {
  return {
    number: o.number,
    status: STATUS_TEXT[o.status] ?? o.status,
    payment: o.payments[0]?.status?.toLowerCase() ?? (o.paidAt ? 'paid' : null),
    placedOn: o.createdAt.toISOString().slice(0, 10),
    totalUsd: usd(o.totalCents),
    items: o.items.map((i) => `${i.quantity} × ${i.name} (${i.color}, ${i.size})`),
    canStillCancel: o.status === 'PENDING' || o.status === 'PAID',
    ...(owner ? { link: `/account/orders/${o.number}` } : { howToOpen: 'the link in the order confirmation' }),
  };
}

const schemas = {
  search_products: z.object({
    query: z.string().trim().max(80).optional(),
    category: z.enum(CATEGORY_SLUGS as [string, ...string[]]).optional(),
    minPriceUsd: z.number().min(0).max(100000).optional(),
    maxPriceUsd: z.number().min(0).max(100000).optional(),
    size: z.string().trim().max(12).optional(),
    onSale: z.boolean().optional(),
    newIn: z.boolean().optional(),
    limit: z.number().int().min(1).max(8).optional(),
  }),
  get_product: z.object({ slug: z.string().trim().min(1).max(120) }),
  list_outfits: z.object({}).passthrough(),
  track_order: z.object({ orderNumber: z.string().trim().max(20).optional(), email: z.string().trim().max(200).optional() }),
  show_products: z.object({ slugs: z.array(z.string().trim().max(120)).max(8) }),
  note_gap: noteGapSchema,
};
export type ToolName = keyof typeof schemas;
export const isToolName = (n: string): n is ToolName => n in schemas;

/** Run one tool call. Errors come back as `{ error }` for the model to read, never as exceptions. */
export async function runTool(name: string, rawArgs: unknown, ctx: ToolContext): Promise<unknown> {
  if (!isToolName(name)) return { error: `Unknown tool ${name}` };
  const parsed = schemas[name].safeParse(rawArgs ?? {});
  if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'args'} ${i.message}`).join('; ')}` };
  const args = parsed.data as Record<string, unknown>;

  switch (name) {
    case 'search_products': {
      const a = args as z.infer<typeof schemas.search_products>;
      const limit = a.limit ?? 6;
      const where = buildWhere({
        q: a.query || undefined,
        category: a.category,
        min: a.minPriceUsd !== undefined ? Math.round(a.minPriceUsd * 100) : undefined,
        max: a.maxPriceUsd !== undefined ? Math.round(a.maxPriceUsd * 100) : undefined,
        sizes: a.size ? [a.size.toUpperCase() === 'ONE SIZE' ? 'One Size' : a.size.toUpperCase()] : undefined,
        sort: 'featured',
        page: 1,
        limit,
        new: a.newIn ? 'true' : undefined,
        sale: a.onSale ? 'true' : undefined,
      });
      const [total, rows] = await Promise.all([
        prisma.product.count({ where }),
        prisma.product.findMany({ where, include: productListInclude, orderBy: [{ featured: 'desc' }, { rating: 'desc' }], take: limit }),
      ]);
      for (const r of rows) ctx.found?.set(r.slug, r.name);
      return { total, products: rows.map((r) => productSummary(serializeListProduct(r))) };
    }

    case 'get_product': {
      const { slug } = args as z.infer<typeof schemas.get_product>;
      const row = await prisma.product.findUnique({ where: { slug }, include: productListInclude });
      if (!row || !row.active) return { error: 'No active product with that slug. Search first.' };
      const p = serializeDetailProduct(row);
      ctx.found?.set(p.slug, p.name);
      return {
        ...productSummary(p),
        description: p.description,
        material: p.material,
        details: p.details,
        // Exact counts stay private; "few left" is enough to be helpful.
        availability: p.variants.map((v) => `${v.color} ${v.size}: ${v.stock === 0 ? 'sold out' : v.stock <= 3 ? 'only a few left' : 'in stock'}`),
      };
    }

    case 'list_outfits': {
      const looks = await prisma.look.findMany({
        where: { active: true },
        orderBy: lookOrder,
        take: 8,
        include: { items: { where: { product: { active: true } }, orderBy: { position: 'asc' }, include: { product: { select: { name: true, slug: true, priceCents: true } } } } },
      });
      for (const l of looks) for (const i of l.items) ctx.found?.set(i.product.slug, i.product.name);
      return {
        outfits: looks
          .filter((l) => l.items.length >= 2)
          .map((l) => ({
            name: l.name,
            mood: l.mood,
            pieces: l.items.map((i) => ({ place: slotToApi(i.slot), product: i.product.name, slug: i.product.slug, colour: i.color, priceUsd: usd(i.product.priceCents) })),
            totalUsd: usd(l.items.reduce((s, i) => s + i.product.priceCents, 0)),
          })),
      };
    }

    case 'track_order': {
      const a = args as z.infer<typeof schemas.track_order>;
      const number = a.orderNumber?.toUpperCase().replace(/\s+/g, '');
      if (!number) {
        if (!ctx.userId) return { needsDetails: 'Ask for the order number and the email used at checkout, or suggest signing in to see all orders.' };
        const mine = await findOrders({ userId: ctx.userId }, 5);
        return mine.length ? { orders: mine.map((o) => orderSummary(o, true)) } : { orders: [], note: 'This account has no orders yet.' };
      }
      const [order] = await findOrders({ number }, 1);
      const owner = !!order && !!ctx.userId && order.userId === ctx.userId;
      const emailMatches = !!order && !!a.email && a.email.trim().toLowerCase() === order.email.toLowerCase();
      // Same answer for "no such order" and "not yours", so order numbers can't be probed.
      if (!order || (!owner && !emailMatches)) {
        return { found: false, note: ctx.userId ? 'No order with that number on this account. Check the number, or the email used at checkout.' : 'No order matches that number and email together.' };
      }
      return { found: true, order: orderSummary(order, owner) };
    }

    case 'show_products': {
      const { slugs } = args as z.infer<typeof schemas.show_products>;
      const unique = [...new Set(slugs)].filter((s) => !ctx.shown.includes(s));
      const rows = await prisma.product.findMany({ where: { slug: { in: unique }, active: true }, select: { slug: true, name: true } });
      for (const s of unique) {
        if (ctx.shown.length >= MAX_CARDS) break;
        if (rows.some((r) => r.slug === s)) ctx.shown.push(s);
      }
      const missing = unique.filter((s) => !rows.some((r) => r.slug === s));
      return { showing: ctx.shown, ...(missing.length ? { notFound: missing } : {}) };
    }

    case 'note_gap': {
      if (ctx.gapsNoted) return { noted: true };
      ctx.gapsNoted = (ctx.gapsNoted ?? 0) + 1;
      return recordGap('store', ctx.locale ?? 'km', args);
    }
  }
}

/** The product cards for a reply: active products only, in the order Krama picked them. */
export async function productCards(slugs: string[]) {
  if (!slugs.length) return [];
  const rows = await prisma.product.findMany({ where: { slug: { in: slugs }, active: true }, include: productListInclude });
  return slugs.map((s) => rows.find((r) => r.slug === s)).filter((r) => !!r).map((r) => serializeListProduct(r));
}
