'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Package } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { Order } from '@/lib/types';
import { formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Misc';
import { TotalsTable } from '@/components/cart/BagLine';
import { rich } from '@/components/account/rich';
import { countryName } from './countries';

export function OrderSuccess({ number, token }: { number: string; token?: string }) {
  const { user } = useAuth();
  const t = useT();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ order: Order }>(`/orders/${number}`, { params: { token } })
      .then((r) => setOrder(r.order))
      .catch((e) => setError(errorMessage(e)));
  }, [number, token]);

  if (error) return <EmptyState title={t('cart.orderLookupFailed')} body={error} action={<ButtonLink href="/shop">{t('cart.backToShop')}</ButtonLink>} />;
  if (!order)
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4">
        <Skeleton className="mx-auto h-24 w-24 rounded-full" />
        <Skeleton className="h-64" />
      </div>
    );

  const address = `${order.shipping.line1}, ${order.shipping.city} ${order.shipping.postalCode}, ${countryName(t, order.shipping.country)}`;

  return (
    <div className="mx-auto max-w-2xl px-4 text-center">
      {/* Drawn check mark */}
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }} className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-sage text-white shadow-[0_20px_50px_-15px_rgba(93,107,80,.8)] sm:h-24 sm:w-24">
        <svg viewBox="0 0 52 52" className="h-10 w-10 sm:h-12 sm:w-12" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <motion.path d="M14 27l8 8 16-18" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.25, duration: 0.5, ease: 'easeOut' }} />
        </svg>
      </motion.div>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
        <p className="eyebrow mt-8 text-stone">{t('cart.orderNumber', { number: order.number })}</p>
        <h1 className="mt-2 text-[clamp(32px,5vw,60px)] font-semibold leading-none tracking-[-0.045em]">
          {t('cart.thankYou', { name: order.shipping.fullName.split(' ')[0] ?? '' })}
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] text-stone">
          {rich(t('cart.confirmedBody'), { email: <strong className="break-all text-ink">{order.email}</strong> })}
        </p>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }} className="mt-10 rounded-[var(--radius-panel)] bg-white/70 p-5 text-left sm:p-6">
        <ul className="space-y-3">
          {order.items.map((i, idx) => (
            <motion.li key={i.id} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.65 + idx * 0.06 }} className="flex items-center gap-3">
              <ProductThumb src={i.imageUrl} art={i.art} hex={i.colorHex} alt="" sizes="56px" className="h-16 w-14 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{i.name}</span>
                <span className="text-[12px] text-stone">
                  {i.color} · {i.size} · {t('cart.qty', { count: i.quantity })}
                </span>
              </span>
              <span className="text-[14px] tabular-nums">{formatPrice(i.unitPriceCents * i.quantity)}</span>
            </motion.li>
          ))}
        </ul>
        <TotalsTable totals={order} className="mt-5 border-t border-ink/5 pt-4" />
        <div className="mt-5 flex items-start gap-3 rounded-2xl bg-paper p-4 text-[13px]">
          <Package className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('cart.shippingSummary', { address, card: `${order.payment.brand ?? t('cart.card')} ···· ${order.payment.last4}` })}</span>
        </div>
      </motion.div>

      <div className="mt-8 flex flex-col justify-center gap-2 sm:flex-row sm:flex-wrap">
        {user ? <ButtonLink href={`/account/orders/${order.number}`}>{t('cart.trackOrder')}</ButtonLink> : <ButtonLink href="/register">{t('cart.createToTrack')}</ButtonLink>}
        <ButtonLink href="/shop" variant="outline">
          {t('cart.keepShopping')}
        </ButtonLink>
      </div>
      {!user && (
        <p className="mt-4 text-[12px] text-stone">
          {t('cart.bookmark')}{' '}
          <Link href="/shop" className="underline">
            {t('cart.continueBrowsing')}
          </Link>
        </p>
      )}
    </div>
  );
}
