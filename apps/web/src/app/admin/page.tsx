'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useInView, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, DollarSign, Package, PackageCheck, Receipt, Sparkles, Store, Users } from 'lucide-react';
import type { Order, OrderStatus, ProductImage } from '@/lib/types';
import { can } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { categoryName, type Translate, type TranslationKey } from '@/lib/i18n';
import { Skeleton } from '@/components/ui/Misc';
import { ButtonLink } from '@/components/ui/Button';
import { StatusPill, statusLabel } from '@/components/account/StatusPill';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Avatar } from '@/components/account/Avatar';
import { Tabs, dateLocale, plural, useAdminList } from '@/components/admin/AdminKit';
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
  /** Every low-stock variant (up to a limit), one row per product colour. */
  lowStock: { key: string; productId: string; product: string; art: string; image: ProductImage | null; color: string; colorHex: string; sizes: { id: string; size: string; stock: number }[] }[];
  lowStockCount: number;
  soldOutCount: number;
  recentOrders: Order[];
};

const RANGES: { value: Range; label: TranslationKey; compare: TranslationKey }[] = [
  { value: '7d', label: 'admin.dash.range.7d', compare: 'admin.dash.compare.7d' },
  { value: '30d', label: 'admin.dash.range.30d', compare: 'admin.dash.compare.30d' },
  { value: '90d', label: 'admin.dash.range.90d', compare: 'admin.dash.compare.90d' },
  { value: '12m', label: 'admin.dash.range.12m', compare: 'admin.dash.compare.12m' },
];
const STATUS_ORDER: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED'];

const money = (cents: number) => formatPrice(cents, { compact: true });
const moneyAxis = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(cents / 100);
const count = (n: number) => Math.round(n).toLocaleString('en-US');
const ordersText = (t: Translate, n: number) => plural(t, Math.round(n), 'admin.count.ordersOne', 'admin.count.orders', { count: count(n) });
const itemsText = (t: Translate, n: number) => plural(t, Math.round(n), 'admin.count.itemsOne', 'admin.count.items', { count: count(n) });

function greeting(t: Translate) {
  const h = new Date().getHours();
  return t(h < 12 ? 'admin.dash.morning' : h < 18 ? 'admin.dash.afternoon' : 'admin.dash.evening');
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const { t, locale } = useLocale();
  const [range, setRange] = useState<Range>('30d');
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const { data, loading } = useAdminList<Analytics>('/admin/analytics', { range, tz });
  // Each time new numbers arrive (7 days → 30 days …) the whole board is rebuilt, so every count-up, line, bar and column plays again.
  const seen = useRef<{ data: Analytics | null; gen: number }>({ data: null, gen: 0 });
  if (data && seen.current.data !== data) seen.current = { data, gen: seen.current.gen + 1 };
  const gen = seen.current.gen;
  const current = RANGES.find((r) => r.value === range)!;
  const rangeLabel = t(current.label);
  const compare = t(current.compare);
  const canCreate = can(user, 'products:write');

  return (
    <div className="pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3 sm:gap-4">
          {user && <Avatar name={user.name} url={user.avatarUrl} className="h-11 w-11 text-sm ring-4 ring-white shadow-[0_10px_24px_-14px_rgba(30,26,20,.45)] sm:h-14 sm:w-14" />}
          <div>
            {/* Today's date can differ between the server and the browser (time zone, locale data). */}
            <p className="eyebrow text-stone" suppressHydrationWarning>
              {new Date().toLocaleDateString(dateLocale(locale), { weekday: 'long', month: 'long', day: 'numeric' })}{' '}
              <span className="ml-1 inline-flex items-center gap-1 text-sage-deep">
                <span className="h-1.5 w-1.5 rounded-full bg-sage" /> {t('admin.dash.live')}
              </span>
            </p>
            <h1 className="mt-2 text-[clamp(28px,4vw,52px)] font-semibold leading-none tracking-[-0.045em]">
              {user ? t('admin.dash.greetingNamed', { greeting: greeting(t), name: user.name.split(' ')[0]! }) : greeting(t)}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/" variant="outline" target="_blank">
            <Store className="h-4 w-4" /> {t('admin.nav.viewStore')}
          </ButtonLink>
          {canCreate && (
            <ButtonLink href="/admin/products/new?ai=1">
              <Sparkles className="h-4 w-4" /> {t('addWithAi')}
            </ButtonLink>
          )}
        </div>
      </div>

      {/* One filter row, scoping everything below it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Tabs layoutId="dash-range" value={range} onChange={setRange} items={RANGES.map((r) => ({ value: r.value, label: t(r.label) }))} />
        <p className="mt-3 text-[12px] text-stone sm:mt-6">{t('admin.dash.comparedWith', { period: compare })}</p>
      </div>

      {!data ? (
        <DashboardSkeleton />
      ) : (
        <motion.div
          key={gen}
          className={cn('transition-[opacity,filter] duration-300', loading && 'opacity-60 blur-[1px]')}
          initial={gen > 1 ? { opacity: 0, y: 14, scale: 0.99 } : false}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 220, damping: 26 }}
        >
          <Kpis data={data} compare={compare} />

          <div className="mt-4 grid gap-4 xl:grid-cols-[1.75fr_1fr]">
            <Card
              title={t(data.canSeeRevenue ? 'admin.word.revenue' : 'admin.word.orders')}
              subtitle={t('admin.dash.inLast', { value: data.canSeeRevenue ? money(data.kpis.revenueCents ?? 0) : ordersText(t, data.kpis.orders), range: rangeLabel })}
              action={<Legend items={[{ label: t('admin.word.thisPeriod'), color: VIZ.accent }, { label: t('admin.word.previousPeriod'), color: VIZ.muted }]} />}
            >
              <TrendChart
                label={t(data.canSeeRevenue ? 'admin.dash.revenueOverTime' : 'admin.dash.ordersOverTime')}
                unit={data.unit}
                points={data.series.map((b) => (data.canSeeRevenue ? { date: b.date, value: b.revenueCents ?? 0, prev: b.prevRevenueCents ?? 0 } : { date: b.date, value: b.orders, prev: b.prevOrders }))}
                format={data.canSeeRevenue ? money : (n) => ordersText(t, n)}
                formatAxis={data.canSeeRevenue ? moneyAxis : count}
              />
            </Card>
            <Card
              title={t('admin.dash.orderStatus')}
              subtitle={t('admin.dash.ordersPlaced', { orders: ordersText(t, Object.values(data.statuses).reduce((s, n) => s + n, 0)) })}
              action={<CardLink href="/admin/orders">{t('admin.dash.allOrders')}</CardLink>}
            >
              <SegmentedBar
                label={t('admin.dash.ordersByStatus')}
                parts={STATUS_ORDER.map((s) => ({ key: s, label: statusLabel(s, t), value: data.statuses[s], color: STATUS_VIZ[s].color, text: STATUS_VIZ[s].text }))}
              />
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {data.canSeeRevenue && (
              <Card title={t('admin.word.orders')} subtitle={`${ordersText(t, data.kpis.orders)} · ${itemsText(t, data.kpis.itemsSold)}`}>
                {/* Fills the card, so it matches the taller "Sales by category" card beside it. */}
                <ColumnChart
                  fill
                  label={t('admin.dash.ordersPerPeriod')}
                  unit={data.unit}
                  points={data.series.map((b) => ({ date: b.date, value: b.orders, prev: b.prevOrders }))}
                  format={(n) => ordersText(t, n)}
                  details={(i) => {
                    const b = data.series[i]!;
                    const revenue = b.revenueCents ?? 0;
                    return [
                      { label: t('admin.word.revenue'), value: money(revenue) },
                      { label: t('admin.word.averageOrder'), value: b.orders ? money(revenue / b.orders) : '—' },
                    ];
                  }}
                />
              </Card>
            )}
            <Card title={t('admin.dash.salesByCategory')} subtitle={t(data.canSeeRevenue ? 'admin.dash.revenueNote' : 'admin.dash.itemsSold')}>
              {data.categories.length ? (
                <BarList
                  label={t('admin.dash.salesByCategory')}
                  shareLabel={t(data.canSeeRevenue ? 'admin.dash.ofRevenue' : 'admin.dash.ofItems')}
                  items={data.categories.map((c) => ({
                    key: c.name,
                    label: categoryName(t, c.slug, c.name),
                    value: data.canSeeRevenue ? (c.revenueCents ?? 0) : c.units,
                    detail: data.canSeeRevenue ? itemsText(t, c.units) : undefined,
                  }))}
                  format={data.canSeeRevenue ? money : (n) => itemsText(t, n)}
                />
              ) : (
                <Empty text={t('admin.dash.noSales')} />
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
        </motion.div>
      )}
    </div>
  );
}

/* ---------- Pieces ---------- */

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Panel that rises in when scrolled into view and lifts slightly on hover. Its body is a flex column so charts can fill it. */
function Card({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.7, ease: EASE_OUT }}
      className={cn(
        'flex min-w-0 flex-col rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-6',
        'transition-[translate,box-shadow,background-color] duration-500 ease-[var(--ease-out-expo)]',
        'hover:bg-white/75 hover:shadow-[0_26px_60px_-34px_rgba(30,26,20,.38)] motion-safe:hover:-translate-y-0.5',
        className,
      )}
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="text-[13px] text-stone">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </motion.section>
  );
}

/** "Products →" style header link with an arrow that nudges on hover. */
function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="group/link inline-flex items-center gap-1 rounded-full text-[13px] font-medium">
      <span className="bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-px transition-[background-size] duration-300 group-hover/link:bg-[length:100%_1px]">
        {children}
      </span>
      <span aria-hidden className="transition-transform duration-300 group-hover/link:translate-x-1">
        →
      </span>
    </Link>
  );
}

const Empty = ({ text }: { text: string }) => <p className="py-10 text-center text-[14px] text-stone">{text}</p>;

/** Counts up from zero the first time it scrolls into view, then animates between values. */
function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    if (!inView) return;
    const controls = animate(mv, value, { duration: 1.2, ease: EASE_OUT });
    return () => controls.stop();
  }, [inView, value, reduce, mv]);
  return (
    <motion.span ref={ref} className="tabular-nums">
      {text}
    </motion.span>
  );
}

function Delta({ now, before, compare, upIsGood = true, delay = 0 }: { now: number; before: number; compare: string; upIsGood?: boolean; delay?: number }) {
  const reduce = useReducedMotion();
  const { t } = useLocale();
  if (!before) return <p className="text-[12px] text-stone">{t(now ? 'admin.dash.newVs' : 'admin.dash.noChangeVs', { period: compare })}</p>;
  const change = (now - before) / before;
  const up = change >= 0;
  const good = up === upIsGood;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-stone">
      <motion.span
        initial={reduce ? false : { opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: reduce ? 0 : delay, type: 'spring', stiffness: 420, damping: 20 }}
        className={cn('inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold tabular-nums', good ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger')}
      >
        <Icon className={cn('h-3.5 w-3.5 transition-transform duration-300', up ? 'group-hover:-translate-y-px group-hover:translate-x-px' : 'group-hover:translate-x-px group-hover:translate-y-px')} aria-hidden />
        {Math.abs(change * 100).toFixed(change !== 0 && Math.abs(change) < 0.1 ? 1 : 0)}%<span className="sr-only"> {t(up ? 'admin.dash.up' : 'admin.dash.down')}</span>
      </motion.span>
      {t('admin.dash.vs', { period: compare })}
    </p>
  );
}

/**
 * Stat tile with a soft 3D tilt that follows the pointer (max 6°) and a light sheen under the cursor.
 * Reduced motion: no tilt, no sheen movement, no count-up.
 */
function TiltTile({ index, children }: { index: number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const glow = useMotionValue(0);
  const springy = { stiffness: 220, damping: 20, mass: 0.6 };
  const rotateX = useSpring(useTransform(py, [0, 1], [5, -5]), springy);
  const rotateY = useSpring(useTransform(px, [0, 1], [-6, 6]), springy);
  const sx = useTransform(px, (v) => `${(v * 100).toFixed(1)}%`);
  const sy = useTransform(py, (v) => `${(v * 100).toFixed(1)}%`);
  const sheen = useMotionTemplate`radial-gradient(260px circle at ${sx} ${sy}, rgba(255,255,255,.85), rgba(255,255,255,0) 62%)`;
  const sheenOpacity = useSpring(glow, { stiffness: 200, damping: 26 });

  const reset = () => {
    px.set(0.5);
    py.set(0.5);
    glow.set(0);
  };

  return (
    <div style={{ perspective: 900 }}>
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: index * 0.06, duration: 0.7, ease: EASE_OUT }}
        style={reduce ? undefined : { rotateX, rotateY, transformStyle: 'preserve-3d' }}
        onPointerMove={(e) => {
          if (reduce || e.pointerType !== 'mouse') return;
          const r = e.currentTarget.getBoundingClientRect();
          px.set((e.clientX - r.left) / r.width);
          py.set((e.clientY - r.top) / r.height);
          glow.set(1);
        }}
        onPointerLeave={reset}
        className={cn(
          'group relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-white/70 p-5',
          'transition-[box-shadow,background-color] duration-500 ease-[var(--ease-out-expo)]',
          'hover:bg-white/90 hover:shadow-[0_24px_50px_-28px_rgba(30,26,20,.45)]',
        )}
      >
        {!reduce && <motion.span aria-hidden className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={{ background: sheen, opacity: sheenOpacity }} />}
        <div className="relative">{children}</div>
      </motion.div>
    </div>
  );
}

type Tile = { label: string; icon: typeof Receipt; value: number; prev?: number; format: (n: number) => string; spark?: number[]; upIsGood?: boolean };

function Kpis({ data, compare }: { data: Analytics; compare: string }) {
  const { t: tr } = useLocale();
  const k = data.kpis;
  const tiles: Tile[] = data.canSeeRevenue
    ? [
        { label: tr('admin.word.revenue'), icon: DollarSign, value: k.revenueCents ?? 0, prev: k.prevRevenueCents ?? 0, format: money, spark: data.series.map((b) => b.revenueCents ?? 0) },
        { label: tr('admin.word.orders'), icon: Receipt, value: k.orders, prev: k.prevOrders, format: count, spark: data.series.map((b) => b.orders) },
        { label: tr('admin.dash.aov'), icon: PackageCheck, value: k.aovCents ?? 0, prev: k.prevAovCents ?? 0, format: money },
        { label: tr('admin.dash.newCustomers'), icon: Users, value: k.newCustomers, prev: k.prevNewCustomers, format: count },
      ]
    : [
        { label: tr('admin.word.orders'), icon: Receipt, value: k.orders, prev: k.prevOrders, format: count, spark: data.series.map((b) => b.orders) },
        { label: tr('admin.dash.itemsSold'), icon: Package, value: k.itemsSold, prev: k.prevItemsSold, format: count },
        { label: tr('admin.dash.newCustomers'), icon: Users, value: k.newCustomers, prev: k.prevNewCustomers, format: count },
        { label: tr('admin.dash.lowStockVariants'), icon: AlertTriangle, value: data.lowStockCount, format: count },
      ];
  return (
    <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((t, i) => (
        <TiltTile key={t.label} index={i}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] text-stone">{t.label}</p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper text-stone transition-[transform,background-color,color] duration-500 ease-[var(--ease-spring)] group-hover:-rotate-12 group-hover:scale-110 group-hover:bg-ink group-hover:text-paper">
              <t.icon className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <p className="shrink-0 text-[clamp(26px,2.4vw,32px)] font-semibold leading-none tracking-tight">
              <CountUp value={t.value} format={t.format} />
            </p>
            {t.spark && (
              <span className="flex min-w-[48px] max-w-[120px] flex-1 justify-end">
                <Sparkline values={t.spark} />
              </span>
            )}
          </div>
          <div className="mt-3">
            {t.prev !== undefined ? (
              <Delta now={t.value} before={t.prev} compare={compare} upIsGood={t.upIsGood ?? true} delay={0.7 + i * 0.08} />
            ) : (
              <p className="text-[12px] text-stone">{tr('admin.dash.rightNow')}</p>
            )}
          </div>
        </TiltTile>
      ))}
    </div>
  );
}

/** Thin meter that fills from the left when it scrolls into view. */
function Meter({ value, max, index, className }: { value: number; max: number; index: number; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  return (
    <div ref={ref} className={cn('h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.06]', className)}>
      <motion.div
        className="h-full rounded-full transition-[filter] duration-300 group-hover:brightness-[1.15]"
        style={{ background: VIZ.accent }}
        initial={reduce ? false : { width: '0%' }}
        animate={{ width: inView || reduce ? `${(value / max) * 100}%` : '0%' }}
        transition={{ delay: reduce ? 0 : 0.15 + index * 0.07, duration: reduce ? 0 : 0.9, ease: EASE_OUT }}
      />
    </div>
  );
}

/** Row that slides right on hover, with the whole row as the link's hit area. */
const rowClass =
  'group relative -mx-2 flex items-center gap-3 rounded-2xl px-2 py-1.5 transition-[background-color,translate,box-shadow] duration-300 ease-[var(--ease-out-expo)] hover:bg-white/90 hover:shadow-[0_10px_24px_-18px_rgba(30,26,20,.45)] motion-safe:hover:translate-x-1 has-[:focus-visible]:bg-white/90';
/** Stretches a link over its row (the row must be `relative`). */
const stretched = 'outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[""] focus-visible:after:ring-2 focus-visible:after:ring-ink/20';

/** Clips the thumbnail so its hover zoom stays inside the rounded frame. */
function Thumb({ children }: { children: React.ReactNode }) {
  return <span className="block shrink-0 overflow-hidden rounded-lg">{children}</span>;
}
const thumbZoom = 'transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:scale-110';

function TopProducts({ data }: { data: Analytics }) {
  const { t } = useLocale();
  const valueOf = (p: Analytics['topProducts'][number]) => (data.canSeeRevenue ? (p.revenueCents ?? 0) : p.units);
  const max = Math.max(...data.topProducts.map(valueOf), 1);
  return (
    <Card
      title={t('admin.dash.topProducts')}
      subtitle={t(data.canSeeRevenue ? 'admin.dash.byRevenue' : 'admin.dash.byItemsSold')}
      action={<CardLink href="/admin/products">{t('admin.nav.products')}</CardLink>}
    >
      {data.topProducts.length === 0 ? (
        <Empty text={t('admin.dash.noSales')} />
      ) : (
        <ol className="space-y-1">
          {data.topProducts.map((p, i) => {
            const value = valueOf(p);
            return (
              <li key={p.productId ?? p.slug} className={rowClass}>
                <span className={cn('w-5 text-right text-[12px] font-semibold tabular-nums transition-colors', i === 0 ? 'text-ink' : 'text-stone group-hover:text-ink')}>{i + 1}</span>
                <Thumb>
                  <ProductThumb src={p.image} art={p.art} hex={p.colorHex} alt="" sizes="44px" className={cn('h-12 w-10 rounded-lg', thumbZoom)} />
                </Thumb>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    {p.productId ? (
                      <Link href={`/admin/products/${p.productId}`} className={cn('truncate font-medium', stretched)}>
                        {p.name}
                      </Link>
                    ) : (
                      <span className="truncate font-medium">{p.name}</span>
                    )}
                    <span className="shrink-0 font-semibold tabular-nums">{data.canSeeRevenue ? money(value) : t('admin.count.sold', { count: count(value) })}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Meter value={value} max={max} index={i} />
                    {data.canSeeRevenue && <span className="min-w-14 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-stone">{t('admin.count.sold', { count: count(p.units) })}</span>}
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

type StockFilter = 'all' | 'out' | 'low';
const STOCK_LINK: Record<StockFilter, string> = { all: '/admin/inventory', out: '/admin/inventory?stock=out', low: '/admin/inventory?stock=low' };

/** Every variant at 3 or fewer, one row per product colour with its sizes as chips: red sold out, amber 1–3 left. */
function LowStock({ data }: { data: Analytics }) {
  const { t } = useLocale();
  const reduce = useReducedMotion();
  const [filter, setFilter] = useState<StockFilter>('all');
  const keep = (stock: number) => (filter === 'out' ? stock === 0 : filter === 'low' ? stock > 0 : true);
  const rows = data.lowStock.map((r) => ({ ...r, sizes: r.sizes.filter((s) => keep(s.stock)) })).filter((r) => r.sizes.length > 0);
  const shown = data.lowStock.reduce((n, r) => n + r.sizes.length, 0);
  const filters: { value: StockFilter; label: string; count: number; dot?: string }[] = [
    { value: 'all', label: t('admin.word.all'), count: data.lowStockCount },
    { value: 'out', label: t('soldOut'), count: data.soldOutCount, dot: 'bg-danger' },
    { value: 'low', label: t('admin.inventory.lowRange'), count: data.lowStockCount - data.soldOutCount, dot: 'bg-amber-500' },
  ];

  return (
    <Card
      title={t('admin.dash.lowStock')}
      subtitle={
        data.lowStockCount
          ? t('admin.dash.lowStockCount', { variants: plural(t, data.lowStockCount, 'admin.count.variantsOne', 'admin.count.variants', { count: count(data.lowStockCount) }) })
          : t('admin.dash.wellStocked')
      }
      action={<CardLink href={STOCK_LINK[filter]}>{t('admin.nav.inventory')}</CardLink>}
    >
      {data.lowStock.length === 0 ? (
        <Empty text={t('admin.dash.nothingLow')} />
      ) : (
        <>
          <div role="tablist" aria-label={t('admin.dash.lowStock')} className="no-scrollbar -mt-1 mb-3 flex gap-1.5 overflow-x-auto">
            {filters.map((f) => {
              const active = f.value === filter;
              return (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    'relative flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-[background-color,transform] duration-200 active:scale-95',
                    active ? 'text-paper' : 'bg-ink/[.04] hover:bg-ink/[.08]',
                  )}
                >
                  {active && <motion.span layoutId="low-stock-filter" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                  {f.dot && <span aria-hidden className={cn('relative h-1.5 w-1.5 rounded-full', f.dot)} />}
                  <span className="relative">{f.label}</span>
                  <span className={cn('relative rounded-full px-1.5 text-[11px] tabular-nums', active ? 'bg-white/15' : 'bg-ink/5 text-stone')}>{count(f.count)}</span>
                </button>
              );
            })}
          </div>

          {/* The whole list scrolls inside the card; the fade at the bottom says there is more. */}
          <div
            data-lenis-prevent
            className="-mx-2 max-h-[372px] overflow-y-auto overscroll-contain px-2 pb-6 [mask-image:linear-gradient(to_bottom,#000_calc(100%-28px),transparent)] [scrollbar-width:thin]"
          >
            <ul key={filter} className="space-y-1 text-[14px]">
              {rows.map((r, i) => (
                <motion.li
                  key={r.key}
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: reduce ? 0 : Math.min(i, 8) * 0.035, duration: 0.35, ease: EASE_OUT }}
                  className={cn(rowClass, 'justify-between')}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Thumb>
                      <ProductThumb src={r.image} art={r.art} hex={r.colorHex} alt="" sizes="40px" className={cn('h-11 w-9 rounded-lg', thumbZoom)} />
                    </Thumb>
                    <span className="min-w-0">
                      <Link href={`/admin/products/${r.productId}`} className={cn('block truncate font-medium', stretched)}>
                        {r.product}
                      </Link>
                      <span className="flex items-center gap-1.5 text-[12px] text-stone">
                        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-ink/10" style={{ backgroundColor: r.colorHex }} />
                        <span className="truncate">{r.color}</span>
                      </span>
                    </span>
                  </span>
                  <ul className="flex max-w-[58%] shrink-0 flex-wrap justify-end gap-1">
                    {r.sizes.map((s) => (
                      <li
                        key={s.id}
                        title={s.stock === 0 ? t('soldOut') : t('admin.dash.left', { count: s.stock })}
                        className={cn(
                          'inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-semibold tabular-nums',
                          s.stock === 0 ? 'bg-danger/10 text-danger' : 'bg-amber-100 text-amber-800',
                        )}
                      >
                        {s.size}
                        {s.stock > 0 && <span className="font-medium opacity-70">· {s.stock}</span>}
                        <span className="sr-only">{s.stock === 0 ? t('soldOut') : t('admin.dash.left', { count: s.stock })}</span>
                      </li>
                    ))}
                  </ul>
                </motion.li>
              ))}
            </ul>
            {shown < data.lowStockCount && (
              <p className="pt-3 text-center text-[12px] text-stone">
                {t('admin.dash.lowCapped', { shown: count(shown), total: count(data.lowStockCount) })}{' '}
                <Link href={STOCK_LINK[filter]} className="font-medium text-ink underline underline-offset-2">
                  {t('admin.nav.inventory')}
                </Link>
              </p>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function RecentOrders({ orders, showMoney }: { orders: Order[]; showMoney: boolean }) {
  const { t, locale } = useLocale();
  return (
    <Card title={t('admin.dash.recentOrders')} action={<CardLink href="/admin/orders">{t('admin.dash.allOrders')}</CardLink>}>
      {orders.length === 0 ? (
        <Empty text={t('admin.word.noOrdersYet')} />
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-[14px]">
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="group border-t border-ink/5 transition-colors duration-200 first:border-t-0 hover:bg-white/80">
                  <td className="py-3 pl-1 shadow-[inset_0_0_0_0_transparent] transition-shadow duration-300 group-hover:shadow-[inset_3px_0_0_0_var(--color-sage)]">
                    <span className="block pl-2 font-medium">{o.number}</span>
                    <span className="pl-2 text-[12px] text-stone">{new Date(o.createdAt).toLocaleString(dateLocale(locale), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                  </td>
                  <td className="py-3">
                    <span className="block max-w-[200px] truncate">{o.shipping.fullName}</span>
                    <span className="block max-w-[200px] truncate text-[12px] text-stone">{o.email}</span>
                  </td>
                  <td className="py-3">
                    {/* Thumbnails fan out on hover. */}
                    <div className="flex">
                      {o.items.slice(0, 3).map((i, n) => (
                        <ProductThumb
                          key={i.id}
                          src={i.imageUrl}
                          art={i.art}
                          hex={i.colorHex}
                          alt={i.name}
                          sizes="36px"
                          className={cn('h-10 w-8 rounded-lg ring-2 ring-white transition-[margin,transform] duration-300 ease-[var(--ease-out-expo)]', n > 0 && '-ml-3 group-hover:-ml-1', n === 1 && 'group-hover:-rotate-3', n === 2 && 'group-hover:rotate-3')}
                        />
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
