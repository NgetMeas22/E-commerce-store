'use client';

import { Suspense } from 'react';
import { useRouter } from 'next/navigation';
import type { AdminCustomerList, AdminCustomerRow } from '@/lib/admin-types';
import { formatPrice } from '@/lib/utils';
import { ROLE_LABEL } from '@/lib/types';
import { Badge, Skeleton } from '@/components/ui/Misc';
import { DataTable, FilterSelect, PageHeader, Pager, SearchBox, Toolbar, initials, shortDate, useAdminList, useListParams, type Column } from '@/components/admin/AdminKit';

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
  const [params, set] = useListParams(DEFAULTS);
  const { data, loading, error } = useAdminList<AdminCustomerList>('/admin/customers', params);

  const columns: Column<AdminCustomerRow>[] = [
    {
      key: 'name',
      header: 'Customer',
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
    { key: 'role', header: 'Role', cell: (c) => <Badge tone={c.role === 'CUSTOMER' ? 'light' : 'dark'}>{ROLE_LABEL[c.role]}</Badge> },
    { key: 'orders', header: 'Orders', sort: 'orders', className: 'tabular-nums', cell: (c) => c.orders },
    { key: 'spent', header: 'Total spent', sort: 'spent', className: 'tabular-nums font-medium', cell: (c) => formatPrice(c.spentCents) },
    { key: 'last', header: 'Last order', sort: 'lastOrder', className: 'text-stone whitespace-nowrap', cell: (c) => (c.lastOrderAt ? shortDate(c.lastOrderAt) : '—') },
    { key: 'joined', header: 'Joined', sort: 'created', className: 'text-stone whitespace-nowrap', cell: (c) => shortDate(c.createdAt) },
  ];

  return (
    <div className="pb-10">
      <PageHeader title="Customers" description="Everyone with an account, with what they've ordered and spent." />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder="Search name or email" />
        <FilterSelect label="Role" value={params.role} onChange={(role) => set({ role })}>
          <option value="all">All accounts</option>
          <option value="CUSTOMER">Customers</option>
          <option value="STAFF">Staff</option>
          <option value="ADMIN">Admins</option>
          <option value="SUPER_ADMIN">Super admins</option>
        </FilterSelect>
      </Toolbar>
      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label="Customers"
        columns={columns}
        rows={data?.customers}
        rowKey={(c) => c.id}
        loading={loading}
        sort={params.sort}
        dir={params.dir}
        onSort={(sort, dir) => set({ sort, dir })}
        onRowClick={(c) => router.push(`/admin/customers/${c.id}`)}
        empty={params.q ? 'No customers match this search.' : 'No customers yet.'}
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />
    </div>
  );
}
