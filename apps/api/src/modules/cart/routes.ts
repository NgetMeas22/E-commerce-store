import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { body, id } from '../../lib/validate.js';
import { badRequest, HttpError, notFound } from '../../lib/http.js';
import { requireAuth, userId } from '../../middleware/auth.js';
import { productListInclude, serializeListProduct } from '../catalog/serialize.js';
import { config } from '../../config.js';

export const cartRouter = Router();

const MAX_QTY = 10;
const variantInclude = { product: { include: productListInclude } } as const;

type Line = { id: string; quantity: number; variantId: string };

/** Resolve (variantId, qty) lines into display-ready bag lines + totals. Used for both server and guest bags. */
export async function resolveLines(lines: Line[]) {
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: lines.map((l) => l.variantId) } },
    include: variantInclude,
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  const items = lines
    .map((l) => {
      const v = byId.get(l.variantId);
      if (!v || !v.product.active) return null;
      return {
        id: l.id,
        quantity: l.quantity,
        variant: { id: v.id, color: v.color, colorHex: v.colorHex, size: v.size, stock: v.stock, sku: v.sku },
        product: serializeListProduct(v.product),
        lineTotalCents: v.product.priceCents * l.quantity,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return { items, totals: computeTotals(items.reduce((s, i) => s + i.lineTotalCents, 0)) };
}

export function computeTotals(subtotalCents: number) {
  const shippingCents = subtotalCents === 0 || subtotalCents >= config.shipping.freeOverCents ? 0 : config.shipping.flatCents;
  const taxCents = Math.round(subtotalCents * config.taxRate);
  return {
    subtotalCents,
    shippingCents,
    taxCents,
    totalCents: subtotalCents + shippingCents + taxCents,
    freeShippingThresholdCents: config.shipping.freeOverCents,
  };
}

async function userCart(uid: string) {
  const lines = await prisma.cartItem.findMany({ where: { userId: uid }, orderBy: { createdAt: 'asc' } });
  return resolveLines(lines);
}

const lineInput = z.object({ variantId: id, quantity: z.coerce.number().int().min(1).max(MAX_QTY).default(1) });

/** Guest bag: client keeps lines in localStorage and asks the API to price them. */
cartRouter.post('/resolve', async (req, res) => {
  const { items } = body(req, z.object({ items: z.array(lineInput).max(50) }));
  res.json(await resolveLines(items.map((i) => ({ id: i.variantId, ...i }))));
});

cartRouter.get('/', requireAuth, async (req, res) => {
  res.json(await userCart(userId(req)));
});

cartRouter.post('/items', requireAuth, async (req, res) => {
  const uid = userId(req);
  const { variantId, quantity } = body(req, lineInput);
  const variant = await prisma.productVariant.findUnique({ where: { id: variantId }, include: { product: true } });
  // Removed or archived since the page was loaded: say so plainly (the shop refreshes itself on this code).
  if (!variant || !variant.product.active) throw new HttpError(404, 'This item is no longer available. The page has been refreshed.', 'UNAVAILABLE');
  const existing = await prisma.cartItem.findUnique({ where: { userId_variantId: { userId: uid, variantId } } });
  const next = Math.min(MAX_QTY, (existing?.quantity ?? 0) + quantity);
  if (next > variant.stock) throw badRequest(variant.stock === 0 ? 'This size is sold out' : `Only ${variant.stock} left in stock`);
  await prisma.cartItem.upsert({
    where: { userId_variantId: { userId: uid, variantId } },
    create: { userId: uid, variantId, quantity: next },
    update: { quantity: next },
  });
  res.status(201).json(await userCart(uid));
});

cartRouter.patch('/items/:id', requireAuth, async (req, res) => {
  const uid = userId(req);
  const { quantity } = body(req, z.object({ quantity: z.coerce.number().int().min(1).max(MAX_QTY) }));
  const item = await prisma.cartItem.findFirst({ where: { id: String(req.params.id), userId: uid }, include: { variant: true } });
  if (!item) throw notFound('Bag item');
  if (quantity > item.variant.stock) throw badRequest(`Only ${item.variant.stock} left in stock`);
  await prisma.cartItem.update({ where: { id: item.id }, data: { quantity } });
  res.json(await userCart(uid));
});

cartRouter.delete('/items/:id', requireAuth, async (req, res) => {
  const uid = userId(req);
  await prisma.cartItem.deleteMany({ where: { id: String(req.params.id), userId: uid } });
  res.json(await userCart(uid));
});

cartRouter.delete('/', requireAuth, async (req, res) => {
  const uid = userId(req);
  await prisma.cartItem.deleteMany({ where: { userId: uid } });
  res.json(await userCart(uid));
});

/** Merge a guest bag into the signed-in user's bag (called right after login/register). */
cartRouter.post('/merge', requireAuth, async (req, res) => {
  const uid = userId(req);
  const { items } = body(req, z.object({ items: z.array(lineInput).max(50) }));
  const variants = await prisma.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } } });
  const stock = new Map(variants.map((v) => [v.id, v.stock]));
  await prisma.$transaction(async (tx) => {
    for (const line of items) {
      const available = stock.get(line.variantId);
      if (!available) continue;
      const existing = await tx.cartItem.findUnique({ where: { userId_variantId: { userId: uid, variantId: line.variantId } } });
      const quantity = Math.min(MAX_QTY, available, (existing?.quantity ?? 0) + line.quantity);
      await tx.cartItem.upsert({
        where: { userId_variantId: { userId: uid, variantId: line.variantId } },
        create: { userId: uid, variantId: line.variantId, quantity },
        update: { quantity },
      });
    }
  });
  res.json(await userCart(uid));
});
