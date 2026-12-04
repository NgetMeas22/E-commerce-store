'use client';

import { useEffect, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { Category, ProductListItem } from '@/lib/types';
import { categoryName } from '@/lib/i18n';
import { pickImage } from '@/lib/media';
import { cn, formatPrice } from '@/lib/utils';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Modal } from '@/components/ui/Overlay';
import { Skeleton } from '@/components/ui/Misc';

/**
 * Search the catalogue and pick a product for an outfit piece. Only products on sale are offered;
 * ones already in the outfit are shown but can't be picked twice.
 */
export function LookProductPicker({
  open,
  onClose,
  onPick,
  categories,
  usedIds,
  initialQuery = '',
  title,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (product: ProductListItem) => void;
  categories: Category[];
  usedIds: Set<string>;
  initialQuery?: string;
  title: string;
}) {
  const t = useT();
  const [q, setQ] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState('');
  const [products, setProducts] = useState<ProductListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Each time it opens: start from the suggested search.
  useEffect(() => {
    if (!open) return;
    setQ(initialQuery);
    setQuery(initialQuery);
    setCategory('');
  }, [open, initialQuery]);

  // Search after a short pause in typing.
  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setProducts(null);
    api<{ products: ProductListItem[] }>('/products', { params: { q: query || undefined, category: category || undefined, limit: 24 } })
      .then((r) => {
        if (!alive) return;
        setProducts(r.products);
        setError(null);
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [open, query, category]);

  return (
    <Modal open={open} onClose={onClose} label={title} className="max-w-2xl p-5 sm:p-7">
      <h3 className="pr-12 text-xl font-semibold tracking-tight">{title}</h3>
      <label className="mt-4 flex h-11 items-center gap-2 rounded-full bg-white/80 px-4 focus-within:ring-2 focus-within:ring-ink/15">
        <Search className="h-4 w-4 shrink-0 text-stone" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('looks.picker.search')}
          aria-label={t('looks.picker.search')}
          className="w-full min-w-0 bg-transparent text-[14px] outline-none"
        />
        {q && (
          <button type="button" onClick={() => setQ('')} aria-label={t('looks.picker.clear')} className="rounded-full p-1 text-stone hover:text-ink">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </label>

      <div className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {[{ slug: '', name: t('looks.picker.all') }, ...categories.map((c) => ({ slug: c.slug, name: categoryName(t, c.slug, c.name) }))].map((c) => (
          <button
            key={c.slug || 'all'}
            type="button"
            onClick={() => setCategory(c.slug)}
            aria-pressed={category === c.slug}
            className={cn('h-8 shrink-0 rounded-full px-3.5 text-[12px] font-medium transition', category === c.slug ? 'bg-ink text-paper' : 'bg-white/70 hover:bg-white')}
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className="mt-3 min-h-[240px]">
        {error ? (
          <p className="py-12 text-center text-[14px] text-danger">{error}</p>
        ) : !products ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[76px]" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <p className="py-12 text-center text-[14px] text-stone">{t('looks.picker.empty')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3">
            {products.map((p) => {
              const used = usedIds.has(p.id);
              const colour = p.colors.find((c) => c.inStock) ?? p.colors[0];
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={used}
                    onClick={() => onPick(p)}
                    className="group flex w-full items-center gap-3 rounded-2xl bg-white/70 p-2 text-left transition hover:bg-white hover:shadow-[0_12px_28px_-20px_rgba(30,26,20,.5)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ProductThumb src={pickImage(p.images, colour?.name)} art={p.art} hex={colour?.hex ?? '#CCCCCC'} alt="" sizes="56px" className="h-14 w-12 transition-transform duration-300 group-hover:scale-105" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{p.name}</span>
                      <span className="block truncate text-[12px] text-stone">
                        {categoryName(t, p.category.slug, p.category.name)} · {formatPrice(p.priceCents, { compact: true })}
                      </span>
                      {used && (
                        <span className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-sage-deep">
                          <Check className="h-3 w-3" /> {t('looks.picker.inOutfit')}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
