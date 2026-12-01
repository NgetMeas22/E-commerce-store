import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { body } from '../../lib/validate.js';
import { notFound } from '../../lib/http.js';
import { requireAuth, userId } from '../../middleware/auth.js';

export const addressesRouter = Router();
addressesRouter.use(requireAuth);

export const addressSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the recipient’s full name').max(100),
  line1: z.string().trim().min(3, 'Enter a street address').max(160),
  line2: z.string().trim().max(160).optional().or(z.literal('')).transform((v) => v || null),
  city: z.string().trim().min(2, 'Enter a city').max(80),
  region: z.string().trim().max(80).optional().or(z.literal('')).transform((v) => v || null),
  postalCode: z.string().trim().min(3, 'Enter a postal code').max(16),
  country: z.string().trim().min(2, 'Choose a country').max(56),
  phone: z.string().trim().max(32).optional().or(z.literal('')).transform((v) => v || null),
});

const list = (uid: string) => prisma.address.findMany({ where: { userId: uid }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] });

addressesRouter.get('/', async (req, res) => {
  res.json({ addresses: await list(userId(req)) });
});

addressesRouter.post('/', async (req, res) => {
  const uid = userId(req);
  const data = body(req, addressSchema.extend({ isDefault: z.boolean().optional() }));
  const count = await prisma.address.count({ where: { userId: uid } });
  const isDefault = data.isDefault || count === 0;
  await prisma.$transaction(async (tx) => {
    if (isDefault) await tx.address.updateMany({ where: { userId: uid }, data: { isDefault: false } });
    await tx.address.create({ data: { ...data, isDefault, userId: uid } });
  });
  res.status(201).json({ addresses: await list(uid) });
});

addressesRouter.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const data = body(req, addressSchema.partial().extend({ isDefault: z.boolean().optional() }));
  const address = await prisma.address.findFirst({ where: { id: String(req.params.id), userId: uid } });
  if (!address) throw notFound('Address');
  await prisma.$transaction(async (tx) => {
    if (data.isDefault) await tx.address.updateMany({ where: { userId: uid }, data: { isDefault: false } });
    await tx.address.update({ where: { id: address.id }, data });
  });
  res.json({ addresses: await list(uid) });
});

addressesRouter.delete('/:id', async (req, res) => {
  const uid = userId(req);
  const address = await prisma.address.findFirst({ where: { id: String(req.params.id), userId: uid } });
  if (!address) throw notFound('Address');
  await prisma.address.delete({ where: { id: address.id } });
  if (address.isDefault) {
    const next = await prisma.address.findFirst({ where: { userId: uid }, orderBy: { createdAt: 'desc' } });
    if (next) await prisma.address.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  res.json({ addresses: await list(uid) });
});
