import type { Request } from 'express';
import { config } from '../../config.js';
import { prisma, type Payment, type PaymentStatus, type Prisma } from '../../lib/prisma.js';
import { conflict, HttpError, notFound } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { logger } from '../../lib/logger.js';
import { demoProvider } from './demo.js';
import { bakongProvider } from './bakong.js';
import type { CheckReason, PaymentProvider, VerifiedPayment } from './provider.js';

/**
 * Payment and order state, in one place. The rules:
 *
 * - An order is PENDING (stock reserved) until its payment provider confirms payment; only then is it PAID.
 * - Every change is a guarded, conditional update inside a transaction ("PENDING → SUCCEEDED only if still PENDING"),
 *   so a repeated or concurrent confirmation changes nothing the second time.
 * - Provider events are stored once (unique provider + event id); repeats are ignored.
 * - Reserved stock goes back at most once per order (Order.stockReleasedAt is claimed in the same transaction).
 * - Money arriving for an order that was already cancelled never revives it: the payment is flagged for a refund.
 */

type Actor = Request | null;
type Tx = Prisma.TransactionClient;

const PROVIDERS: Record<string, PaymentProvider> = { demo: demoProvider, bakong: bakongProvider };

/** The adapter that owns an existing payment (its own, even if the store has since switched provider). */
export function providerFor(name: string): PaymentProvider {
  const provider = PROVIDERS[name];
  if (!provider) throw new HttpError(500, `Unknown payment provider "${name}"`, 'PAYMENT_PROVIDER_UNKNOWN');
  return provider;
}

let testProvider: PaymentProvider | null | undefined;
/** Tests: force the checkout provider (null = payments unavailable); undefined restores the configured one. */
export const setCheckoutProviderForTests = (p: PaymentProvider | null | undefined) => {
  testProvider = p;
};

/** The provider new checkouts use, or null when the store can't take payments right now. */
export function checkoutProvider(): PaymentProvider | null {
  if (testProvider !== undefined) return testProvider;
  if (!config.payments.provider || config.payments.unavailableReason) return null;
  return PROVIDERS[config.payments.provider] ?? null;
}

export const paymentsUnavailable = () =>
  new HttpError(503, 'Online payment is not available right now. Please try again later.', 'PAYMENTS_UNAVAILABLE');

/* ---------- Stock ---------- */

/** Put an order's reserved stock back on the shelf, exactly once. Returns false when it was already released. */
export async function releaseStock(tx: Tx, orderId: string) {
  // Claiming the row serialises concurrent attempts: the loser re-checks the condition after the winner commits.
  const claimed = await tx.order.updateMany({ where: { id: orderId, stockReleasedAt: null }, data: { stockReleasedAt: new Date() } });
  if (claimed.count === 0) return false;
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, quantity: true } });
  for (const item of items) {
    if (item.variantId) await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
  }
  return true;
}

/** Store a provider event once. False when this exact event was already processed. */
async function recordEvent(tx: Tx, payment: Payment, eventId: string, type: string, data: Prisma.InputJsonValue) {
  const r = await tx.paymentEvent.createMany({ data: [{ paymentId: payment.id, provider: payment.provider, eventId, type, data }], skipDuplicates: true });
  return r.count === 1;
}

const money = (cents: number, currency: string) => `${(cents / 100).toFixed(2)} ${currency}`;

/* ---------- Applying verified provider answers ---------- */

export async function applyVerified(paymentId: string, result: VerifiedPayment, req: Actor): Promise<void> {
  if (result.state === 'pending') return;
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { order: { select: { id: true, number: true, userId: true } } } });
  if (!payment) throw notFound('Payment');
  if (result.state === 'succeeded') return applySuccess(payment, result, req);
  await endPayment(payment.id, result.state === 'expired' ? 'EXPIRED' : 'FAILED', {
    eventId: result.eventId,
    code: result.state === 'expired' ? 'EXPIRED' : result.code,
    message: result.state === 'expired' ? 'The payment time ran out.' : result.message,
  }, req);
}

async function applySuccess(
  payment: Payment & { order: { id: string; number: string; userId: string | null } },
  r: Extract<VerifiedPayment, { state: 'succeeded' }>,
  req: Actor,
) {
  // The provider must have taken exactly what the order costs, in the order's currency.
  if (r.amountCents !== payment.amountCents || r.currency.toUpperCase() !== payment.currency.toUpperCase()) {
    const reason = `The provider reported ${money(r.amountCents, r.currency)} but the order expects ${money(payment.amountCents, payment.currency)}. Not marked paid.`;
    const flagged = await prisma.payment.updateMany({ where: { id: payment.id, reviewReason: null }, data: { reviewReason: reason } });
    logger.warn({ paymentId: payment.id, order: payment.order.number }, 'Payment amount or currency mismatch');
    if (flagged.count) {
      await audit(req, { action: 'payment.review_needed', summary: `${payment.order.number}: ${reason}`, entityType: 'Order', entityId: payment.order.id, metadata: { paymentId: payment.id, reported: { amountCents: r.amountCents, currency: r.currency } } });
    }
    return;
  }

  const outcome = await prisma.$transaction(async (tx) => {
    if (!(await recordEvent(tx, payment, r.eventId, 'succeeded', { amountCents: r.amountCents, currency: r.currency }))) return 'duplicate' as const;
    // A payment that had failed, expired or been cancelled on our side can still turn out paid (money arrived late).
    const moved = await tx.payment.updateMany({
      where: { id: payment.id, status: { in: ['PENDING', 'FAILED', 'EXPIRED', 'CANCELLED'] } },
      data: { status: 'SUCCEEDED', paidAt: r.paidAt, method: r.method ?? payment.method, brand: r.brand ?? null, last4: r.last4 ?? null, failureCode: null, failureMessage: null },
    });
    if (moved.count === 0) return 'duplicate' as const;
    const paid = await tx.order.updateMany({
      where: { id: payment.orderId, status: 'PENDING' },
      data: { status: 'PAID', paidAt: r.paidAt, paymentBrand: r.brand ?? null, paymentLast4: r.last4 ?? null },
    });
    if (paid.count === 0) {
      await tx.payment.update({ where: { id: payment.id }, data: { reviewReason: 'Paid after the order was cancelled or expired. Refund the customer.' } });
      return 'late' as const;
    }
    // What was bought leaves the signed-in customer's bag (anything added since stays).
    if (payment.order.userId) {
      const items = await tx.orderItem.findMany({ where: { orderId: payment.orderId }, select: { variantId: true } });
      const variantIds = items.map((i) => i.variantId).filter((v): v is string => !!v);
      await tx.cartItem.deleteMany({ where: { userId: payment.order.userId, variantId: { in: variantIds } } });
    }
    return 'paid' as const;
  });

  if (outcome === 'paid') {
    await audit(req, {
      action: 'payment.succeeded',
      summary: `${payment.order.number}: ${money(payment.amountCents, payment.currency)} confirmed by ${payment.provider}${payment.testMode ? ' (test payment)' : ''}`,
      entityType: 'Order',
      entityId: payment.order.id,
      metadata: { paymentId: payment.id, provider: payment.provider, eventId: r.eventId },
    });
  } else if (outcome === 'late') {
    logger.warn({ paymentId: payment.id, order: payment.order.number }, 'Payment succeeded after the order was cancelled');
    await audit(req, {
      action: 'payment.review_needed',
      summary: `${payment.order.number}: paid after the order was cancelled or expired. Refund the customer.`,
      entityType: 'Order',
      entityId: payment.order.id,
      metadata: { paymentId: payment.id, provider: payment.provider, eventId: r.eventId },
    });
  }
}

const END_ACTION = { FAILED: 'payment.failed', EXPIRED: 'payment.expired', CANCELLED: 'payment.cancelled' } as const;

/**
 * A pending payment ends without money: failed, expired or cancelled. Its order is cancelled and the reserved stock
 * released, once. Returns false when nothing changed (already ended, or this event was seen before).
 */
export async function endPayment(
  paymentId: string,
  status: Extract<PaymentStatus, 'FAILED' | 'EXPIRED' | 'CANCELLED'>,
  info: { eventId: string; code: string; message: string },
  req: Actor,
) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { order: { select: { id: true, number: true } } } });
  if (!payment) throw notFound('Payment');
  const changed = await prisma.$transaction(async (tx) => {
    if (!(await recordEvent(tx, payment, info.eventId, status.toLowerCase(), { code: info.code }))) return false;
    const moved = await tx.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status, failureCode: info.code, failureMessage: info.message.slice(0, 300) } });
    if (moved.count === 0) return false;
    const cancelled = await tx.order.updateMany({ where: { id: payment.orderId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (cancelled.count) await releaseStock(tx, payment.orderId);
    return true;
  });
  if (changed) {
    await audit(req, {
      action: END_ACTION[status],
      summary: `${payment.order.number}: payment ${status.toLowerCase()} (${info.code}); order cancelled and items restocked`,
      entityType: 'Order',
      entityId: payment.order.id,
      metadata: { paymentId: payment.id, provider: payment.provider, code: info.code },
    });
  }
  return changed;
}

/* ---------- Checking with the provider ---------- */

/** A payment the provider couldn't be asked about after its expiry is closed (and flagged) after this long. */
export const GIVE_UP_UNVERIFIED_MS = 24 * 60 * 60_000;

/**
 * Ask the payment's provider where it stands and apply the answer. A payment past its expiry is closed only after the
 * provider says "not paid": if the provider couldn't be asked (outage, request quota), the order is kept and asked again
 * later, so a paid order is never cancelled for lack of an answer. Safe to call any number of times, from anywhere.
 */
export async function refreshPayment(paymentId: string, req: Actor, reason: CheckReason = 'poll') {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== 'PENDING') return;
  const expired = payment.expiresAt.getTime() <= Date.now();
  let result: VerifiedPayment = { state: 'pending', unverified: true };
  try {
    result = await providerFor(payment.provider).status(payment, expired ? 'final' : reason);
  } catch (err) {
    // A provider outage is "still pending", never "paid".
    logger.warn({ err, paymentId }, 'Payment status check failed');
  }
  if (result.state !== 'pending') return applyVerified(payment.id, result, req);
  if (!expired) return;
  if (!result.unverified) {
    await endPayment(payment.id, 'EXPIRED', { eventId: `expired:${payment.id}`, code: 'EXPIRED', message: 'The payment time ran out.' }, req);
  } else if (Date.now() - payment.expiresAt.getTime() > GIVE_UP_UNVERIFIED_MS) {
    await prisma.payment.updateMany({
      where: { id: payment.id, reviewReason: null },
      data: { reviewReason: `Could not confirm with ${payment.provider} within a day of the payment's expiry. Check your account: if the customer paid, refund them or fulfil the order by hand.` },
    });
    await endPayment(payment.id, 'EXPIRED', { eventId: `expired:${payment.id}`, code: 'EXPIRED_UNVERIFIED', message: 'The payment time ran out.' }, req);
  }
}

/** Expire payments past their time (after one last provider check). Run on a timer by the API; returns how many were due. */
export async function expireStalePayments(limit = 100) {
  const due = await prisma.payment.findMany({ where: { status: 'PENDING', expiresAt: { lte: new Date() } }, select: { id: true }, orderBy: { expiresAt: 'asc' }, take: limit });
  for (const p of due) {
    try {
      await refreshPayment(p.id, null, 'final');
    } catch (err) {
      logger.error({ err, paymentId: p.id }, 'Expiring a payment failed');
    }
  }
  return due.length;
}

/** How long after a cancelled payment's expiry it is asked about once more (so the provider's records have caught up). */
export const LATE_CHECK_GRACE_MS = 2 * 60_000;

const lateCheckProviders = () => Object.values(PROVIDERS).filter((p) => p.payableAfterCancel).map((p) => p.name);

/**
 * A payment cancelled before its time ran out can still be paid: the customer may have saved the KHQR, and the check
 * made when it was cancelled may have been skipped (asked a few seconds earlier) or failed (outage, request quota).
 * After it expires it is asked about once more. Money found → the order stays cancelled and is flagged for a refund
 * (applySuccess). No usable answer → asked again on a later run, and flagged for staff after a day.
 */
export async function lateCheckCancelledPayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { order: { select: { id: true, number: true } } } });
  if (!payment || payment.status !== 'CANCELLED' || payment.lateCheckedAt) return;
  let result: VerifiedPayment = { state: 'pending', unverified: true };
  try {
    result = await providerFor(payment.provider).status(payment, 'final');
  } catch (err) {
    logger.warn({ err, paymentId }, 'Late payment check failed');
  }
  if (result.state === 'succeeded') {
    await applyVerified(payment.id, result, null);
  } else if (result.state === 'pending' && result.unverified) {
    if (Date.now() - payment.expiresAt.getTime() <= GIVE_UP_UNVERIFIED_MS) return; // ask again on a later run
    const reason = `Cancelled before it expired, and ${payment.provider} could not be asked afterwards whether the customer paid anyway. Check your account: if they paid, refund them.`;
    const flagged = await prisma.payment.updateMany({ where: { id: payment.id, reviewReason: null }, data: { reviewReason: reason } });
    if (flagged.count) {
      await audit(null, { action: 'payment.review_needed', summary: `${payment.order.number}: ${reason}`, entityType: 'Order', entityId: payment.order.id, metadata: { paymentId: payment.id, provider: payment.provider } });
    }
  }
  await prisma.payment.updateMany({ where: { id: payment.id, lateCheckedAt: null }, data: { lateCheckedAt: new Date() } });
}

/** Run the late check on cancelled payments that are due. Run on a timer by the API; returns how many were due. */
export async function lateCheckCancelledPayments(limit = 20) {
  const due = await prisma.payment.findMany({
    where: { status: 'CANCELLED', lateCheckedAt: null, provider: { in: lateCheckProviders() }, expiresAt: { lte: new Date(Date.now() - LATE_CHECK_GRACE_MS) } },
    select: { id: true },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });
  for (const p of due) {
    try {
      await lateCheckCancelledPayment(p.id);
    } catch (err) {
      logger.error({ err, paymentId: p.id }, 'Late payment check failed');
    }
  }
  return due.length;
}

/* ---------- Cancelling and refunding ---------- */

/**
 * Cancel an order that hasn't been paid: its pending payment is cancelled and the stock released, once.
 * Checks with the provider first, in case the customer paid a moment ago. False when the order is no longer unpaid.
 * That check may be skipped or fail, and a KHQR can be paid until it expires, so the payment is asked about once more
 * after it expires (lateCheckCancelledPayments): money that arrives anyway is flagged for a refund, never lost.
 */
export async function cancelUnpaidOrder(orderId: string, req: Actor, reason: string) {
  const pending = await prisma.payment.findMany({ where: { orderId, status: 'PENDING' }, select: { id: true } });
  for (const p of pending) await refreshPayment(p.id, req, 'cancel');
  return prisma.$transaction(async (tx) => {
    const cancelled = await tx.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (cancelled.count === 0) return false;
    await tx.payment.updateMany({ where: { orderId, status: 'PENDING' }, data: { status: 'CANCELLED', failureCode: 'CANCELLED', failureMessage: reason.slice(0, 300) } });
    await releaseStock(tx, orderId);
    return true;
  });
}

const REFUNDABLE = ['PAID', 'SHIPPED', 'DELIVERED'] as const;

/**
 * Refund a paid order in full. Through the provider when it supports refunds; otherwise (or with `manual`) staff
 * confirm they already refunded outside KRAMA and this records it.
 *   PAID (not shipped)  → CANCELLED, stock released
 *   SHIPPED / DELIVERED → REFUNDED, stock unchanged (the goods are with the customer; restock returns in Inventory)
 *   CANCELLED with money that arrived late → stays CANCELLED, payment REFUNDED
 * A second refund of the same order is refused, including two at the same moment.
 */
export async function refundOrder(orderId: string, req: Actor, opts: { reason: string; manual?: boolean }) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { payments: { orderBy: { createdAt: 'desc' } } } });
  if (!order) throw notFound('Order');
  const payment = order.payments.find((p) => p.status === 'SUCCEEDED');
  const latePayment = order.status === 'CANCELLED' && !!payment;
  if (!latePayment && !(REFUNDABLE as readonly string[]).includes(order.status)) {
    const already = order.status === 'REFUNDED' || order.payments.some((p) => p.status === 'REFUNDED');
    throw conflict(already ? 'This order has already been refunded' : 'Only paid orders can be refunded');
  }

  let reference: string | null = null;
  if (payment) {
    const provider = providerFor(payment.provider);
    if (!opts.manual && !provider.supportsRefunds) {
      throw new HttpError(409, 'This payment method has no automatic refunds. Refund the customer outside KRAMA first, then record the refund here.', 'REFUND_MANUAL_REQUIRED');
    }
    // Claim the refund before calling the provider, so a double click can't send the money back twice.
    const claimed = await prisma.payment.updateMany({ where: { id: payment.id, status: 'SUCCEEDED', refundReason: null }, data: { refundReason: opts.reason } });
    if (claimed.count === 0) throw conflict('A refund for this order is already in progress or done');
    if (!opts.manual) {
      try {
        reference = (await provider.refund(payment, opts.reason)).reference;
      } catch (err) {
        await prisma.payment.update({ where: { id: payment.id }, data: { refundReason: null } });
        logger.error({ err, paymentId: payment.id }, 'Provider refund failed');
        throw err instanceof HttpError ? err : new HttpError(502, 'The payment provider could not refund this payment. Nothing was changed; try again.', 'REFUND_FAILED');
      }
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const now = new Date();
    if (payment) {
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED', refundedAt: now, refundReference: reference ?? (opts.manual ? 'recorded manually' : null), reviewReason: null } });
    }
    // Read the status again: staff may have marked it shipped meanwhile. Money already went back, so never throw here.
    const from = (await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } })).status;
    if (latePayment || !(REFUNDABLE as readonly string[]).includes(from)) {
      if (!payment) throw conflict('This order has already been refunded');
      return { from, to: from, restocked: false };
    }
    const to = from === 'PAID' ? ('CANCELLED' as const) : ('REFUNDED' as const);
    const moved = await tx.order.updateMany({ where: { id: order.id, status: from }, data: { status: to } });
    const restocked = moved.count && to === 'CANCELLED' ? await releaseStock(tx, order.id) : false;
    return { from, to: moved.count ? to : from, restocked };
  });

  await audit(req, {
    action: 'order.refunded',
    summary: `${order.number}: refunded ${money(order.totalCents, order.currency)}${payment ? ` via ${payment.provider}${opts.manual || !reference ? ' (recorded manually)' : ''}` : ' (order from before payments were recorded)'}; ${result.from} → ${result.to}${result.restocked ? ', items restocked' : ''}. Reason: ${opts.reason}`,
    entityType: 'Order',
    entityId: order.id,
    metadata: { from: result.from, to: result.to, paymentId: payment?.id ?? null, manual: !!opts.manual, reference, reason: opts.reason },
  });
  return result;
}
