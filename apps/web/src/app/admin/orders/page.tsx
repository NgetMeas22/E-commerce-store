'use client';

import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { Order, OrderStatus } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { StatusPill, statusLabel } from '@/components/account/StatusPill';
import { ProductArt } from '@/components/product/ProductArt';
import { Skeleton } from '@/components/ui/Misc';

const STATUSES: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

export default function AdminOrders() {
  const [filter, setFilter] = useState<OrderStatus | ''>('');
  const [orders, setOrders] = useState<Order[] | null>(null);

  useEffect(() => {
    setOrders(null);
    api<{ orders: Order[] }>('/admin/orders', { params: { status: filter || undefined } })
      .then((r) => setOrders(r.orders))
      .catch(() => setOrders([]));
  }, [filter]);

  const setStatus = async (o: Order, status: OrderStatus) => {
    if (status === o.status) return;
    try {
      const r = await api<{ order: Order }>(`/admin/orders/${o.id}`, { method: 'PATCH', body: { status } });
      setOrders((list) => list?.map((x) => (x.id === o.id ? r.order : x)) ?? null);
      toast.success(`${o.number} marked ${statusLabel(status).toLowerCase()}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <h1 className="text-[clamp(32px,4vw,52px)] font-semibold leading-none tracking-[-0.045em]">Orders</h1>
      <div className="no-scrollbar mt-6 flex gap-1.5 overflow-x-auto">
        {(['', ...STATUSES] as const).map((s) => (
          <button key={s || 'all'} onClick={() => setFilter(s)} className={cn('relative h-9 shrink-0 rounded-full px-4 text-[13px] font-medium', filter === s ? 'text-paper' : 'bg-white/60 hover:bg-white')}>
            {filter === s && <motion.span layoutId="order-filter" className="absolute inset-0 rounded-full bg-ink" />}
            <span className="relative">{s ? statusLabel(s) : 'All'}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto rounded-[var(--radius-panel)] bg-white/60">
        {!orders ? (
          <Skeleton className="h-80" />
        ) : orders.length === 0 ? (
          <p className="p-10 text-center text-stone">No orders with this status.</p>
        ) : (
          <table className="w-full min-w-[760px] text-left text-[14px]">
            <thead className="text-[12px] text-stone">
              <tr>
                <th className="px-5 py-3 font-medium">Order</th>
                <th className="py-3 font-medium">Customer</th>
                <th className="py-3 font-medium">Items</th>
                <th className="py-3 font-medium">Total</th>
                <th className="py-3 font-medium">Status</th>
                <th className="py-3 pr-5 font-medium">Update</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-ink/5">
                  <td className="px-5 py-3">
                    <span className="block font-medium">{o.number}</span>
                    <span className="text-[12px] text-stone">{new Date(o.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</span>
                  </td>
                  <td className="py-3">
                    <span className="block">{o.shipping.fullName}</span>
                    <span className="text-[12px] text-stone">{o.email}</span>
                  </td>
                  <td className="py-3">
                    <div className="flex -space-x-3">
                      {o.items.slice(0, 3).map((i) => (
                        <span key={i.id} className="h-10 w-9 rounded-lg bg-paper-deep p-0.5 ring-2 ring-white" title={`${i.name} · ${i.color} · ${i.size}`}>
                          <ProductArt kind={i.art} color={i.colorHex} shadow={false} />
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 tabular-nums">{formatPrice(o.totalCents)}</td>
                  <td className="py-3">
                    <StatusPill status={o.status} />
                  </td>
                  <td className="py-3 pr-5">
                    <select aria-label={`Update status of ${o.number}`} value={o.status} onChange={(e) => setStatus(o, e.target.value as OrderStatus)} className="h-9 rounded-full border border-ink/10 bg-white px-3 text-[13px] outline-none">
                      {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
