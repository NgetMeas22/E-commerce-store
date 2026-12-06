export const ORDER_STATUSES = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED'] as const;
export type OrderStatusName = (typeof ORDER_STATUSES)[number];
type Status = OrderStatusName;
const FULFILMENT: readonly Status[] = ['PAID', 'SHIPPED', 'DELIVERED'];

/**
 * Status changes staff can make by hand. Money never moves here:
 *   - PAID only follows a payment the provider confirmed (never set by hand);
 *   - an unpaid (PENDING) order can be cancelled: its payment is cancelled and the stock released, once;
 *   - paid orders move freely between PAID, SHIPPED and DELIVERED (fulfilment, including corrections);
 *   - a paid order is cancelled or refunded through POST /orders/:id/refund, which sends the money back first.
 */
export function transitionError(from: Status, to: Status): string | null {
  if (from === to) return null;
  if (to === 'PAID' && from === 'PENDING') return 'An order becomes paid only when the payment provider confirms the payment. It cannot be marked paid by hand.';
  if (to === 'CANCELLED' && from === 'PENDING') return null;
  if (FULFILMENT.includes(from) && FULFILMENT.includes(to)) return null;
  if (to === 'CANCELLED' || to === 'REFUNDED') return FULFILMENT.includes(from) ? 'This order is paid. Use Refund to cancel it and send the money back.' : 'This order is already closed.';
  if (from === 'PENDING') return 'This order is waiting for payment. It can only be cancelled until the payment is confirmed.';
  return 'This order is closed and its status can no longer change.';
}

/** The statuses staff may move an order to from `from` (the current one excluded). */
export const allowedTransitions = (from: Status) => ORDER_STATUSES.filter((to) => to !== from && transitionError(from, to) === null);
