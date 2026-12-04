'use client';

import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, PackageCheck, Truck, XCircle } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { Order, OrderStatus } from '@/lib/types';
import type { AdminOrderList } from '@/lib/admin-types';
import { formatPrice } from '@/lib/utils';
import { StatusPill, statusLabel } from '@/components/account/StatusPill';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Overlay';
import { Skeleton } from '@/components/ui/Misc';
import { useLocale } from '@/components/providers/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n';
import {
  BulkBar, ConfirmDialog, DataTable, DateRange, FilterSelect, PageHeader, Pager, SearchBox, Tabs, Toolbar, dateLocale, plural, shortDate, useAdminList, useListParams, useSelection,
  type Column,
} from '@/components/admin/AdminKit';

const STATUSES: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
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
      const r = await api<{ updated: number }>('/admin/orders/bulk', { method: 'POST', body: { ids: [...selected], status } });
      toast.success(t('admin.orders.marked', { number: plural(t, r.updated, 'admin.count.ordersOne', 'admin.count.orders'), status: statusLabel(status, t).toLowerCase() }));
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
    { key: 'payment', header: t('admin.word.payment'), className: 'text-stone whitespace-nowrap', cell: (o) => (o.payment.last4 ? `${o.payment.brand} •• ${o.payment.last4}` : '—') },
    { key: 'status', header: t('admin.word.status'), cell: (o) => <StatusPill status={o.status} /> },
    {
      key: 'update',
      header: t('admin.orders.update'),
      cell: (o) => (
        <select
          aria-label={t('admin.orders.updateStatusOf', { number: o.number })}
          value={o.status}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setStatus(o, e.target.value as OrderStatus)}
          className="h-9 rounded-full border border-ink/10 bg-white px-3 text-[13px] outline-none"
        >
          {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, t)}</option>)}
        </select>
      ),
    },
  ];

  const total = data ? Object.values(data.counts).reduce((s, n) => s + n, 0) : undefined;

  return (
    <div className="pb-24">
      <PageHeader title={t('admin.orders.title')} description={t('admin.orders.description')} />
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
        <Button size="sm" variant="ghost" loading={busy === 'PAID'} onClick={() => bulk('PAID')}>
          <CheckCircle2 className="h-4 w-4" /> {t('confirm')}
        </Button>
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

      <OrderDrawer order={open} onClose={() => setOpen(null)} onStatus={setStatus} />
    </div>
  );
}

const SUMS: { key: TranslationKey; field: 'subtotalCents' | 'shippingCents' | 'taxCents' }[] = [
  { key: 'subtotal', field: 'subtotalCents' },
  { key: 'shipping', field: 'shippingCents' },
  { key: 'admin.orders.tax', field: 'taxCents' },
];

function OrderDrawer({ order, onClose, onStatus }: { order: Order | null; onClose: () => void; onStatus: (o: Order, s: OrderStatus) => void }) {
  const { t, locale } = useLocale();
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
            {order.status === 'PENDING' && <Button className="flex-1" onClick={() => onStatus(order, 'PAID')}><CheckCircle2 className="h-4 w-4" /> {t('confirm')}</Button>}
            {['PENDING', 'PAID'].includes(order.status) && <Button variant="outline" onClick={() => onStatus(order, 'CANCELLED')}>{t('admin.orders.cancelOrder')}</Button>}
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
              <p>{order.payment.last4 ? `${order.payment.brand} •• ${order.payment.last4}` : '—'}</p>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}
