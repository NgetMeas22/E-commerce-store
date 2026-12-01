'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { Check, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { Category } from '@/lib/types';
import type { InventoryList, InventoryRow } from '@/lib/admin-types';
import { cn, pluralize } from '@/lib/utils';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Button, Spinner } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Misc';
import {
  BulkBar, ConfirmDialog, DataTable, FilterSelect, PageHeader, Pager, SearchBox, Tabs, Toolbar, useAdminList, useListParams, useSelection,
  type Column,
} from '@/components/admin/AdminKit';

const DEFAULTS = { q: '', stock: 'all', category: '', sort: 'stock', dir: 'asc', page: '1', limit: '50' };

export default function AdminInventoryPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[600px]" />}>
      <AdminInventory />
    </Suspense>
  );
}

function AdminInventory() {
  const [params, set] = useListParams(DEFAULTS);
  const { data, setData, loading, error, reload } = useAdminList<InventoryList>('/admin/inventory', params);
  const [selected, setSelected] = useSelection(data?.variants.map((v) => v.id));
  const [categories, setCategories] = useState<Category[]>([]);
  const [bulk, setBulk] = useState<{ mode: 'set' | 'add'; value: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ categories: Category[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  const saveStock = async (row: InventoryRow, stock: number) => {
    await api(`/admin/inventory/${row.id}`, { method: 'PATCH', body: { stock } });
    setData((d) => (d ? { ...d, variants: d.variants.map((v) => (v.id === row.id ? { ...v, stock } : v)) } : d));
  };

  const runBulk = async () => {
    if (!bulk) return;
    setSaving(true);
    try {
      const r = await api<{ updated: number }>('/admin/inventory/bulk', { method: 'POST', body: { ids: [...selected], mode: bulk.mode, value: Math.trunc(Number(bulk.value)) } });
      toast.success(`Stock updated for ${pluralize(r.updated, 'variant')}`);
      setBulk(null);
      setSelected(new Set());
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<InventoryRow>[] = [
    {
      key: 'product',
      header: 'Product',
      sort: 'product',
      cell: (v) => (
        <Link href={`/admin/products/${v.product.id}`} className="flex items-center gap-3">
          <ProductThumb src={v.image} art={v.product.art} hex={v.colorHex} alt="" sizes="40px" className="h-12 w-10" />
          <span className="min-w-0">
            <span className="block truncate font-medium hover:underline">{v.product.name}</span>
            <span className="flex items-center gap-1.5 text-[12px] text-stone">
              <span className="h-3 w-3 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.15)]" style={{ background: v.colorHex }} />
              {v.color} · {v.size}
              {!v.product.active && <Badge tone="dark" className="ml-1 h-5">Archived</Badge>}
            </span>
          </span>
        </Link>
      ),
    },
    { key: 'category', header: 'Category', className: 'text-stone', cell: (v) => v.product.category },
    { key: 'sku', header: 'SKU', sort: 'sku', className: 'font-mono text-[12px] text-stone', cell: (v) => v.sku },
    { key: 'status', header: 'Status', cell: (v) => (v.stock === 0 ? <Badge tone="sale">Sold out</Badge> : v.stock <= 3 ? <Badge tone="warn">Low</Badge> : <Badge tone="sage">In stock</Badge>) },
    { key: 'stock', header: 'Stock', sort: 'stock', cell: (v) => <StockCell key={v.id} row={v} onSave={saveStock} /> },
  ];

  return (
    <div className="pb-24">
      <PageHeader title="Inventory" description="Stock for every colour and size. Edit a number and press Enter to save." />
      <Tabs
        layoutId="inventory-tabs"
        value={params.stock}
        onChange={(stock) => set({ stock })}
        items={[
          { value: 'all', label: 'All', count: data?.counts.all },
          { value: 'out', label: 'Sold out', count: data?.counts.out },
          { value: 'low', label: 'Low (1–3)', count: data?.counts.low },
          { value: 'in', label: 'In stock', count: data?.counts.in },
        ]}
      />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder="Product, colour or SKU" />
        <FilterSelect label="Category" value={params.category} onChange={(category) => set({ category })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </FilterSelect>
      </Toolbar>
      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label="Inventory"
        columns={columns}
        rows={data?.variants}
        rowKey={(v) => v.id}
        loading={loading}
        sort={params.sort}
        dir={params.dir}
        onSort={(sort, dir) => set({ sort, dir })}
        selected={selected}
        onSelect={setSelected}
        empty={params.q || params.category || params.stock !== 'all' ? 'No variants match these filters.' : 'No products yet.'}
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button size="sm" variant="ghost" onClick={() => setBulk({ mode: 'set', value: '' })}>
          Set stock…
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setBulk({ mode: 'add', value: '' })}>
          <PackagePlus className="h-4 w-4" /> Add / remove…
        </Button>
      </BulkBar>

      <ConfirmDialog
        open={!!bulk}
        title={bulk?.mode === 'set' ? `Set stock for ${pluralize(selected.size, 'variant')}` : `Adjust stock for ${pluralize(selected.size, 'variant')}`}
        body={bulk?.mode === 'set' ? 'Every selected variant will have exactly this many in stock.' : 'Use a negative number to remove stock (never goes below zero).'}
        confirmLabel="Update stock"
        loading={saving}
        onConfirm={runBulk}
        onClose={() => setBulk(null)}
      >
        <input
          autoFocus
          type="number"
          aria-label={bulk?.mode === 'set' ? 'New stock' : 'Amount to add'}
          min={bulk?.mode === 'set' ? 0 : undefined}
          value={bulk?.value ?? ''}
          onChange={(e) => setBulk((b) => (b ? { ...b, value: e.target.value } : b))}
          onKeyDown={(e) => e.key === 'Enter' && bulk?.value !== '' && runBulk()}
          placeholder={bulk?.mode === 'set' ? 'e.g. 12' : 'e.g. 10 or -2'}
          className="mt-4 h-12 w-full rounded-2xl border border-ink/10 bg-white px-4 text-[16px] outline-none focus:border-ink/40"
        />
      </ConfirmDialog>
    </div>
  );
}

/** Inline stock editor: Enter or blur saves, Escape reverts. */
function StockCell({ row, onSave }: { row: InventoryRow; onSave: (row: InventoryRow, stock: number) => Promise<void> }) {
  const [value, setValue] = useState(String(row.stock));
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const dirty = value !== String(row.stock);
  useEffect(() => setValue(String(row.stock)), [row.stock]);

  const commit = async () => {
    const n = Number(value);
    if (!dirty) return;
    if (value === '' || !Number.isInteger(n) || n < 0) {
      toast.error('Stock must be a whole number, 0 or more');
      setValue(String(row.stock));
      return;
    }
    setState('saving');
    try {
      await onSave(row, n);
      setState('saved');
    } catch (e) {
      toast.error(errorMessage(e));
      setValue(String(row.stock));
      setState('idle');
    }
  };

  return (
    <span className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <input
        type="number"
        min={0}
        aria-label={`Stock for ${row.product.name}, ${row.color}, ${row.size}`}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setState('idle');
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setValue(String(row.stock));
        }}
        className={cn(
          'h-9 w-20 rounded-xl bg-white/80 px-3 tabular-nums outline-none focus:ring-2 focus:ring-ink/20',
          dirty && 'ring-2 ring-amber-300',
          row.stock === 0 && !dirty && 'text-danger',
        )}
      />
      <span className="w-4">{state === 'saving' ? <Spinner className="h-4 w-4" /> : state === 'saved' ? <Check className="h-4 w-4 text-success" /> : null}</span>
    </span>
  );
}
