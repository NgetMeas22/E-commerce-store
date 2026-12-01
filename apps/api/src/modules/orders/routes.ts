import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma, type Prisma } from '../../lib/prisma.js';
import { body, id } from '../../lib/validate.js';
import { badRequest, conflict, HttpError, notFound } from '../../lib/http.js';
import { requireAuth, userId } from '../../middleware/auth.js';
import { addressSchema } from '../addresses/routes.js';
import { computeTotals } from '../cart/routes.js';
import { chargeCard } from './payment.js';
import { pickImage } from '../catalog/serialize.js';
import { audit } from '../../lib/audit.js';

export const ordersRouter = Router();

const orderInclude = { items: true } satisfies Prisma.OrderInclude;
type OrderWithItems = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export function serializeOrder(o: OrderWithItems) {
  return {
    id: o.id,
    number: o.number,
    email: o.email,
    status: o.status,
    subtotalCents: o.subtotalCents,
    shippingCents: o.shippingCents,
    taxCents: o.taxCents,
    totalCents: o.totalCents,
    shipping: {
      fullName: o.shipName,
      line1: o.shipLine1,
      line2: o.shipLine2,
      city: o.shipCity,
      region: o.shipRegion,
      postalCode: o.shipPostal,
      country: o.shipCountry,
      phone: o.shipPhone,
    },
    payment: { brand: o.paymentBrand, last4: o.paymentLast4 },
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      variantId: i.variantId,
      name: i.name,
      slug: i.slug,
      art: i.art,
      color: i.color,
      colorHex: i.colorHex,
      size: i.size,
      imageUrl: i.imageUrl,
      unitPriceCents: i.unitPriceCents,
      quantity: i.quantity,
    })),
    accessToken: o.accessToken,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

const orderNumber = () => 'KR-' + crypto.randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(7, '0').slice(-7);

const checkoutSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  shipping: addressSchema,
  payment: z.object({
    number: z.string().min(12, 'Card number is invalid').max(23),
    expiry: z.string().min(4, 'Use MM/YY').max(7),
    cvc: z.string().min(3, 'Invalid security code').max(4),
    name: z.string().trim().min(2, 'Enter the name on the card').max(100),
  }),
  /** Required for guests; ignored for signed-in users (their server bag is used). */
  items: z.array(z.object({ variantId: id, quantity: z.number().int().min(1).max(10) })).max(50).optional(),
  saveAddress: z.boolean().optional(),
});

ordersRouter.post('/', async (req, res) => {
  const data = body(req, checkoutSchema);
  const uid = req.auth?.userId ?? null;

  const lines = uid
    ? (await prisma.cartItem.findMany({ where: { userId: uid } })).map((l) => ({ variantId: l.variantId, quantity: l.quantity }))
    : (data.items ?? []);
  if (!lines.length) throw badRequest('Your bag is empty');

  const variants = await prisma.productVariant.findMany({
    where: { id: { in: lines.map((l) => l.variantId) } },
    include: { product: { include: { images: { orderBy: { sortOrder: 'asc' }, select: { url: true, color: true } } } } },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  for (const l of lines) {
    const v = byId.get(l.variantId);
    if (!v || !v.product.active) throw conflict('An item in your bag is no longer available');
    if (v.stock < l.quantity) throw conflict(`${v.product.name} (${v.color}, ${v.size}) has only ${v.stock} left`);
  }

  const subtotal = lines.reduce((s, l) => s + byId.get(l.variantId)!.product.priceCents * l.quantity, 0);
  const totals = computeTotals(subtotal);
  const charge = chargeCard(data.payment);

  const order = await prisma.$transaction(async (tx) => {
    for (const l of lines) {
      const updated = await tx.productVariant.updateMany({
        where: { id: l.variantId, stock: { gte: l.quantity } },
        data: { stock: { decrement: l.quantity } },
      });
      if (updated.count === 0) throw new HttpError(409, 'Stock changed while you were checking out. Please review your bag.', 'CONFLICT');
    }
    const created = await tx.order.create({
      data: {
        number: orderNumber(),
        userId: uid,
        email: data.email,
        status: 'PAID',
        subtotalCents: totals.subtotalCents,
        shippingCents: totals.shippingCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        shipName: data.shipping.fullName,
        shipLine1: data.shipping.line1,
        shipLine2: data.shipping.line2,
        shipCity: data.shipping.city,
        shipRegion: data.shipping.region,
        shipPostal: data.shipping.postalCode,
        shipCountry: data.shipping.country,
        shipPhone: data.shipping.phone,
        paymentBrand: charge.brand,
        paymentLast4: charge.last4,
        accessToken: crypto.randomBytes(24).toString('hex'),
        items: {
          create: lines.map((l) => {
            const v = byId.get(l.variantId)!;
            return {
              productId: v.productId,
              variantId: v.id,
              name: v.product.name,
              slug: v.product.slug,
              art: v.product.art,
              color: v.color,
              colorHex: v.colorHex,
              size: v.size,
              imageUrl: pickImage(v.product.images, v.color)?.url ?? null,
              unitPriceCents: v.product.priceCents,
              quantity: l.quantity,
            };
          }),
        },
      },
      include: orderInclude,
    });
    if (uid) {
      await tx.cartItem.deleteMany({ where: { userId: uid } });
      if (data.saveAddress) {
        const count = await tx.address.count({ where: { userId: uid } });
        await tx.address.create({ data: { ...data.shipping, userId: uid, isDefault: count === 0 } });
      }
    }
    return created;
  });

  res.status(201).json({ order: serializeOrder(order) });
});

ordersRouter.get('/', requireAuth, async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { userId: userId(req) },
    include: orderInclude,
    orderBy: { createdAt: 'desc' },
  });
  res.json({ orders: orders.map(serializeOrder) });
});

/** Owner (signed in) or anyone holding the order's access token (guest confirmation link). */
async function findAccessibleOrder(number: string, sessionUser: string | undefined, token: unknown) {
  const order = await prisma.order.findUnique({ where: { number }, include: orderInclude });
  if (!order) throw notFound('Order');
  const isOwner = sessionUser && order.userId === sessionUser;
  const hasToken =
    typeof token === 'string' &&
    token.length === order.accessToken.length &&
    crypto.timingSafeEqual(Buffer.from(token), Buffer.from(order.accessToken));
  if (!isOwner && !hasToken) throw notFound('Order');
  return order;
}

ordersRouter.get('/:number', async (req, res) => {
  const order = await findAccessibleOrder(String(req.params.number), req.auth?.userId, req.query.token);
  res.json({ order: serializeOrder(order) });
});

ordersRouter.post('/:number/cancel', async (req, res) => {
  const order = await findAccessibleOrder(String(req.params.number), req.auth?.userId, req.query.token ?? req.body?.token);
  if (!['PENDING', 'PAID'].includes(order.status)) throw conflict('This order has already shipped and can no longer be cancelled');
  const updated = await prisma.$transaction(async (tx) => {
    for (const item of order.items) {
      if (item.variantId) await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
    }
    return tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' }, include: orderInclude });
  });
  await audit(req, {
    action: 'order.cancelled_by_customer',
    summary: `${order.number} cancelled by ${req.auth ? 'the customer' : 'a guest with the order link'}; items restocked`,
    entityType: 'Order',
    entityId: order.id,
    metadata: { from: order.status, to: 'CANCELLED' },
  });
  res.json({ order: serializeOrder(updated) });
});
