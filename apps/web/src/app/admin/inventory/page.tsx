'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { Check, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Category } from '@/lib/types';
import type { InventoryList, InventoryRow } from '@/lib/admin-types';
import { cn } from '@/lib/utils';
import { categoryName } from '@/lib/i18n';
import { useLocale, useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Button, Spinner } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Misc';
import {
  BulkBar, ConfirmDialog, DataTable, FilterSelect, PageHeader, Pager, SearchBox, Tabs, Toolbar, categoryLabel, plural, useAdminList, useListParams, useSelection,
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
  const { t } = useLocale();
  const variants = (n: number) => plural(t, n, 'admin.count.variantsOne', 'admin.count.variants');
  const [params, set] = useListParams(DEFAULTS);
  const { data, setData, loading, error, reload } = useAdminList<InventoryList>('/admin/inventory', params);
  const [selected, setSelected] = useSelection(data?.variants.map((v) => v.id));
  const [categories, setCategories] = useState<Category[]>([]);
  const [bulk, setBulk] = useState<{ mode: 'set' | 'add'; value: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ categories: Category[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  const setRowStock = (id: string, stock: number) =>
    setData((d) => (d ? { ...d, variants: d.variants.map((v) => (v.id === id ? { ...v, stock } : v)) } : d));

  /** `from` is the number shown: if units sold or were reserved since, nothing is saved and the row shows the new number. */
  const saveStock = async (row: InventoryRow, stock: number) => {
    try {
      await api(`/admin/inventory/${row.id}`, { method: 'PATCH', body: { stock, from: row.stock } });
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'STOCK_CHANGED')) throw e;
      const now = Number((e.details as { stock?: number }).stock ?? row.stock);
      setRowStock(row.id, now);
      throw new Error(t('admin.stockChanged', { variant: `${row.color} / ${row.size}`, now }));
    }
    setRowStock(row.id, stock);
  };

  const runBulk = async () => {
    if (!bulk) return;
    setSaving(true);
    try {
      const r = await api<{ updated: number }>('/admin/inventory/bulk', { method: 'POST', body: { ids: [...selected], mode: bulk.mode, value: Math.trunc(Number(bulk.value)) } });
      toast.success(t('admin.inventory.updatedFor', { variants: variants(r.updated) }));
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
      header: t('admin.word.product'),
      sort: 'product',
      cell: (v) => (
        <Link href={`/admin/products/${v.product.id}`} className="flex items-center gap-3">
          <ProductThumb src={v.image} art={v.product.art} hex={v.colorHex} alt="" sizes="40px" className="h-12 w-10" />
          <span className="min-w-0">
            <span className="block truncate font-medium hover:underline">{v.product.name}</span>
            <span className="flex items-center gap-1.5 text-[12px] text-stone">
              <span className="h-3 w-3 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.15)]" style={{ background: v.colorHex }} />
              {v.color} · {v.size}
              {!v.product.active && <Badge tone="dark" className="ml-1 h-5">{t('admin.word.archived')}</Badge>}
            </span>
          </span>
        </Link>
      ),
    },
    { key: 'category', header: t('admin.word.category'), className: 'text-stone whitespace-nowrap', cell: (v) => categoryLabel(t, v.product.category) },
    { key: 'sku', header: t('admin.inventory.sku'), sort: 'sku', className: 'font-mono text-[12px] text-stone', cell: (v) => v.sku },
    {
      key: 'status',
      header: t('admin.word.status'),
      className: 'whitespace-nowrap',
      cell: (v) => (v.stock === 0 ? <Badge tone="sale">{t('soldOut')}</Badge> : v.stock <= 3 ? <Badge tone="warn">{t('admin.word.low')}</Badge> : <Badge tone="sage">{t('admin.word.inStock')}</Badge>),
    },
    { key: 'stock', header: t('stock'), sort: 'stock', cell: (v) => <StockCell key={v.id} row={v} onSave={saveStock} /> },
  ];

  return (
    <div className="pb-24">
      <PageHeader title={t('admin.inventory.title')} description={t('admin.inventory.description')} />
      <Tabs
        layoutId="inventory-tabs"
        value={params.stock}
        onChange={(stock) => set({ stock })}
        items={[
          { value: 'all', label: t('admin.word.all'), count: data?.counts.all },
          { value: 'out', label: t('soldOut'), count: data?.counts.out },
          { value: 'low', label: t('admin.inventory.lowRange'), count: data?.counts.low },
          { value: 'in', label: t('admin.word.inStock'), count: data?.counts.in },
        ]}
      />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder={t('admin.inventory.search')} />
        <FilterSelect label={t('admin.word.category')} value={params.category} onChange={(category) => set({ category })}>
          <option value="">{t('admin.word.allCategories')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryName(t, c.slug, c.name)}
            </option>
          ))}
        </FilterSelect>
      </Toolbar>
      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label={t('admin.inventory.title')}
        columns={columns}
        rows={data?.variants}
        rowKey={(v) => v.id}
        loading={loading}
        sort={params.sort}
        dir={params.dir}
        onSort={(sort, dir) => set({ sort, dir })}
        selected={selected}
        onSelect={setSelected}
        empty={t(params.q || params.category || params.stock !== 'all' ? 'admin.inventory.noMatch' : 'admin.word.noProductsYet')}
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button size="sm" variant="ghost" onClick={() => setBulk({ mode: 'set', value: '' })}>
          {t('admin.inventory.setStock')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setBulk({ mode: 'add', value: '' })}>
          <PackagePlus className="h-4 w-4" /> {t('admin.inventory.addRemove')}
        </Button>
      </BulkBar>

      <ConfirmDialog
        open={!!bulk}
        title={t(bulk?.mode === 'set' ? 'admin.inventory.setTitle' : 'admin.inventory.adjustTitle', { variants: variants(selected.size) })}
        body={t(bulk?.mode === 'set' ? 'admin.inventory.setBody' : 'admin.inventory.adjustBody')}
        confirmLabel={t('admin.inventory.update')}
        loading={saving}
        onConfirm={runBulk}
        onClose={() => setBulk(null)}
      >
        <input
          autoFocus
          type="number"
          aria-label={t(bulk?.mode === 'set' ? 'admin.inventory.newStock' : 'admin.inventory.amount')}
          min={bulk?.mode === 'set' ? 0 : undefined}
          value={bulk?.value ?? ''}
          onChange={(e) => setBulk((b) => (b ? { ...b, value: e.target.value } : b))}
          onKeyDown={(e) => e.key === 'Enter' && bulk?.value !== '' && runBulk()}
          placeholder={t(bulk?.mode === 'set' ? 'admin.inventory.setPlaceholder' : 'admin.inventory.adjustPlaceholder')}
          className="mt-4 h-12 w-full rounded-2xl border border-ink/10 bg-white px-4 text-[16px] outline-none focus:border-ink/40"
        />
      </ConfirmDialog>
    </div>
  );
}

/** Inline stock editor: Enter or blur saves, Escape reverts. */
function StockCell({ row, onSave }: { row: InventoryRow; onSave: (row: InventoryRow, stock: number) => Promise<void> }) {
  const t = useT();
  const [value, setValue] = useState(String(row.stock));
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const dirty = value !== String(row.stock);
  useEffect(() => setValue(String(row.stock)), [row.stock]);

  const commit = async () => {
    const n = Number(value);
    if (!dirty) return;
    if (value === '' || !Number.isInteger(n) || n < 0) {
      toast.error(t('admin.inventory.wholeNumber'));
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
        aria-label={t('admin.inventory.stockFor', { name: row.product.name, color: row.color, size: row.size })}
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
