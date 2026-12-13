import { Router, type Request } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../../config.js';
import { prisma, Prisma } from '../../lib/prisma.js';
import { body, id } from '../../lib/validate.js';
import { badRequest, conflict, HttpError, notFound } from '../../lib/http.js';
import { requireAuth, userId } from '../../middleware/auth.js';
import { checkoutBuyerLimiter, checkoutIpLimiter, paymentActionLimiter } from '../../middleware/security.js';
import { addressSchema } from '../addresses/routes.js';
import { computeTotals } from '../cart/routes.js';
import { pickImage } from '../catalog/serialize.js';
import { audit } from '../../lib/audit.js';
import { cancelUnpaidOrder, checkoutProvider, endPayment, paymentsUnavailable, providerFor, refundOrder } from '../payments/service.js';
import { canAccessOrder, orderInclude, serializeOrder, serializePayment, type OrderWithItems } from './serialize.js';

export { serializeOrder } from './serialize.js';

export const ordersRouter = Router();

const orderNumber = () => 'KR-' + crypto.randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(7, '0').slice(-7);

const checkoutSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  shipping: addressSchema,
  /** Required for guests; ignored for signed-in users (their server bag is used). */
  items: z.array(z.object({ variantId: id, quantity: z.number().int().min(1).max(10) })).max(50).optional(),
  saveAddress: z.boolean().optional(),
});

/** At most this many of one item (variant) per order, however the bag lists it. */
const MAX_PER_ITEM = 10;
/** Orders waiting for payment hold their stock, so one buyer can have only this many at a time. */
export const MAX_UNPAID_ORDERS = 3;

/** One line per variant: a bag listing the same item twice is added up, and too many of one item is refused. */
function mergeLines(lines: { variantId: string; quantity: number }[]) {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.quantity);
  if ([...merged.values()].some((q) => q > MAX_PER_ITEM)) {
    throw new HttpError(400, `You can buy at most ${MAX_PER_ITEM} of one item per order.`, 'TOO_MANY_OF_ONE_ITEM');
  }
  return [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
}

/** A client-made random key per checkout attempt (header `Idempotency-Key`). Retries with the same key get the same order. */
const CHECKOUT_KEY = /^[A-Za-z0-9_-]{16,100}$/;

/** Stored hashed and scoped to the buyer, so one buyer's key can never find another buyer's order. */
function checkoutKey(req: Request, email: string, uid: string | null) {
  const raw = req.get('idempotency-key') ?? (typeof req.body?.checkoutKey === 'string' ? req.body.checkoutKey : '');
  if (!CHECKOUT_KEY.test(raw)) {
    throw new HttpError(400, 'This checkout is missing its safety key. Reload the page and try again.', 'IDEMPOTENCY_KEY_REQUIRED');
  }
  return crypto.createHash('sha256').update(`${uid ? `user:${uid}` : `guest:${email}`}|${raw}`).digest('hex');
}

const checkoutResponse = (order: OrderWithItems) => ({
  order: serializeOrder(order),
  payment: order.payments?.[0] ? serializePayment(order.payments[0]) : null,
});

const isUniqueViolation = (e: unknown, field: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && JSON.stringify(e.meta ?? {}).includes(field);

/**
 * Place an order. The order is created PENDING with its stock reserved and a pending payment, then the payment
 * provider is asked to start the payment. Nothing here marks an order paid: that only happens when the provider
 * confirms the payment (see modules/payments). Card details are refused outright.
 */
ordersRouter.post('/', checkoutIpLimiter, checkoutBuyerLimiter, async (req, res) => {
  if (req.body && typeof req.body === 'object' && 'payment' in req.body) {
    throw new HttpError(400, 'KRAMA never accepts card details. You pay with the payment provider after the order is placed.', 'CARD_DETAILS_REJECTED');
  }
  const data = body(req, checkoutSchema);
  const uid = req.auth?.userId ?? null;
  const key = checkoutKey(req, data.email, uid);

  // The same checkout sent again (double click, flaky network, refresh): return what the first one made.
  const existing = await prisma.order.findUnique({ where: { checkoutKey: key }, include: orderInclude });
  if (existing) return res.status(200).json({ ...checkoutResponse(existing), replayed: true });

  const provider = checkoutProvider();
  if (!provider) throw paymentsUnavailable();

  // Each unpaid order holds its stock until it is paid or expires: a buyer gets only a few at a time.
  const unpaid = await prisma.order.count({ where: { status: 'PENDING', ...(uid ? { userId: uid } : { userId: null, email: data.email }) } });
  if (unpaid >= MAX_UNPAID_ORDERS) {
    throw new HttpError(
      429,
      `You already have ${unpaid} orders waiting for payment. Pay or cancel one of them first; unpaid orders are cancelled automatically after ${config.payments.expiryMinutes} minutes.`,
      'TOO_MANY_UNPAID_ORDERS',
      { count: unpaid, expiryMinutes: config.payments.expiryMinutes },
    );
  }

  const lines = mergeLines(
    uid ? (await prisma.cartItem.findMany({ where: { userId: uid } })).map((l) => ({ variantId: l.variantId, quantity: l.quantity })) : (data.items ?? []),
  );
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
  const currency = config.payments.currency;
  const expiresAt = new Date(Date.now() + config.payments.expiryMinutes * 60_000);

  let order: OrderWithItems & { payments: NonNullable<OrderWithItems['payments']> };
  try {
    order = await prisma.$transaction(async (tx) => {
      // Reserve: decrement only while enough is left, so two checkouts can never oversell.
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
          status: 'PENDING',
          currency,
          checkoutKey: key,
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
          payments: {
            create: {
              provider: provider.name,
              testMode: provider.testMode,
              amountCents: totals.totalCents,
              currency,
              idempotencyKey: crypto.randomUUID(),
              expiresAt,
            },
          },
        },
        include: orderInclude,
      });
      if (uid && data.saveAddress) {
        const count = await tx.address.count({ where: { userId: uid } });
        await tx.address.create({ data: { ...data.shipping, userId: uid, isDefault: count === 0 } });
      }
      return created;
    });
  } catch (e) {
    // Two identical requests at the same moment: the second loses the unique key and returns the first's order.
    if (isUniqueViolation(e, 'checkoutKey')) {
      const first = await prisma.order.findUnique({ where: { checkoutKey: key }, include: orderInclude });
      if (first) return res.status(200).json({ ...checkoutResponse(first), replayed: true });
    }
    throw e;
  }

  // Start the payment with the provider (may be a network call, so outside the transaction).
  const payment = order.payments[0]!;
  try {
    const started = await provider.create({
      paymentId: payment.id,
      orderNumber: order.number,
      amountCents: payment.amountCents,
      currency: payment.currency,
      expiresAt: payment.expiresAt,
      idempotencyKey: payment.idempotencyKey,
    });
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        providerRef: started.providerRef,
        instructions: started.instructions,
        providerData: (started.providerData ?? {}) as Prisma.InputJsonValue,
        method: started.method,
      },
    });
  } catch (err) {
    // Nothing was charged: cancel the order and put the stock back, then report the problem.
    await endPayment(payment.id, 'FAILED', { eventId: `start-failed:${payment.id}`, code: 'START_FAILED', message: 'The payment could not be started.' }, req);
    req.log.error({ err, paymentId: payment.id }, 'Starting a payment failed');
    throw err instanceof HttpError ? err : new HttpError(502, 'We could not start the payment. Nothing was charged. Please try again.', 'PAYMENT_START_FAILED');
  }

  const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
  res.status(201).json(checkoutResponse(fresh));
});

ordersRouter.get('/', requireAuth, async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { userId: userId(req) },
    include: orderInclude,
    orderBy: { createdAt: 'desc' },
  });
  res.json({ orders: orders.map((o) => serializeOrder(o)) });
});

/** Owner (signed in) or anyone holding the order's access token (guest confirmation link). Unknown and forbidden look the same. */
async function findAccessibleOrder(number: string, sessionUser: string | undefined, token: unknown) {
  const order = await prisma.order.findUnique({ where: { number }, include: orderInclude });
  if (!order || !canAccessOrder(order, sessionUser, token)) throw notFound('Order');
  return order;
}

ordersRouter.get('/:number', async (req, res) => {
  const order = await findAccessibleOrder(String(req.params.number), req.auth?.userId, req.query.token);
  res.json({ order: serializeOrder(order), payment: order.payments[0] ? serializePayment(order.payments[0]) : null });
});

/**
 * Customer cancellation, before shipping. Unpaid: the pending payment is cancelled and the stock released.
 * Paid: refunded through the provider when it can (otherwise the customer is asked to contact the shop), then cancelled.
 */
ordersRouter.post('/:number/cancel', paymentActionLimiter, async (req, res) => {
  const order = await findAccessibleOrder(String(req.params.number), req.auth?.userId, req.query.token ?? req.body?.token);
  const who = req.auth ? 'the customer' : 'a guest with the order link';
  const from = order.status;

  if (from === 'PENDING') {
    const cancelled = await cancelUnpaidOrder(order.id, req, `Cancelled by ${who}`);
    if (!cancelled) {
      // It changed meanwhile (paid a moment ago, or already cancelled): answer with the current state.
      const now = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
      if (now.status !== 'PAID') throw conflict('This order can no longer be cancelled');
      return cancelPaid(now);
    }
  } else if (from === 'PAID') {
    return cancelPaid(order);
  } else {
    throw conflict(from === 'CANCELLED' || from === 'REFUNDED' ? 'This order is already cancelled' : 'This order has already shipped and can no longer be cancelled');
  }

  await audit(req, {
    action: 'order.cancelled_by_customer',
    summary: `${order.number} cancelled by ${who} before payment; items restocked`,
    entityType: 'Order',
    entityId: order.id,
    metadata: { from, to: 'CANCELLED' },
  });
  const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
  res.json({ order: serializeOrder(updated) });

  async function cancelPaid(paid: OrderWithItems) {
    const payment = paid.payments?.find((p) => p.status === 'SUCCEEDED');
    if (payment && !providerFor(payment.provider).supportsRefunds) {
      throw new HttpError(409, 'This order is paid. Contact us to cancel it and we will refund you.', 'CANCEL_NEEDS_SUPPORT');
    }
    await refundOrder(paid.id, req, { reason: `Cancelled by ${who} before shipping` });
    await audit(req, {
      action: 'order.cancelled_by_customer',
      summary: `${paid.number} cancelled by ${who} after payment; refunded and items restocked`,
      entityType: 'Order',
      entityId: paid.id,
      metadata: { from: 'PAID', to: 'CANCELLED' },
    });
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: paid.id }, include: orderInclude });
    res.json({ order: serializeOrder(updated) });
  }
});
