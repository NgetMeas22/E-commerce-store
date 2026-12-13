import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../../config.js';
import { prisma } from '../../lib/prisma.js';
import { body, idParam } from '../../lib/validate.js';
import { conflict, HttpError, notFound } from '../../lib/http.js';
import { canAccessOrder, orderInclude, serializeOrder, serializePayment } from '../orders/serialize.js';
import { demoData, type DemoOutcome } from './demo.js';
import { paymentActionLimiter } from '../../middleware/security.js';
import { cancelUnpaidOrder, checkoutProvider, providerFor, refreshPayment } from './service.js';

export const paymentsRouter = Router();

/** What checkout can offer right now. No secrets: provider name, test mode and timing only. */
paymentsRouter.get('/config', (_req, res) => {
  const provider = checkoutProvider();
  res.json({
    available: !!provider,
    provider: provider?.name ?? null,
    testMode: provider?.testMode ?? false,
    currency: config.payments.currency,
    expiryMinutes: config.payments.expiryMinutes,
  });
});

/** The payment and its order, for the owner or the holder of the order's access token. Unknown and forbidden look the same. */
async function accessiblePayment(req: Request) {
  const payment = await prisma.payment.findUnique({ where: { id: idParam(req.params.id) }, include: { order: { select: { id: true, userId: true, accessToken: true } } } });
  const token = req.query.token ?? req.body?.token;
  if (!payment || !canAccessOrder(payment.order, req.auth?.userId, token)) throw notFound('Payment');
  return payment;
}

async function current(paymentId: string, orderId: string) {
  const [payment, order] = await Promise.all([
    prisma.payment.findUniqueOrThrow({ where: { id: paymentId } }),
    prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude }),
  ]);
  // For providers with an "I've paid" button (Bakong): whether the customer can ask for a check now.
  const confirm = payment.status === 'PENDING' ? (providerFor(payment.provider).confirmState?.(payment) ?? null) : null;
  return { payment: serializePayment(payment), order: serializeOrder(order), confirm };
}

/**
 * Where the payment stands. While it is pending the provider decides whether to really ask its API now (Bakong rations
 * its requests), so polling this is how checkout learns that a payment went through or the time ran out.
 */
paymentsRouter.get('/:id', async (req, res) => {
  const payment = await accessiblePayment(req);
  if (payment.status === 'PENDING') await refreshPayment(payment.id, req, 'poll');
  res.json(await current(payment.id, payment.order.id));
});

/**
 * The customer says "I've paid": ask the provider now (within its limits: a few seconds apart, a few times per payment).
 * `checked` says whether the provider was really asked; when it wasn't, `confirm.retryAfterSeconds` says when to try.
 */
paymentsRouter.post('/:id/check', paymentActionLimiter, async (req, res) => {
  const payment = await accessiblePayment(req);
  const provider = providerFor(payment.provider);
  const before = provider.confirmState?.(payment).lastCheckedAt ?? null;
  if (payment.status === 'PENDING' && provider.confirmState) await refreshPayment(payment.id, req, 'confirm');
  const now = await current(payment.id, payment.order.id);
  res.json({ ...now, checked: now.payment.status !== 'PENDING' || (!!now.confirm && now.confirm.lastCheckedAt !== before) });
});

/**
 * Demo provider only (development and tests): the customer picks the outcome; the result then goes through the same
 * verification as a real provider's answer. There is no card form and no card data anywhere.
 */
paymentsRouter.post('/:id/demo', async (req, res) => {
  const payment = await accessiblePayment(req);
  if (payment.provider !== 'demo' || config.isProd) throw new HttpError(404, 'Payment not found', 'NOT_FOUND');
  const { outcome } = body(req, z.object({ outcome: z.enum(['succeed', 'decline']), token: z.string().optional() }));
  if (payment.status === 'PENDING') {
    // Record the choice once (it plays the provider's own record); the answer is then applied with the usual guards.
    const chosen = payment.providerData && typeof payment.providerData === 'object' && 'outcome' in payment.providerData;
    if (!chosen) await prisma.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { providerData: demoData(outcome as DemoOutcome) } });
    await refreshPayment(payment.id, req);
  }
  res.json(await current(payment.id, payment.order.id));
});

/** The customer gives up on paying: the order is cancelled and its stock released (once). */
paymentsRouter.post('/:id/cancel', paymentActionLimiter, async (req, res) => {
  const payment = await accessiblePayment(req);
  if (payment.status !== 'PENDING') throw conflict('This payment is no longer waiting to be paid');
  await cancelUnpaidOrder(payment.order.id, req, 'The customer cancelled the payment');
  res.json(await current(payment.id, payment.order.id));
});
