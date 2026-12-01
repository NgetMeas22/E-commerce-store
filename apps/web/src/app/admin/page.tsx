'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, DollarSign, Package, PackageCheck, Receipt, Sparkles, Store, Users } from 'lucide-react';
import type { Order, OrderStatus, ProductImage } from '@/lib/types';
import { can } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { AnimatedNumber, Skeleton } from '@/components/ui/Misc';
import { ButtonLink } from '@/components/ui/Button';
import { StatusPill, statusLabel } from '@/components/account/StatusPill';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Tabs, useAdminList } from '@/components/admin/AdminKit';
import { BarList, ColumnChart, Legend, SegmentedBar, Sparkline, STATUS_VIZ, TrendChart, VIZ } from '@/components/admin/charts';

type Range = '7d' | '30d' | '90d' | '12m';
type Analytics = {
  range: Range;
  unit: 'day' | 'week' | 'month';
  canSeeRevenue: boolean;
  kpis: {
    revenueCents: number | null;
    prevRevenueCents: number | null;
    aovCents: number | null;
    prevAovCents: number | null;
    orders: number;
    prevOrders: number;
    itemsSold: number;
    prevItemsSold: number;
    newCustomers: number;
    prevNewCustomers: number;
  };
  series: { date: string; revenueCents: number | null; orders: number; prevRevenueCents: number | null; prevOrders: number }[];
  statuses: Record<OrderStatus, number>;
  categories: { name: string; slug: string | null; revenueCents: number | null; units: number }[];
  topProducts: { productId: string | null; name: string; slug: string; art: string; colorHex: string; image: ProductImage | null; units: number; revenueCents: number | null }[];
  lowStock: { id: string; productId: string; product: string; art: string; image: ProductImage | null; color: string; colorHex: string; size: string; stock: number }[];
  lowStockCount: number;
  recentOrders: Order[];
};

const RANGES: { value: Range; label: string; compare: string }[] = [
  { value: '7d', label: '7 days', compare: 'previous 7 days' },
  { value: '30d', label: '30 days', compare: 'previous 30 days' },
  { value: '90d', label: '90 days', compare: 'previous 90 days' },
  { value: '12m', label: '12 months', compare: 'previous 12 months' },
];
const STATUS_ORDER: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

const money = (cents: number) => formatPrice(cents, { compact: true });
const moneyAxis = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(cents / 100);
const count = (n: number) => Math.round(n).toLocaleString('en-US');

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const [range, setRange] = useState<Range>('30d');
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const { data, loading } = useAdminList<Analytics>('/admin/analytics', { range, tz });
  const current = RANGES.find((r) => r.value === range)!;
  const canCreate = can(user, 'products:write');

  return (
    <div className="pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-stone">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="mt-2 text-[clamp(32px,4vw,52px)] font-semibold leading-none tracking-[-0.045em]">
            {greeting()}
            {user ? `, ${user.name.split(' ')[0]}` : ''}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/" variant="outline" target="_blank">
            <Store className="h-4 w-4" /> View store
          </ButtonLink>
          {canCreate && (
            <ButtonLink href="/admin/products/new?ai=1">
              <Sparkles className="h-4 w-4" /> Add a product with AI
            </ButtonLink>
          )}
        </div>
      </div>

      {/* One filter row, scoping everything below it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Tabs layoutId="dash-range" value={range} onChange={setRange} items={RANGES.map((r) => ({ value: r.value, label: r.label }))} />
        <p className="mt-6 text-[12px] text-stone">Compared with the {current.compare}</p>
      </div>

      {!data ? (
        <DashboardSkeleton />
      ) : (
        <div className={cn('transition-opacity duration-300', loading && 'opacity-60')}>
          <Kpis data={data} compare={current.compare} />

          <div className="mt-4 grid gap-4 xl:grid-cols-[1.75fr_1fr]">
            <Card
              title={data.canSeeRevenue ? 'Revenue' : 'Orders'}
              subtitle={data.canSeeRevenue ? `${money(data.kpis.revenueCents ?? 0)} in the last ${current.label}` : `${count(data.kpis.orders)} orders in the last ${current.label}`}
              action={<Legend items={[{ label: 'This period', color: VIZ.accent }, { label: 'Previous period', color: VIZ.muted }]} />}
            >
              <TrendChart
                label={data.canSeeRevenue ? 'Revenue over time' : 'Orders over time'}
                unit={data.unit}
                points={data.series.map((b) => (data.canSeeRevenue ? { date: b.date, value: b.revenueCents ?? 0, prev: b.prevRevenueCents ?? 0 } : { date: b.date, value: b.orders, prev: b.prevOrders }))}
                format={data.canSeeRevenue ? money : (n) => `${count(n)} orders`}
                formatAxis={data.canSeeRevenue ? moneyAxis : count}
              />
            </Card>
            <Card
              title="Order status"
              subtitle={`${count(Object.values(data.statuses).reduce((s, n) => s + n, 0))} orders placed`}
              action={
                <Link href="/admin/orders" className="text-[13px] font-medium hover:underline">
                  All orders →
                </Link>
              }
            >
              <SegmentedBar
                label="Orders by status"
                parts={STATUS_ORDER.map((s) => ({ key: s, label: statusLabel(s), value: data.statuses[s], color: STATUS_VIZ[s].color, text: STATUS_VIZ[s].text }))}
              />
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {data.canSeeRevenue && (
              <Card title="Orders" subtitle={`${count(data.kpis.orders)} orders · ${count(data.kpis.itemsSold)} items`}>
                <ColumnChart
                  height={300}
                  label="Orders per period"
                  unit={data.unit}
                  points={data.series.map((b) => ({ date: b.date, value: b.orders, prev: b.prevOrders }))}
                  format={(n) => `${count(n)} orders`}
                />
              </Card>
            )}
            <Card title="Sales by category" subtitle={data.canSeeRevenue ? 'Revenue, excluding cancelled orders' : 'Items sold'}>
              {data.categories.length ? (
                <BarList
                  label="Sales by category"
                  items={data.categories.map((c) => ({ key: c.name, label: c.name, value: data.canSeeRevenue ? (c.revenueCents ?? 0) : c.units, detail: `${count(c.units)} items sold` }))}
                  format={data.canSeeRevenue ? money : (n) => `${count(n)} items`}
                />
              ) : (
                <Empty text="No sales in this period yet." />
              )}
            </Card>
            {!data.canSeeRevenue && <TopProducts data={data} />}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {data.canSeeRevenue && <TopProducts data={data} />}
            <LowStock data={data} />
            {!data.canSeeRevenue && <RecentOrders orders={data.recentOrders} showMoney={false} />}
          </div>

          {data.canSeeRevenue && (
            <div className="mt-4">
              <RecentOrders orders={data.recentOrders} showMoney />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Pieces ---------- */

function Card({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className={cn('min-w-0 rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-6', className)}
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="text-[13px] text-stone">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="py-10 text-center text-[14px] text-stone">{text}</p>;

function Delta({ now, before, compare, upIsGood = true }: { now: number; before: number; compare: string; upIsGood?: boolean }) {
  if (!before) return <p className="text-[12px] text-stone">{now ? `New vs the ${compare}` : `No change vs the ${compare}`}</p>;
  const change = (now - before) / before;
  const up = change >= 0;
  const good = up === upIsGood;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-stone">
      <span className={cn('inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold tabular-nums', good ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger')}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {Math.abs(change * 100).toFixed(change !== 0 && Math.abs(change) < 0.1 ? 1 : 0)}%<span className="sr-only">{up ? ' up' : ' down'}</span>
      </span>
      vs the {compare}
    </p>
  );
}

type Tile = { label: string; icon: typeof Receipt; value: number; prev?: number; format: (n: number) => string; spark?: number[]; upIsGood?: boolean };

function Kpis({ data, compare }: { data: Analytics; compare: string }) {
  const k = data.kpis;
  const tiles: Tile[] = data.canSeeRevenue
    ? [
        { label: 'Revenue', icon: DollarSign, value: k.revenueCents ?? 0, prev: k.prevRevenueCents ?? 0, format: money, spark: data.series.map((b) => b.revenueCents ?? 0) },
        { label: 'Orders', icon: Receipt, value: k.orders, prev: k.prevOrders, format: count, spark: data.series.map((b) => b.orders) },
        { label: 'Average order value', icon: PackageCheck, value: k.aovCents ?? 0, prev: k.prevAovCents ?? 0, format: money },
        { label: 'New customers', icon: Users, value: k.newCustomers, prev: k.prevNewCustomers, format: count },
      ]
    : [
        { label: 'Orders', icon: Receipt, value: k.orders, prev: k.prevOrders, format: count, spark: data.series.map((b) => b.orders) },
        { label: 'Items sold', icon: Package, value: k.itemsSold, prev: k.prevItemsSold, format: count },
        { label: 'New customers', icon: Users, value: k.newCustomers, prev: k.prevNewCustomers, format: count },
        { label: 'Low-stock variants', icon: AlertTriangle, value: data.lowStockCount, format: count },
      ];
  return (
    <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((t, i) => (
        <motion.div
          key={t.label}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.05, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col rounded-[var(--radius-card)] bg-white/70 p-5"
        >
          <div className="flex items-center justify-between">
            <p className="text-[13px] text-stone">{t.label}</p>
            <t.icon className="h-4 w-4 text-stone" aria-hidden />
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <p className="text-[clamp(26px,2.4vw,32px)] font-semibold leading-none tracking-tight">
              <AnimatedNumber value={t.value} format={t.format} />
            </p>
            {t.spark && <Sparkline values={t.spark} />}
          </div>
          <div className="mt-3">
            {t.prev !== undefined ? <Delta now={t.value} before={t.prev} compare={compare} upIsGood={t.upIsGood ?? true} /> : <p className="text-[12px] text-stone">Right now, across all products</p>}
          </div>
        </motion.div>
      ))}
    </div>
  );
}

function TopProducts({ data }: { data: Analytics }) {
  const valueOf = (p: Analytics['topProducts'][number]) => (data.canSeeRevenue ? (p.revenueCents ?? 0) : p.units);
  const max = Math.max(...data.topProducts.map(valueOf), 1);
  return (
    <Card
      title="Top products"
      subtitle={data.canSeeRevenue ? 'By revenue' : 'By items sold'}
      action={
        <Link href="/admin/products" className="text-[13px] font-medium hover:underline">
          Products →
        </Link>
      }
    >
      {data.topProducts.length === 0 ? (
        <Empty text="No sales in this period yet." />
      ) : (
        <ol className="space-y-3">
          {data.topProducts.map((p, i) => {
            const value = valueOf(p);
            return (
              <li key={p.productId ?? p.slug} className="flex items-center gap-3">
                <span className="w-4 text-right text-[12px] font-semibold tabular-nums text-stone">{i + 1}</span>
                <ProductThumb src={p.image} art={p.art} hex={p.colorHex} alt="" sizes="44px" className="h-12 w-10 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    {p.productId ? (
                      <Link href={`/admin/products/${p.productId}`} className="truncate font-medium hover:underline">
                        {p.name}
                      </Link>
                    ) : (
                      <span className="truncate font-medium">{p.name}</span>
                    )}
                    <span className="shrink-0 font-semibold tabular-nums">{data.canSeeRevenue ? money(value) : `${count(value)} sold`}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-ink/[0.06]">
                      <div className="h-full rounded-full" style={{ width: `${(value / max) * 100}%`, background: VIZ.accent }} />
                    </div>
                    {data.canSeeRevenue && <span className="w-14 shrink-0 text-right text-[11px] tabular-nums text-stone">{count(p.units)} sold</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

function LowStock({ data }: { data: Analytics }) {
  return (
    <Card
      title="Low stock"
      subtitle={data.lowStockCount ? `${count(data.lowStockCount)} variants at 3 or fewer` : 'Everything is well stocked'}
      action={
        <Link href="/admin/inventory?stock=low" className="text-[13px] font-medium hover:underline">
          Inventory →
        </Link>
      }
    >
      {data.lowStock.length === 0 ? (
        <Empty text="Nothing is running low." />
      ) : (
        <ul className="divide-y divide-ink/5 text-[14px]">
          {data.lowStock.map((v) => (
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
              <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums', v.stock === 0 ? 'bg-danger/10 text-danger' : 'bg-amber-100 text-amber-800')}>
                {v.stock === 0 ? 'Sold out' : `${v.stock} left`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RecentOrders({ orders, showMoney }: { orders: Order[]; showMoney: boolean }) {
  return (
    <Card
      title="Recent orders"
      action={
        <Link href="/admin/orders" className="text-[13px] font-medium hover:underline">
          All orders →
        </Link>
      }
    >
      {orders.length === 0 ? (
        <Empty text="No orders yet." />
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-[14px]">
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-ink/5 first:border-t-0">
                  <td className="py-3 pl-1">
                    <span className="block font-medium">{o.number}</span>
                    <span className="text-[12px] text-stone">{new Date(o.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                  </td>
                  <td className="py-3">
                    <span className="block max-w-[200px] truncate">{o.shipping.fullName}</span>
                    <span className="block max-w-[200px] truncate text-[12px] text-stone">{o.email}</span>
                  </td>
                  <td className="py-3">
                    <div className="flex -space-x-3">
                      {o.items.slice(0, 3).map((i) => (
                        <ProductThumb key={i.id} src={i.imageUrl} art={i.art} hex={i.colorHex} alt={i.name} sizes="36px" className="h-10 w-8 rounded-lg ring-2 ring-white" />
                      ))}
                    </div>
                  </td>
                  <td className="py-3">
                    <StatusPill status={o.status} />
                  </td>
                  {showMoney && <td className="py-3 pr-1 text-right font-medium tabular-nums">{formatPrice(o.totalCents)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mt-5 space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[136px] rounded-[var(--radius-card)]" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <Skeleton className="h-[360px] rounded-[var(--radius-panel)]" />
        <Skeleton className="h-[360px] rounded-[var(--radius-panel)]" />
      </div>
    </div>
  );
}
