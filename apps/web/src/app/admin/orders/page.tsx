'use client';

import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, PackageCheck, RotateCcw, Truck, XCircle } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { can, type Order, type OrderStatus } from '@/lib/types';
import type { AdminOrderList } from '@/lib/admin-types';
import { cn, formatPrice } from '@/lib/utils';
import { PAYMENT_KEYS, StatusPill, statusLabel } from '@/components/account/StatusPill';
import { paymentMethodLabel } from '@/components/checkout/payment-label';
import { useAuth } from '@/components/providers/AuthProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Button } from '@/components/ui/Button';
import { Drawer, Modal } from '@/components/ui/Overlay';
import { Skeleton } from '@/components/ui/Misc';
import { useLocale } from '@/components/providers/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n';
import {
  BulkBar, ConfirmDialog, DataTable, DateRange, FilterSelect, PageHeader, Pager, SearchBox, Tabs, Toolbar, dateLocale, plural, shortDate, useAdminList, useListParams, useSelection,
  type Column,
} from '@/components/admin/AdminKit';

const STATUSES: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED'];
const FULFILMENT: OrderStatus[] = ['PAID', 'SHIPPED', 'DELIVERED'];

/**
 * The moves staff can make by hand (the API enforces the same rules): an unpaid order can only be cancelled, paid
 * orders move between paid, shipped and delivered, and nothing is ever marked paid by hand. Refunds have their own button.
 */
const choicesFor = (s: OrderStatus): OrderStatus[] => (s === 'PENDING' ? ['PENDING', 'CANCELLED'] : FULFILMENT.includes(s) ? FULFILMENT : [s]);

/** A paid order, or a cancelled one whose money arrived late, can be refunded. */
const refundable = (o: Order) => FULFILMENT.includes(o.status) || (o.status === 'CANCELLED' && o.payment.status === 'SUCCEEDED');
const needsAttention = (o: Order) => !!o.payments?.some((p) => p.reviewReason);
const DEFAULTS = { q: '', status: '', from: '', to: '', sort: 'created', dir: 'desc', page: '1', limit: '20' };

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[600px]" />}>
      <AdminOrders />
    </Suspense>
  );
}

function AdminOrders() {
  const { t, locale } = useLocale();
  const [params, set] = useListParams(DEFAULTS);
  const { data, setData, loading, error, reload } = useAdminList<AdminOrderList>('/admin/orders', params);
  const [selected, setSelected] = useSelection(data?.orders.map((o) => o.id));
  const [open, setOpen] = useState<Order | null>(null);
  const [busy, setBusy] = useState<OrderStatus | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [refunding, setRefunding] = useState<Order | null>(null);
  const canRefund = can(useAuth().user, 'orders:refund');

  const replace = (order: Order) => {
    setData((d) => (d ? { ...d, orders: d.orders.map((o) => (o.id === order.id ? order : o)) } : d));
    setOpen((o) => (o?.id === order.id ? order : o));
  };

  const setStatus = async (o: Order, status: OrderStatus) => {
    if (status === o.status) return;
    try {
      const r = await api<{ order: Order }>(`/admin/orders/${o.id}`, { method: 'PATCH', body: { status } });
      replace(r.order);
      toast.success(t('admin.orders.marked', { number: o.number, status: statusLabel(status, t).toLowerCase() }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const bulk = async (status: OrderStatus) => {
    setBusy(status);
    try {
      const r = await api<{ updated: number; skipped: { id: string; reason: string }[] }>('/admin/orders/bulk', { method: 'POST', body: { ids: [...selected], status } });
      if (r.updated) toast.success(t('admin.orders.marked', { number: plural(t, r.updated, 'admin.count.ordersOne', 'admin.count.orders'), status: statusLabel(status, t).toLowerCase() }));
      if (r.skipped.length) toast.warning(t('admin.orders.skipped', { count: r.skipped.length, reason: r.skipped[0]!.reason }));
      setSelected(new Set());
      setConfirmCancel(false);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<Order>[] = [
    {
      key: 'order',
      header: t('admin.orders.order'),
      sort: 'created',
      cell: (o) => (
        <>
          <span className="block whitespace-nowrap font-medium">{o.number}</span>
          <span className="whitespace-nowrap text-[12px] text-stone">{shortDate(o.createdAt, locale)}</span>
        </>
      ),
    },
    {
      key: 'customer',
      header: t('admin.word.customer'),
      cell: (o) => (
        <>
          <span className="block">{o.shipping.fullName}</span>
          <span className="text-[12px] text-stone">{o.email}</span>
        </>
      ),
    },
    {
      key: 'items',
      header: t('admin.orders.items'),
      cell: (o) => (
        <div className="flex items-center -space-x-3">
          {o.items.slice(0, 3).map((i) => (
            <ProductThumb key={i.id} src={i.imageUrl} art={i.art} hex={i.colorHex} alt={`${i.name} · ${i.color} · ${i.size}`} sizes="40px" className="h-11 w-9 rounded-lg ring-2 ring-white" />
          ))}
          {o.items.length > 3 && <span className="pl-5 text-[12px] text-stone">+{o.items.length - 3}</span>}
        </div>
      ),
    },
    { key: 'total', header: t('total'), sort: 'total', className: 'tabular-nums', cell: (o) => formatPrice(o.totalCents) },
    {
      key: 'payment',
      header: t('admin.word.payment'),
      className: 'whitespace-nowrap',
      cell: (o) => (
        <span className="flex items-center gap-1.5 text-[13px]">
          {needsAttention(o) && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" aria-label={t('admin.orders.needsAttention')} />}
          <span className="text-stone">{o.payment.status ? t(PAYMENT_KEYS[o.payment.status]) : paymentMethodLabel(o.payment, t)}</span>
          {o.payment.testMode && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{t('cart.testMode')}</span>}
        </span>
      ),
    },
    { key: 'status', header: t('admin.word.status'), cell: (o) => <StatusPill status={o.status} /> },
    {
      key: 'update',
      header: t('admin.orders.update'),
      cell: (o) => (
        <select
          aria-label={t('admin.orders.updateStatusOf', { number: o.number })}
          value={o.status}
          disabled={choicesFor(o.status).length < 2}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setStatus(o, e.target.value as OrderStatus)}
          className="h-9 rounded-full border border-ink/10 bg-white px-3 text-[13px] outline-none disabled:opacity-50"
        >
          {choicesFor(o.status).map((s) => <option key={s} value={s}>{statusLabel(s, t)}</option>)}
        </select>
      ),
    },
  ];

  const total = data ? Object.values(data.counts).reduce((s, n) => s + n, 0) : undefined;

  return (
    <div className="pb-24">
      <PageHeader title={t('admin.orders.title')} description={t('admin.orders.description')} actions={<BakongUsage />} />
      <Tabs
        layoutId="order-tabs"
        value={params.status}
        onChange={(status) => set({ status })}
        items={[{ value: '', label: t('admin.word.all'), count: total }, ...STATUSES.map((s) => ({ value: s, label: statusLabel(s, t), count: data?.counts[s] }))]}
      />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder={t('admin.orders.search')} />
        <DateRange from={params.from} to={params.to} onChange={set} />
        <FilterSelect label={t('admin.orders.sort')} value={`${params.sort}:${params.dir}`} onChange={(v) => { const [sort, dir] = v.split(':'); set({ sort, dir }); }}>
          <option value="created:desc">{t('admin.orders.newest')}</option>
          <option value="created:asc">{t('admin.orders.oldest')}</option>
          <option value="total:desc">{t('admin.orders.highest')}</option>
          <option value="total:asc">{t('admin.orders.lowest')}</option>
        </FilterSelect>
      </Toolbar>

      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label={t('admin.orders.title')}
        columns={columns}
        rows={data?.orders}
        rowKey={(o) => o.id}
        loading={loading}
        sort={params.sort}
        dir={params.dir}
        onSort={(sort, dir) => set({ sort, dir })}
        selected={selected}
        onSelect={setSelected}
        onRowClick={setOpen}
        minWidth={880}
        empty={t(params.q || params.status || params.from || params.to ? 'admin.orders.noMatch' : 'admin.word.noOrdersYet')}
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button size="sm" variant="ghost" loading={busy === 'SHIPPED'} onClick={() => bulk('SHIPPED')}>
          <Truck className="h-4 w-4" /> {t('admin.orders.ship')}
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'DELIVERED'} onClick={() => bulk('DELIVERED')}>
          <PackageCheck className="h-4 w-4" /> {t('admin.orders.delivered')}
        </Button>
        <Button size="sm" variant="danger" onClick={() => setConfirmCancel(true)}>
          <XCircle className="h-4 w-4" /> {t('admin.orders.cancel')}
        </Button>
      </BulkBar>

      <ConfirmDialog
        open={confirmCancel}
        title={t('admin.orders.confirmCancel', { orders: plural(t, selected.size, 'admin.count.ordersOne', 'admin.count.orders') })}
        body={t('admin.orders.confirmCancelBody')}
        confirmLabel={t('admin.orders.cancelOrders')}
        tone="danger"
        loading={busy === 'CANCELLED'}
        onConfirm={() => bulk('CANCELLED')}
        onClose={() => setConfirmCancel(false)}
      />

      <OrderDrawer order={open} onClose={() => setOpen(null)} onStatus={setStatus} onRefund={canRefund ? setRefunding : undefined} />
      <RefundDialog order={refunding} onClose={() => setRefunding(null)} onDone={(o) => { replace(o); setRefunding(null); }} />
    </div>
  );
}

const SUMS: { key: TranslationKey; field: 'subtotalCents' | 'shippingCents' | 'taxCents' }[] = [
  { key: 'subtotal', field: 'subtotalCents' },
  { key: 'shipping', field: 'shippingCents' },
  { key: 'admin.orders.tax', field: 'taxCents' },
];

function OrderDrawer({ order, onClose, onStatus, onRefund }: { order: Order | null; onClose: () => void; onStatus: (o: Order, s: OrderStatus) => void; onRefund?: (o: Order) => void }) {
  const { t, locale } = useLocale();
  const when = (d: string) => new Date(d).toLocaleString(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Drawer
      open={!!order}
      onClose={onClose}
      title={order ? order.number : t('admin.orders.order')}
      footer={
        order && (
          <div className="flex flex-wrap gap-2">
            {order.status === 'PAID' && <Button className="flex-1" onClick={() => onStatus(order, 'SHIPPED')}><Truck className="h-4 w-4" /> {t('admin.orders.markShipped')}</Button>}
            {order.status === 'SHIPPED' && <Button className="flex-1" onClick={() => onStatus(order, 'DELIVERED')}><PackageCheck className="h-4 w-4" /> {t('admin.orders.markDelivered')}</Button>}
            {order.status === 'PENDING' && <Button variant="outline" className="flex-1" onClick={() => onStatus(order, 'CANCELLED')}><XCircle className="h-4 w-4" /> {t('admin.orders.cancelOrder')}</Button>}
            {onRefund && refundable(order) && <Button variant="outline" onClick={() => onRefund(order)}><RotateCcw className="h-4 w-4" /> {t('admin.orders.refund')}</Button>}
          </div>
        )
      }
    >
      {order && (
        <div className="space-y-6 text-[14px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusPill status={order.status} />
            <span className="text-stone">{new Date(order.createdAt).toLocaleString(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
          <ul className="divide-y divide-ink/5">
            {order.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-3">
                <ProductThumb src={i.imageUrl} art={i.art} hex={i.colorHex} alt="" sizes="56px" className="h-16 w-14" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{i.name}</span>
                  <span className="text-[12px] text-stone">{i.color} · {i.size} · ×{i.quantity}</span>
                </span>
                <span className="tabular-nums">{formatPrice(i.unitPriceCents * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1.5 rounded-2xl bg-white/70 p-4 tabular-nums">
            {SUMS.map(({ key, field }) => (
              <div key={field} className="flex justify-between text-stone"><dt>{t(key)}</dt><dd>{order[field] === 0 && field === 'shippingCents' ? t('free') : formatPrice(order[field])}</dd></div>
            ))}
            <div className="flex justify-between border-t border-ink/10 pt-2 font-semibold"><dt>{t('total')}</dt><dd>{formatPrice(order.totalCents)}</dd></div>
          </dl>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="eyebrow mb-1.5 text-stone">{t('admin.orders.shipTo')}</p>
              <p className="leading-relaxed">
                {order.shipping.fullName}<br />{order.shipping.line1}{order.shipping.line2 && <>, {order.shipping.line2}</>}<br />
                {order.shipping.city}{order.shipping.region && `, ${order.shipping.region}`} {order.shipping.postalCode}<br />{order.shipping.country}
              </p>
              {order.shipping.phone && <p className="mt-1 text-stone">{order.shipping.phone}</p>}
            </div>
            <div>
              <p className="eyebrow mb-1.5 text-stone">{t('admin.word.customer')}</p>
              <p className="break-all">{order.email}</p>
              <p className="mt-3 eyebrow mb-1.5 text-stone">{t('admin.word.payment')}</p>
              <p>{paymentMethodLabel(order.payment, t)}</p>
            </div>
          </div>
          {order.status === 'PENDING' && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[13px] text-amber-900">{t('admin.orders.paidByProvider')}</p>}
          <div>
            <p className="eyebrow mb-2 text-stone">{t('admin.orders.attempts')}</p>
            {order.payments?.length ? (
              <ul className="space-y-2">
                {order.payments.map((p) => (
                  <li key={p.id} className={cn('rounded-2xl bg-white/70 p-3 text-[13px]', p.reviewReason && 'ring-2 ring-danger/40')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {p.provider}
                        {p.testMode && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{t('admin.orders.testPayment')}</span>}
                      </span>
                      <span className="tabular-nums">{formatPrice(p.amountCents)} · {t(PAYMENT_KEYS[p.status])}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-stone">
                      {when(p.createdAt ?? p.expiresAt)}
                      {p.paidAt && <> · {t('account.paySucceeded')} {when(p.paidAt)}</>}
                      {p.refundedAt && <> · {t('account.payRefunded')} {when(p.refundedAt)}{p.refundReference ? ` (${p.refundReference})` : ''}</>}
                    </p>
                    {p.failureMessage && p.status !== 'SUCCEEDED' && <p className="mt-1 text-[12px] text-stone">{p.failureMessage}</p>}
                    {p.refundReason && <p className="mt-1 text-[12px] text-stone">“{p.refundReason}”</p>}
                    {p.reviewReason && (
                      <p className="mt-2 flex items-start gap-1.5 text-[12px] font-medium text-danger">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {p.reviewReason}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-stone">{t('admin.orders.legacyPayment')}</p>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

/** Full refund with a reason. Providers without automatic refunds need the "already refunded outside KRAMA" box. */
function RefundDialog({ order, onClose, onDone }: { order: Order | null; onClose: () => void; onDone: (o: Order) => void }) {
  const { t } = useLocale();
  const [reason, setReason] = useState('');
  const [manual, setManual] = useState(false);
  const [manualNeeded, setManualNeeded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setReason('');
    setManual(false);
    setManualNeeded(false);
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!order) return;
    setSaving(true);
    setError(null);
    try {
      const r = await api<{ order: Order }>(`/admin/orders/${order.id}/refund`, { method: 'POST', body: { reason, manual } });
      toast.success(t('admin.orders.refundedToast', { number: order.number }));
      onDone(r.order);
      close();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REFUND_MANUAL_REQUIRED') setManualNeeded(true);
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={!!order} onClose={close} label={t('admin.orders.refund')} className="max-w-md p-6 sm:p-7">
      {order && (
        <>
          <h3 className="pr-10 text-xl font-semibold tracking-tight">{t('admin.orders.refundTitle', { number: order.number })}</h3>
          <p className="mt-2 text-[14px] text-stone">{t('admin.orders.refundBody', { amount: formatPrice(order.totalCents) })}</p>
          <label className="mt-5 block text-[13px] font-medium" htmlFor="refund-reason">{t('admin.orders.refundReason')}</label>
          <textarea
            id="refund-reason"
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1.5 w-full rounded-2xl border border-ink/10 bg-white/80 px-3 py-2 text-[14px] outline-none focus:border-ink/40"
          />
          {manualNeeded && <p className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{t('admin.orders.refundManualHint')}</p>}
          <label className="mt-3 flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-ink" checked={manual} onChange={(e) => setManual(e.target.checked)} />
            {t('admin.orders.refundManual')}
          </label>
          {error && <p role="alert" className="mt-3 rounded-2xl bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={close} className="sm:flex-1">{t('cancel')}</Button>
            <Button variant="danger" onClick={submit} loading={saving} disabled={reason.trim().length < 3} className="sm:flex-1">
              <RotateCcw className="h-4 w-4" /> {t('admin.orders.refundConfirm', { amount: formatPrice(order.totalCents) })}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

/**
 * Bakong allows a fixed number of API requests a day. Shows today's use so staff know when payment checks will slow
 * down (automatic checks pause first; "I've paid" and expiry checks continue until the limit).
 */
function BakongUsage() {
  const { t } = useLocale();
  const [usage, setUsage] = useState<{ used: number; limit: number; autoChecksUntil: number } | null>(null);
  useEffect(() => {
    const load = () => api<{ usage: { used: number; limit: number; autoChecksUntil: number } | null }>('/admin/payments/usage').then((r) => setUsage(r.usage)).catch(() => undefined);
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);
  if (!usage) return null;
  const share = Math.min(1, usage.used / usage.limit);
  const tone = usage.used >= usage.limit ? 'bg-danger' : usage.used >= usage.autoChecksUntil ? 'bg-amber-500' : 'bg-sage';
  return (
    <div className="rounded-2xl bg-white/70 px-4 py-2.5 text-[12px]" title={t('admin.orders.bakongUsageHint')}>
      <p className="flex items-baseline justify-between gap-4">
        <span className="font-medium">{t('admin.orders.bakongUsage')}</span>
        <span className="tabular-nums text-stone">
          <span className="font-semibold text-ink">{usage.used}</span> / {usage.limit}
        </span>
      </p>
      <span className="mt-1.5 block h-1.5 w-44 overflow-hidden rounded-full bg-ink/10">
        <span className={cn('block h-full rounded-full transition-[width] duration-700', tone)} style={{ width: `${share * 100}%` }} />
      </span>
    </div>
  );
}
