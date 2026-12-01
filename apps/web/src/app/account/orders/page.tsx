'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Package } from 'lucide-react';
import { api } from '@/lib/api';
import type { Order } from '@/lib/types';
import { formatPrice, pluralize } from '@/lib/utils';
import { ProductArt } from '@/components/product/ProductArt';
import { StatusPill } from '@/components/account/StatusPill';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Misc';

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  useEffect(() => {
    api<{ orders: Order[] }>('/orders')
      .then((r) => setOrders(r.orders))
      .catch(() => setOrders([]));
  }, []);

  if (!orders) return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>;
  if (!orders.length) return <EmptyState icon={<Package className="h-8 w-8" />} title="No orders yet" body="When you place an order it will show up here." action={<ButtonLink href="/shop">Start shopping</ButtonLink>} />;

  return (
    <ul className="space-y-3">
      {orders.map((o, i) => (
        <motion.li key={o.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
          <Link href={`/account/orders/${o.number}`} className="group flex items-center gap-4 rounded-[var(--radius-card)] bg-white/60 p-4 transition hover:bg-white sm:p-5">
            <div className="flex -space-x-4">
              {o.items.slice(0, 3).map((it) => (
                <span key={it.id} className="h-16 w-14 rounded-xl bg-paper-deep p-1 ring-2 ring-white">
                  <ProductArt kind={it.art} color={it.colorHex} shadow={false} />
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{o.number}</span>
                <StatusPill status={o.status} />
              </div>
              <p className="mt-1 text-[13px] text-stone">
                {new Date(o.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })} · {pluralize(o.items.reduce((s, x) => s + x.quantity, 0), 'item')}
              </p>
            </div>
            <span className="font-medium tabular-nums">{formatPrice(o.totalCents)}</span>
            <ChevronRight className="h-4 w-4 text-stone transition group-hover:translate-x-1" />
          </Link>
        </motion.li>
      ))}
    </ul>
  );
}
