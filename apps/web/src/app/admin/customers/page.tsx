'use client';

import { Suspense } from 'react';
import { useRouter } from 'next/navigation';
import type { AdminCustomerList, AdminCustomerRow } from '@/lib/admin-types';
import { formatPrice } from '@/lib/utils';
import type { Role } from '@/lib/types';
import { Badge, Skeleton } from '@/components/ui/Misc';
import { useLocale } from '@/components/providers/LocaleProvider';
import { DataTable, FilterSelect, PageHeader, Pager, SearchBox, Toolbar, initials, roleLabel, shortDate, useAdminList, useListParams, type Column } from '@/components/admin/AdminKit';

const ROLE_FILTERS: Role[] = ['CUSTOMER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'];

const DEFAULTS = { q: '', role: 'all', sort: 'created', dir: 'desc', page: '1', limit: '20' };

export default function AdminCustomersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[600px]" />}>
      <AdminCustomers />
    </Suspense>
  );
}

function AdminCustomers() {
  const router = useRouter();
  const { t, locale } = useLocale();
  const [params, set] = useListParams(DEFAULTS);
  const { data, loading, error } = useAdminList<AdminCustomerList>('/admin/customers', params);

  const columns: Column<AdminCustomerRow>[] = [
    {
      key: 'name',
      header: t('admin.word.customer'),
      sort: 'name',
      cell: (c) => (
        <span className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sand text-[13px] font-semibold">{initials(c.name)}</span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{c.name}</span>
            <span className="block truncate text-[12px] text-stone">{c.email}</span>
          </span>
        </span>
      ),
    },
    { key: 'role', header: t('admin.role.label'), className: 'whitespace-nowrap', cell: (c) => <Badge tone={c.role === 'CUSTOMER' ? 'light' : 'dark'}>{roleLabel(t, c.role)}</Badge> },
    { key: 'orders', header: t('admin.word.orders'), sort: 'orders', className: 'tabular-nums', cell: (c) => c.orders },
    { key: 'spent', header: t('admin.word.totalSpent'), sort: 'spent', className: 'tabular-nums font-medium', cell: (c) => formatPrice(c.spentCents) },
    { key: 'last', header: t('admin.customers.lastOrder'), sort: 'lastOrder', className: 'text-stone whitespace-nowrap', cell: (c) => (c.lastOrderAt ? shortDate(c.lastOrderAt, locale) : '—') },
    { key: 'joined', header: t('admin.customers.joined'), sort: 'created', className: 'text-stone whitespace-nowrap', cell: (c) => shortDate(c.createdAt, locale) },
  ];

  return (
    <div className="pb-10">
      <PageHeader title={t('admin.customers.title')} description={t('admin.customers.description')} />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder={t('admin.customers.search')} />
        <FilterSelect label={t('admin.role.label')} value={params.role} onChange={(role) => set({ role })}>
          <option value="all">{t('admin.customers.allAccounts')}</option>
          {ROLE_FILTERS.map((r) => (
            <option key={r} value={r}>
              {t(`admin.customers.filter.${r}`)}
            </option>
          ))}
        </FilterSelect>
      </Toolbar>
      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label={t('admin.customers.title')}
        columns={columns}
        rows={data?.customers}
        rowKey={(c) => c.id}
        loading={loading}
        sort={params.sort}
        dir={params.dir}
        onSort={(sort, dir) => set({ sort, dir })}
        onRowClick={(c) => router.push(`/admin/customers/${c.id}`)}
        empty={t(params.q ? 'admin.customers.noMatch' : 'admin.customers.none')}
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />
    </div>
  );
}
