'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, DollarSign, Package, Shirt, Sparkles, Users } from 'lucide-react';
import { api } from '@/lib/api';
import type { Order, ProductImage } from '@/lib/types';
import { formatPrice } from '@/lib/utils';
import { AnimatedNumber, Skeleton } from '@/components/ui/Misc';
import { StatusPill } from '@/components/account/StatusPill';
import { ProductThumb } from '@/components/product/ProductMedia';
import { ButtonLink } from '@/components/ui/Button';

type Stats = {
  revenue30dCents: number;
  orders30d: number;
  customers: number;
  activeProducts: number;
  lowStock: { id: string; productId: string; product: string; slug: string; art: string; image: ProductImage | null; color: string; colorHex: string; size: string; stock: number }[];
  recentOrders: Order[];
};

export default function AdminDashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    api<Stats>('/admin/stats').then(setStats).catch(() => undefined);
  }, []);

  if (!stats) return <div className="grid gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>;

  const cards = [
    { label: 'Revenue · 30 days', value: stats.revenue30dCents, format: (n: number) => formatPrice(n, { compact: true }), icon: DollarSign },
    { label: 'Orders · 30 days', value: stats.orders30d, icon: Package },
    { label: 'Customers', value: stats.customers, icon: Users },
    { label: 'Active products', value: stats.activeProducts, icon: Shirt },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-[clamp(32px,4vw,52px)] font-semibold leading-none tracking-[-0.045em]">Dashboard</h1>
        <ButtonLink href="/admin/products/new?ai=1">
          <Sparkles className="h-4 w-4" /> Add a product with AI
        </ButtonLink>
      </div>
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c, i) => (
          <motion.div key={c.label} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }} className="rounded-[var(--radius-card)] bg-white/70 p-5">
            <c.icon className="h-5 w-5 text-stone" />
            <p className="mt-5 text-[clamp(24px,2.6vw,34px)] font-semibold tracking-tight">
              <AnimatedNumber value={c.value} format={c.format} />
            </p>
            <p className="text-[13px] text-stone">{c.label}</p>
          </motion.div>
        ))}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="rounded-[var(--radius-panel)] bg-white/60 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Recent orders</h2>
            <Link href="/admin/orders" className="text-[13px] font-medium underline-offset-2 hover:underline">
              All orders →
            </Link>
          </div>
          <table className="mt-4 w-full text-left text-[14px]">
            <tbody>
              {stats.recentOrders.map((o) => (
                <tr key={o.id} className="border-t border-ink/5">
                  <td className="py-3 font-medium">{o.number}</td>
                  <td className="hidden py-3 text-stone sm:table-cell">{o.email}</td>
                  <td className="py-3">
                    <StatusPill status={o.status} />
                  </td>
                  <td className="py-3 text-right tabular-nums">{formatPrice(o.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="rounded-[var(--radius-panel)] bg-white/60 p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <AlertTriangle className="h-4 w-4 text-danger" /> Low stock
            </h2>
            <Link href="/admin/inventory?stock=low" className="text-[13px] font-medium underline-offset-2 hover:underline">
              Manage inventory →
            </Link>
          </div>
          <ul className="mt-4 divide-y divide-ink/5 text-[14px]">
            {stats.lowStock.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2.5">
                <Link href={`/admin/products/${v.productId}`} className="flex min-w-0 items-center gap-3">
                  <ProductThumb src={v.image} art={v.art} hex={v.colorHex} alt="" sizes="40px" className="h-11 w-9 rounded-lg" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium hover:underline">{v.product}</span>
                    <span className="text-[12px] text-stone">
                      {v.color} · {v.size}
                    </span>
                  </span>
                </Link>
                <span className={v.stock === 0 ? 'font-semibold text-danger' : 'font-medium'}>{v.stock === 0 ? 'Sold out' : `${v.stock} left`}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
