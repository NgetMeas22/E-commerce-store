import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { body, id } from '../../lib/validate.js';
import { notFound } from '../../lib/http.js';
import { requireAuth, userId } from '../../middleware/auth.js';
import { productListInclude, serializeListProduct } from '../catalog/serialize.js';

export const wishlistRouter = Router();

async function list(uid: string) {
  const items = await prisma.wishlistItem.findMany({
    where: { userId: uid, product: { active: true } },
    include: { product: { include: productListInclude } },
    orderBy: { createdAt: 'desc' },
  });
  return { products: items.map((i) => serializeListProduct(i.product)) };
}

/** Guest wishlist: resolve product ids kept in localStorage. */
wishlistRouter.post('/resolve', async (req, res) => {
  const { productIds } = body(req, z.object({ productIds: z.array(id).max(100) }));
  const products = await prisma.product.findMany({ where: { id: { in: productIds }, active: true }, include: productListInclude });
  const order = new Map(productIds.map((p, i) => [p, i]));
  products.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  res.json({ products: products.map(serializeListProduct) });
});

wishlistRouter.get('/', requireAuth, async (req, res) => {
  res.json(await list(userId(req)));
});

wishlistRouter.post('/', requireAuth, async (req, res) => {
  const uid = userId(req);
  const { productId } = body(req, z.object({ productId: id }));
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) throw notFound('Product');
  await prisma.wishlistItem.upsert({
    where: { userId_productId: { userId: uid, productId } },
    create: { userId: uid, productId },
    update: {},
  });
  res.status(201).json(await list(uid));
});

wishlistRouter.delete('/:productId', requireAuth, async (req, res) => {
  const uid = userId(req);
  await prisma.wishlistItem.deleteMany({ where: { userId: uid, productId: String(req.params.productId) } });
  res.json(await list(uid));
});

wishlistRouter.post('/merge', requireAuth, async (req, res) => {
  const uid = userId(req);
  const { productIds } = body(req, z.object({ productIds: z.array(id).max(100) }));
  const existing = await prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true } });
  await prisma.wishlistItem.createMany({
    data: existing.map((p) => ({ userId: uid, productId: p.id })),
    skipDuplicates: true,
  });
  res.json(await list(uid));
});
