import { config } from '../../config.js';

/**
 * Store policies Krama may quote. EDIT THIS FILE with your real policies.
 *
 * A field left as null means "not published yet": Krama then says it doesn't know and offers a person instead of
 * guessing. Never put something here that the shop doesn't actually do.
 */
export const STORE_POLICIES: {
  /** How returns and exchanges work (days, condition, who pays shipping). */
  returns: string | null;
  /** Usual delivery times per area, e.g. "Phnom Penh: 1–2 days. Provinces: 2–4 days." */
  deliveryTimes: string | null;
  /** Shop opening hours / when support answers. */
  supportHours: string | null;
  /** Physical shop address, if there is one. */
  shopAddress: string | null;
} = {
  returns: null,
  deliveryTimes: null,
  supportHours: null,
  shopAddress: null,
};

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Facts taken from how the store is configured and how the code behaves, so they are always true. */
export function storeFacts() {
  const p = config.payments;
  const payment =
    p.provider === 'demo'
      ? 'This store is in TEST MODE: checkout uses simulated test payments; no real money is taken and no card details are asked for.'
      : !p.provider || p.unavailableReason
        ? 'Online payment is not available yet, so orders cannot be paid on the website right now.'
        : p.provider === 'bakong'
          ? 'Customers pay with KHQR (Bakong): after placing the order they scan the QR code with their banking app.'
          : 'Customers pay online with the payment provider after placing the order.';
  const support = config.assistant.support;
  return [
    config.shipping.flatCents === 0 || config.shipping.freeOverCents === 0
      ? 'Shipping is free on all orders.'
      : `Shipping: a flat ${usd(config.shipping.flatCents)} per order; free on orders of ${usd(config.shipping.freeOverCents)} or more (before tax).`,
    `Tax: ${Math.round(config.taxRate * 100)}% is added at checkout.`,
    `Currency: prices are in ${p.currency}.`,
    `Payment: ${payment}`,
    `After placing an order the customer has ${p.expiryMinutes} minutes to pay; unpaid orders are cancelled automatically and nothing is charged.`,
    'Card numbers are never asked for or stored by KRAMA.',
    'Cancelling: customers can cancel an order themselves until it ships (Account → Orders, or the link on their order confirmation). A paid order that is cancelled is refunded.',
    'Guests can check out without an account; signing in lets customers see all their orders in Account → Orders.',
    'Prices, stock and sizes change: always check them with the tools, never from memory.',
    `Returns and exchanges: ${STORE_POLICIES.returns ?? 'NOT PUBLISHED YET — say you do not know and offer a person.'}`,
    `Delivery times: ${STORE_POLICIES.deliveryTimes ?? 'NOT PUBLISHED YET — do not estimate delivery dates; offer a person.'}`,
    `Support hours: ${STORE_POLICIES.supportHours ?? 'not published.'}`,
    `Shop address: ${STORE_POLICIES.shopAddress ?? 'online shop; no address published.'}`,
    `Talking to a person: ${support.url || support.email ? 'available through the "Talk to a person" button in this chat.' : 'NOT SET UP YET — say that support contact details are not available yet.'}`,
  ];
}
