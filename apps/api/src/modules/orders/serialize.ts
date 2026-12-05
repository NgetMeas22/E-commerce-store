import crypto from 'node:crypto';
import type { Payment, Prisma } from '../../lib/prisma.js';

/** Items plus payments newest first: what order responses are built from. */
export const orderInclude = { items: true, payments: { orderBy: { createdAt: 'desc' } } } satisfies Prisma.OrderInclude;
export type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }> & { payments?: Payment[] };

/** Statuses that count as money received (revenue, customer spend). */
export const PAID_STATUSES = ['PAID', 'SHIPPED', 'DELIVERED'] as const;

/**
 * A payment as customers see it. Instructions (e.g. the QR to scan) only while it can still be paid.
 * `admin` adds the provider reference and the notes staff act on.
 */
export function serializePayment(p: Payment, { admin = false } = {}) {
  return {
    id: p.id,
    provider: p.provider,
    testMode: p.testMode,
    status: p.status,
    amountCents: p.amountCents,
    currency: p.currency,
    method: p.method,
    brand: p.brand,
    last4: p.last4,
    expiresAt: p.expiresAt,
    paidAt: p.paidAt,
    refundedAt: p.refundedAt,
    failureMessage: p.failureMessage,
    instructions: p.status === 'PENDING' ? p.instructions : null,
    ...(admin
      ? {
          providerRef: p.providerRef,
          failureCode: p.failureCode,
          reviewReason: p.reviewReason,
          refundReason: p.refundReason,
          refundReference: p.refundReference,
          createdAt: p.createdAt,
        }
      : {}),
  };
}

export function serializeOrder(o: OrderWithItems, { admin = false } = {}) {
  const latest = o.payments?.[0];
  return {
    id: o.id,
    number: o.number,
    email: o.email,
    status: o.status,
    currency: o.currency,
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
    /** Summary of the latest payment attempt (orders from before payments were recorded have no status). */
    payment: {
      brand: o.paymentBrand ?? latest?.brand ?? null,
      last4: o.paymentLast4 ?? latest?.last4 ?? null,
      status: latest?.status ?? null,
      provider: latest?.provider ?? null,
      testMode: latest?.testMode ?? false,
    },
    paidAt: o.paidAt,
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
    ...(admin && o.payments ? { payments: o.payments.map((p) => serializePayment(p, { admin: true })) } : {}),
    accessToken: o.accessToken,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

/** The signed-in owner, or anyone holding the order's private access token (guest confirmation link). */
export function canAccessOrder(order: { userId: string | null; accessToken: string }, sessionUser: string | undefined, token: unknown) {
  if (sessionUser && order.userId === sessionUser) return true;
  return (
    typeof token === 'string' &&
    token.length === order.accessToken.length &&
    crypto.timingSafeEqual(Buffer.from(token), Buffer.from(order.accessToken))
  );
}
