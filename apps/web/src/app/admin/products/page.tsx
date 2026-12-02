'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Eye, Plus, Sparkles, Star, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { can, type Category } from '@/lib/types';
import { useAuth } from '@/components/providers/AuthProvider';
import type { AdminProductList, AdminProductRow } from '@/lib/admin-types';
import { formatPrice, pluralize } from '@/lib/utils';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Misc';
import {
  BulkBar, ConfirmDialog, DataTable, FilterSelect, PageHeader, Pager, SearchBox, Tabs, Toolbar, shortDate, useAdminList, useListParams, useSelection,
  type Column,
} from '@/components/admin/AdminKit';

const DEFAULTS = { q: '', status: 'all', category: '', stock: 'all', sort: 'created', dir: 'desc', page: '1', limit: '20' };
type BulkAction = 'activate' | 'archive' | 'feature' | 'unfeature' | 'delete';

export default function AdminProductsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[600px]" />}>
      <AdminProducts />
    </Suspense>
  );
}

function AdminProducts() {
  const router = useRouter();
  const [params, set] = useListParams(DEFAULTS);
  const { data, loading, error, reload } = useAdminList<AdminProductList>('/admin/products', params);
  const [selected, setSelected] = useSelection(data?.products.map((p) => p.id));
  const [categories, setCategories] = useState<Category[]>([]);
  const [busy, setBusy] = useState<BulkAction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canEdit = can(useAuth().user, 'products:write');

  useEffect(() => {
    api<{ categories: Category[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  const runBulk = async (action: BulkAction) => {
    setBusy(action);
    try {
      const r = await api<{ updated?: number; archived?: number; deleted?: number }>('/admin/products/bulk', { method: 'POST', body: { ids: [...selected], action } });
      if (action === 'delete') {
        toast.success([r.deleted && `${pluralize(r.deleted, 'product')} deleted`, r.archived && `${pluralize(r.archived, 'product')} with orders archived`].filter(Boolean).join(' · ') || 'Nothing changed');
      } else toast.success(`${pluralize(r.updated ?? 0, 'product')} updated`);
      setSelected(new Set());
      setConfirmDelete(false);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<AdminProductRow>[] = [
    {
      key: 'product',
      header: 'Product',
      sort: 'name',
      cell: (p) => (
        <Link href={`/admin/products/${p.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-3">
          <ProductThumb src={p.image} art={p.art} hex={p.colorHex} alt="" sizes="48px" className="h-14 w-12" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-medium hover:underline">
              <span className="truncate">{p.name}</span>
              {p.featured && <Star className="h-3.5 w-3.5 shrink-0 fill-ink" aria-label="Featured" />}
            </span>
            <span className="block text-[12px] text-stone">
              {pluralize(p.colorsCount, 'colour')} · {pluralize(p.variantsCount, 'variant')} · {p.imageCount ? pluralize(p.imageCount, 'photo') : 'no photos'}
            </span>
          </span>
        </Link>
      ),
    },
    { key: 'category', header: 'Category', cell: (p) => p.category.name },
    {
      key: 'price',
      header: 'Price',
      sort: 'price',
      cell: (p) => (
        <span className="tabular-nums">
          {formatPrice(p.priceCents)}
          {p.compareAtCents && <span className="ml-1.5 text-[12px] text-stone line-through">{formatPrice(p.compareAtCents)}</span>}
        </span>
      ),
    },
    {
      key: 'stock',
      header: 'Stock',
      sort: 'stock',
      cell: (p) => (
        <span className="tabular-nums">
          <span className={p.totalStock === 0 ? 'font-semibold text-danger' : ''}>{p.totalStock}</span>
          {p.lowVariants > 0 && p.totalStock > 0 && <span className="ml-1.5 text-[12px] text-danger">{p.lowVariants} low</span>}
        </span>
      ),
    },
    { key: 'status', header: 'Status', cell: (p) => (p.active ? <Badge tone="sage">Active</Badge> : <Badge tone="dark">Archived</Badge>) },
    { key: 'updated', header: 'Updated', sort: 'updated', className: 'text-stone whitespace-nowrap', cell: (p) => shortDate(p.updatedAt) },
    {
      key: 'view',
      header: <span className="sr-only">View in store</span>,
      className: 'w-10',
      cell: (p) =>
        p.active && (
          <Link href={`/product/${p.slug}`} target="_blank" onClick={(e) => e.stopPropagation()} aria-label={`View ${p.name} in the store`} className="flex h-8 w-8 items-center justify-center rounded-full text-stone hover:bg-white hover:text-ink">
            <Eye className="h-4 w-4" />
          </Link>
        ),
    },
  ];

  return (
    <div className="pb-24">
      <PageHeader
        title="Products"
        description="Everything in your catalogue. Add real photos and let AI write the listing for you."
        actions={
          canEdit && (
          <>
            <ButtonLink href="/admin/products/new" variant="outline">
              <Plus className="h-4 w-4" /> New product
            </ButtonLink>
            <ButtonLink href="/admin/products/new?ai=1">
              <Sparkles className="h-4 w-4" /> Add with AI
            </ButtonLink>
          </>
          )
        }
      />

      <Tabs
        layoutId="product-tabs"
        value={params.status}
        onChange={(status) => set({ status })}
        items={[
          { value: 'all', label: 'All', count: data?.counts.all },
          { value: 'active', label: 'Active', count: data?.counts.active },
          { value: 'archived', label: 'Archived', count: data?.counts.archived },
        ]}
      />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder="Search name or SKU" />
        <FilterSelect label="Category" value={params.category} onChange={(category) => set({ category })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Stock" value={params.stock} onChange={(stock) => set({ stock })}>
          <option value="all">Any stock</option>
          <option value="low">Low stock (≤ 3)</option>
          <option value="out">Sold out</option>
        </FilterSelect>
      </Toolbar>

      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label="Products"
        columns={columns}
        rows={data?.products}
        rowKey={(p) => p.id}
        loading={loading}
        busyIds={busy ? selected : undefined}
        sort={params.sort}
        dir={params.dir}
        onSort={(sort, dir) => set({ sort, dir })}
        selected={canEdit ? selected : undefined}
        onSelect={canEdit ? setSelected : undefined}
        onRowClick={(p) => router.push(`/admin/products/${p.id}`)}
        empty={
          params.q || params.category || params.stock !== 'all' ? (
            'No products match these filters.'
          ) : (
            <span>
              No products yet.{' '}
              <Link href="/admin/products/new?ai=1" className="font-medium text-ink underline">
                Add one with AI
              </Link>
            </span>
          )
        }
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button size="sm" variant="ghost" loading={busy === 'activate'} onClick={() => runBulk('activate')}>
          <Undo2 className="h-4 w-4" /> Activate
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'archive'} onClick={() => runBulk('archive')}>
          <Archive className="h-4 w-4" /> Archive
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'feature'} onClick={() => runBulk('feature')}>
          <Star className="h-4 w-4" /> Feature
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'unfeature'} onClick={() => runBulk('unfeature')}>
          Unfeature
        </Button>
        <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 className="h-4 w-4" /> Delete
        </Button>
      </BulkBar>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${pluralize(selected.size, 'product')}?`}
        body="Products that appear in past orders are archived instead, so order history stays intact. This can't be undone for the rest."
        confirmLabel="Delete"
        tone="danger"
        loading={busy === 'delete'}
        onConfirm={() => runBulk('delete')}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
