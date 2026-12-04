'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Package } from 'lucide-react';
import { api } from '@/lib/api';
import type { Order } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { useLocale } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { StatusPill } from '@/components/account/StatusPill';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Misc';

export default function OrdersPage() {
  const { t, locale } = useLocale();
  const [orders, setOrders] = useState<Order[] | null>(null);
  useEffect(() => {
    api<{ orders: Order[] }>('/orders')
      .then((r) => setOrders(r.orders))
      .catch(() => setOrders([]));
  }, []);

  if (!orders) return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>;
  if (!orders.length)
    return <EmptyState icon={<Package className="h-8 w-8" />} title={t('account.noOrders')} body={t('account.noOrdersBody')} action={<ButtonLink href="/shop">{t('cart.startShopping')}</ButtonLink>} />;

  return (
    <ul className="space-y-3">
      {orders.map((o, i) => {
        const count = o.items.reduce((s, x) => s + x.quantity, 0);
        return (
          <motion.li key={o.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
            <Link href={`/account/orders/${o.number}`} className="group flex items-center gap-3 rounded-[var(--radius-card)] bg-white/60 p-4 transition hover:bg-white sm:gap-4 sm:p-5">
              <div className="flex shrink-0">
                {o.items.slice(0, 3).map((it, idx) => (
                  <span key={it.id} className={cn(idx > 0 && '-ml-4 hidden sm:block')}>
                    <ProductThumb src={it.imageUrl} art={it.art} hex={it.colorHex} alt={it.name} sizes="56px" className="h-16 w-14 ring-2 ring-white" />
                  </span>
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{o.number}</span>
                  <StatusPill status={o.status} />
                </div>
                <p className="mt-1 text-[13px] text-stone">
                  {new Date(o.createdAt).toLocaleDateString(locale === 'km' ? 'km-KH' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })} ·{' '}
                  {t(count === 1 ? 'cart.itemsOne' : 'cart.items', { count })}
                </p>
              </div>
              <span className="shrink-0 font-medium tabular-nums">{formatPrice(o.totalCents)}</span>
              <ChevronRight className="hidden h-4 w-4 shrink-0 text-stone transition group-hover:translate-x-1 sm:block" />
            </Link>
          </motion.li>
        );
      })}
    </ul>
  );
}
