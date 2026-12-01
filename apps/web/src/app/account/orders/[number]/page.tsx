'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { Order } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { ProductThumb } from '@/components/product/ProductMedia';
import { StatusPill } from '@/components/account/StatusPill';
import { TotalsTable } from '@/components/cart/BagLine';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Overlay';
import { EmptyState, Skeleton } from '@/components/ui/Misc';

const TIMELINE = ['Placed', 'Confirmed', 'Shipped', 'Delivered'];
const stageOf = (s: Order['status']) => ({ PENDING: 0, PAID: 1, SHIPPED: 2, DELIVERED: 3, CANCELLED: -1 })[s];

export default function OrderDetailPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    api<{ order: Order }>(`/orders/${number}`)
      .then((r) => setOrder(r.order))
      .catch((e) => setError(errorMessage(e)));
  }, [number]);

  const cancel = async () => {
    setCancelling(true);
    try {
      const r = await api<{ order: Order }>(`/orders/${number}/cancel`, { method: 'POST' });
      setOrder(r.order);
      toast.success('Order cancelled. Your refund is on its way.');
      setConfirm(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setCancelling(false);
    }
  };

  if (error) return <EmptyState title="Order not found" body={error} />;
  if (!order) return <Skeleton className="h-96" />;
  const stage = stageOf(order.status);
  const cancellable = order.status === 'PAID' || order.status === 'PENDING';

  return (
    <div>
      <Link href="/account/orders" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> All orders
      </Link>
      <div className="rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{order.number}</h2>
            <p className="text-[13px] text-stone">Placed {new Date(order.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</p>
          </div>
          <StatusPill status={order.status} />
        </div>

        {stage >= 0 ? (
          <ol className="relative mt-8 grid grid-cols-4">
            <div className="absolute left-[12.5%] right-[12.5%] top-3.5 h-[2px] bg-ink/10" />
            <motion.div className="absolute left-[12.5%] top-3.5 h-[2px] bg-sage" initial={{ width: 0 }} animate={{ width: `${(stage / 3) * 75}%` }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.2 }} />
            {TIMELINE.map((t, i) => (
              <li key={t} className="relative flex flex-col items-center gap-2 text-center">
                <motion.span
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.2 + i * 0.15 }}
                  className={cn('flex h-7 w-7 items-center justify-center rounded-full text-white', i <= stage ? 'bg-sage' : 'bg-paper-deep')}
                >
                  {i <= stage && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </motion.span>
                <span className={cn('text-[12px] font-medium', i <= stage ? 'text-ink' : 'text-stone')}>{t}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-6 rounded-2xl bg-ink/5 px-4 py-3 text-[13px]">This order was cancelled and any payment has been refunded.</p>
        )}

        <ul className="mt-8 divide-y divide-ink/5">
          {order.items.map((i) => (
            <li key={i.id} className="flex items-center gap-4 py-3">
              <Link href={`/product/${i.slug}?color=${encodeURIComponent(i.color)}`} className="shrink-0 rounded-xl">
                <ProductThumb src={i.imageUrl} art={i.art} hex={i.colorHex} alt={`${i.name} in ${i.color}`} sizes="64px" className="h-20 w-16" />
              </Link>
              <span className="min-w-0 flex-1">
                <Link href={`/product/${i.slug}`} className="block truncate font-medium hover:underline">
                  {i.name}
                </Link>
                <span className="text-[13px] text-stone">
                  {i.color} · {i.size} · Qty {i.quantity}
                </span>
              </span>
              <span className="tabular-nums">{formatPrice(i.unitPriceCents * i.quantity)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div className="text-[14px] leading-relaxed">
            <p className="eyebrow mb-2 text-stone">Shipping to</p>
            {order.shipping.fullName}
            <br />
            {order.shipping.line1}
            {order.shipping.line2 ? `, ${order.shipping.line2}` : ''}
            <br />
            {order.shipping.city} {order.shipping.postalCode}, {order.shipping.country}
            <p className="eyebrow mb-2 mt-5 text-stone">Payment</p>
            {order.payment.brand} ···· {order.payment.last4}
          </div>
          <TotalsTable totals={order} />
        </div>

        {cancellable && (
          <div className="mt-8 border-t border-ink/5 pt-6">
            <Button variant="outline" onClick={() => setConfirm(true)}>
              Cancel order
            </Button>
          </div>
        )}
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} label="Cancel order" className="max-w-md p-7">
        <h3 className="text-xl font-semibold tracking-tight">Cancel {order.number}?</h3>
        <p className="mt-2 text-[14px] text-stone">We’ll stop the order before it ships and refund {formatPrice(order.totalCents)} to your {order.payment.brand}. This can’t be undone.</p>
        <div className="mt-6 flex gap-2">
          <Button variant="outline" onClick={() => setConfirm(false)} className="flex-1">
            Keep order
          </Button>
          <Button variant="danger" onClick={cancel} loading={cancelling} className="flex-1">
            Yes, cancel it
          </Button>
        </div>
      </Modal>
    </div>
  );
}
