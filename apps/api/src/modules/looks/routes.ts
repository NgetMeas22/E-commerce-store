import { Router } from 'express';
import { prisma, type LookSlot, type Prisma } from '../../lib/prisma.js';
import { productListInclude, serializeListProduct } from '../catalog/serialize.js';

/** Places on the "Try the look" figure, as the web app names them (the database stores them upper-case). */
export const LOOK_SLOTS = ['head', 'eyes', 'neck', 'top', 'outer', 'wrist', 'waist', 'bottom', 'socks', 'shoes', 'carry'] as const;
export type ApiSlot = (typeof LOOK_SLOTS)[number];
export const slotToApi = (slot: LookSlot) => slot.toLowerCase() as ApiSlot;
export const slotFromApi = (slot: ApiSlot) => slot.toUpperCase() as LookSlot;

export const lookOrder = [{ position: 'asc' }, { createdAt: 'desc' }] satisfies Prisma.LookOrderByWithRelationInput[];

export const looksRouter = Router();

/**
 * Outfits for "Try the look" on the home page: active ones in back-office order. Pieces whose product is archived
 * are left out, and an outfit left with fewer than two pieces isn't shown. Products are shaped like catalogue list items.
 */
looksRouter.get('/', async (_req, res) => {
  const looks = await prisma.look.findMany({
    where: { active: true },
    orderBy: lookOrder,
    include: {
      items: {
        where: { product: { active: true } },
        orderBy: { position: 'asc' },
        include: { product: { include: productListInclude } },
      },
    },
  });
  res.json({
    looks: looks
      .map((l) => ({
        id: l.id,
        name: l.name,
        mood: l.mood,
        pieces: l.items.map((i) => ({ slot: slotToApi(i.slot), color: i.color, product: serializeListProduct(i.product) })),
      }))
      .filter((l) => l.pieces.length >= 2),
  });
});
