'use client';

import { translator, type Translate, type TranslationKey } from '@/lib/i18n';
import type { OrderStatus, PaymentStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useLocale, useT } from '@/components/providers/LocaleProvider';

const STYLES: Record<OrderStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  PAID: 'bg-sky-100 text-sky-800',
  // Same hues as the dashboard's status chart (orange = shipped, green = delivered).
  SHIPPED: 'bg-orange-100 text-orange-800',
  DELIVERED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-ink/10 text-ink/60',
  REFUNDED: 'bg-violet-100 text-violet-800',
};

/** Translation key for each order status label. */
export const STATUS_KEYS: Record<OrderStatus, TranslationKey> = {
  PENDING: 'account.statusPending',
  PAID: 'account.statusPaid',
  SHIPPED: 'account.statusShipped',
  DELIVERED: 'account.statusDelivered',
  CANCELLED: 'account.statusCancelled',
  REFUNDED: 'account.statusRefunded',
};

const english = translator('en');

export function StatusPill({ status }: { status: OrderStatus }) {
  const { t, locale } = useLocale();
  // Khmer script needs a slightly larger size than Latin to stay legible in a small pill.
  return (
    <span className={cn('inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 font-semibold', locale === 'km' ? 'text-[12px]' : 'text-[11px]', STYLES[status])}>
      {t(STATUS_KEYS[status])}
    </span>
  );
}

/**
 * Status label. Pass `t` (from `useT()` / `getT()`) for the visitor's language; without it the English
 * label is returned, as before.
 */
export const statusLabel = (s: OrderStatus, t: Translate = english) => t(STATUS_KEYS[s]);

/** `const label = useStatusLabel(); label('PAID')` in client components. */
export function useStatusLabel() {
  const t = useT();
  return (s: OrderStatus) => statusLabel(s, t);
}

/** Translation key for each payment status (customer and back office). */
export const PAYMENT_KEYS: Record<PaymentStatus, TranslationKey> = {
  PENDING: 'account.payPending',
  SUCCEEDED: 'account.paySucceeded',
  FAILED: 'account.payFailed',
  EXPIRED: 'account.payExpired',
  CANCELLED: 'account.payCancelled',
  REFUNDED: 'account.payRefunded',
};
