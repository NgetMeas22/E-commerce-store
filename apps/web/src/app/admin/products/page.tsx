'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Eye, Layers, Plus, Sparkles, Star, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { can, type Category } from '@/lib/types';
import { categoryName } from '@/lib/i18n';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import type { AdminProductList, AdminProductRow } from '@/lib/admin-types';
import { formatPrice } from '@/lib/utils';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Misc';
import {
  BulkBar, ConfirmDialog, DataTable, FilterSelect, PageHeader, Pager, SearchBox, Tabs, Toolbar, plural, shortDate, useAdminList, useListParams, useSelection,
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
  const { t, locale } = useLocale();
  const [params, set] = useListParams(DEFAULTS);
  const { data, loading, error, reload } = useAdminList<AdminProductList>('/admin/products', params);
  const [selected, setSelected] = useSelection(data?.products.map((p) => p.id));
  const [categories, setCategories] = useState<Category[]>([]);
  const [busy, setBusy] = useState<BulkAction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canEdit = can(useAuth().user, 'products:write');
  const products = (n: number) => plural(t, n, 'admin.count.productsOne', 'admin.count.products');

  useEffect(() => {
    api<{ categories: Category[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  const runBulk = async (action: BulkAction) => {
    setBusy(action);
    try {
      const r = await api<{ updated?: number; archived?: number; deleted?: number }>('/admin/products/bulk', { method: 'POST', body: { ids: [...selected], action } });
      if (action === 'delete') {
        toast.success(
          [r.deleted && t('admin.products.deleted', { products: products(r.deleted) }), r.archived && t('admin.products.archivedInstead', { products: products(r.archived) })]
            .filter(Boolean)
            .join(' · ') || t('admin.products.nothingChanged'),
        );
      } else toast.success(t('admin.products.updatedCount', { products: products(r.updated ?? 0) }));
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
      header: t('admin.word.product'),
      sort: 'name',
      cell: (p) => (
        <Link href={`/admin/products/${p.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-3">
          <ProductThumb src={p.image} art={p.art} hex={p.colorHex} alt="" sizes="48px" className="h-14 w-12" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-medium hover:underline">
              <span className="truncate">{p.name}</span>
              {p.featured && <Star className="h-3.5 w-3.5 shrink-0 fill-ink" aria-label={t('admin.word.featured')} />}
            </span>
            <span className="block text-[12px] text-stone">
              {plural(t, p.colorsCount, 'admin.count.coloursOne', 'admin.count.colours')} · {plural(t, p.variantsCount, 'admin.count.variantsOne', 'admin.count.variants')} ·{' '}
              {p.imageCount ? plural(t, p.imageCount, 'admin.count.photosOne', 'admin.count.photos') : t('admin.products.noPhotos')}
            </span>
          </span>
        </Link>
      ),
    },
    { key: 'category', header: t('admin.word.category'), className: 'whitespace-nowrap', cell: (p) => categoryName(t, p.category.slug, p.category.name) },
    {
      key: 'price',
      header: t('price'),
      sort: 'price',
      cell: (p) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatPrice(p.priceCents)}
          {p.compareAtCents && <span className="ml-1.5 text-[12px] text-stone line-through">{formatPrice(p.compareAtCents)}</span>}
        </span>
      ),
    },
    {
      key: 'stock',
      header: t('stock'),
      sort: 'stock',
      cell: (p) => (
        <span className="whitespace-nowrap tabular-nums">
          <span className={p.totalStock === 0 ? 'font-semibold text-danger' : ''}>{p.totalStock}</span>
          {p.lowVariants > 0 && p.totalStock > 0 && <span className="ml-1.5 text-[12px] text-danger">{t('admin.products.lowCount', { count: p.lowVariants })}</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('admin.word.status'),
      cell: (p) => (p.active ? <Badge tone="sage">{t('admin.word.active')}</Badge> : <Badge tone="dark">{t('admin.word.archived')}</Badge>),
    },
    { key: 'updated', header: t('admin.products.updated'), sort: 'updated', className: 'text-stone whitespace-nowrap', cell: (p) => shortDate(p.updatedAt, locale) },
    {
      key: 'view',
      header: <span className="sr-only">{t('admin.products.viewInStore')}</span>,
      className: 'w-10',
      cell: (p) =>
        p.active && (
          <Link
            href={`/product/${p.slug}`}
            target="_blank"
            onClick={(e) => e.stopPropagation()}
            aria-label={t('admin.products.viewNamed', { name: p.name })}
            className="flex h-8 w-8 items-center justify-center rounded-full text-stone hover:bg-white hover:text-ink"
          >
            <Eye className="h-4 w-4" />
          </Link>
        ),
    },
  ];

  return (
    <div className="pb-24">
      <PageHeader
        title={t('admin.products.title')}
        description={t('admin.products.description')}
        actions={
          canEdit && (
            <div className="flex flex-col gap-1.5 sm:items-end">
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <ButtonLink href="/admin/products/new" variant="outline">
                  <Plus className="h-4 w-4" /> {t('admin.products.new')}
                </ButtonLink>
                <ButtonLink href="/admin/looks/new" variant="outline" aria-describedby="new-outfit-hint" title={t('admin.products.newOutfitHint')}>
                  <Layers className="h-4 w-4" /> {t('admin.products.newOutfit')}
                </ButtonLink>
                <ButtonLink href="/admin/products/new?ai=1">
                  <Sparkles className="h-4 w-4" /> {t('admin.products.addWithAi')}
                </ButtonLink>
              </div>
              <p id="new-outfit-hint" className="flex max-w-sm items-start gap-1.5 px-1 text-[12px] leading-snug text-stone sm:text-right">
                <Layers className="mt-0.5 h-3 w-3 shrink-0 sm:hidden" aria-hidden />
                <span>
                  <span className="font-medium text-ink-soft">{t('admin.products.newOutfit')}:</span> {t('admin.products.newOutfitHint')}
                </span>
              </p>
            </div>
          )
        }
      />

      <Tabs
        layoutId="product-tabs"
        value={params.status}
        onChange={(status) => set({ status })}
        items={[
          { value: 'all', label: t('admin.word.all'), count: data?.counts.all },
          { value: 'active', label: t('admin.word.active'), count: data?.counts.active },
          { value: 'archived', label: t('admin.word.archived'), count: data?.counts.archived },
        ]}
      />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder={t('admin.products.search')} />
        <FilterSelect label={t('admin.word.category')} value={params.category} onChange={(category) => set({ category })}>
          <option value="">{t('admin.word.allCategories')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryName(t, c.slug, c.name)}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label={t('stock')} value={params.stock} onChange={(stock) => set({ stock })}>
          <option value="all">{t('admin.products.anyStock')}</option>
          <option value="low">{t('admin.products.lowStockFilter')}</option>
          <option value="out">{t('soldOut')}</option>
        </FilterSelect>
      </Toolbar>

      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label={t('admin.products.title')}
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
            t('admin.products.noMatch')
          ) : (
            <span>
              {t('admin.word.noProductsYet')}{' '}
              <Link href="/admin/products/new?ai=1" className="font-medium text-ink underline">
                {t('admin.products.addOneWithAi')}
              </Link>
            </span>
          )
        }
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button size="sm" variant="ghost" loading={busy === 'activate'} onClick={() => runBulk('activate')}>
          <Undo2 className="h-4 w-4" /> {t('admin.products.activate')}
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'archive'} onClick={() => runBulk('archive')}>
          <Archive className="h-4 w-4" /> {t('admin.products.archive')}
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'feature'} onClick={() => runBulk('feature')}>
          <Star className="h-4 w-4" /> {t('admin.products.feature')}
        </Button>
        <Button size="sm" variant="ghost" loading={busy === 'unfeature'} onClick={() => runBulk('unfeature')}>
          {t('admin.products.unfeature')}
        </Button>
        <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 className="h-4 w-4" /> {t('delete')}
        </Button>
      </BulkBar>

      <ConfirmDialog
        open={confirmDelete}
        title={t('admin.products.confirmDelete', { products: products(selected.size) })}
        body={t('admin.products.confirmDeleteBody')}
        confirmLabel={t('delete')}
        tone="danger"
        loading={busy === 'delete'}
        onConfirm={() => runBulk('delete')}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
