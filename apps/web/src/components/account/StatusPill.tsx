import type { OrderStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

const STYLES: Record<OrderStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  PAID: 'bg-sky-100 text-sky-800',
  // Same hues as the dashboard's status chart (orange = shipped, green = delivered).
  SHIPPED: 'bg-orange-100 text-orange-800',
  DELIVERED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-ink/10 text-ink/60',
};
const LABEL: Record<OrderStatus, string> = { PENDING: 'Pending', PAID: 'Confirmed', SHIPPED: 'Shipped', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' };

export function StatusPill({ status }: { status: OrderStatus }) {
  return <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold', STYLES[status])}>{LABEL[status]}</span>;
}
export const statusLabel = (s: OrderStatus) => LABEL[s];
