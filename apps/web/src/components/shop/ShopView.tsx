'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, LayoutGrid, SlidersHorizontal, X, Rows3 } from 'lucide-react';
import type { Category, Facets, Pagination, ProductListItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ProductCard } from '@/components/product/ProductCard';
import { Rack, toRackEntries } from '@/components/rack/Rack';
import { Drawer } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { EmptyState, SplitText } from '@/components/ui/Misc';
import { Filters } from './Filters';
import { PRICE_RANGES, SORTS, useShopParams } from './useShopParams';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryName } from '@/lib/i18n';
import { countLabel, familyLabel, priceLabel, sizeLabel, sortLabel } from './labels';

type Props = {
  title: string;
  subtitle?: string | null;
  activeCategory?: string;
  categories: Category[];
  products: ProductListItem[];
  pagination: Pagination;
  facets: Facets;
};

export function ShopView({ title, subtitle, activeCategory, categories, products, pagination, facets }: Props) {
  const s = useShopParams();
  const t = useT();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const chips = useMemo(() => {
    const out: { key: string; label: string; remove: () => void }[] = [];
    if (s.q) out.push({ key: 'q', label: `“${s.q}”`, remove: () => s.update({ q: null }) });
    s.sizes.forEach((v) => out.push({ key: `s-${v}`, label: t('shop.sizeChip', { size: sizeLabel(t, v) }), remove: () => s.toggleIn('sizes', v) }));
    // A whole colour family picked in the filter shows as one chip ("Blue"), single shades as their own.
    const covered = new Set<string>();
    for (const f of facets.colorFamilies ?? []) {
      if (f.colors.length > 1 && f.colors.every((c) => s.colors.includes(c))) {
        f.colors.forEach((c) => covered.add(c));
        out.push({ key: `cf-${f.key}`, label: familyLabel(t, f.key, f.label), remove: () => s.update({ colors: s.colors.filter((c) => !f.colors.includes(c)) }) });
      }
    }
    s.colors.filter((v) => !covered.has(v)).forEach((v) => out.push({ key: `c-${v}`, label: v, remove: () => s.toggleIn('colors', v) }));
    const pr = PRICE_RANGES.find((r) => r.key === s.price);
    if (pr) out.push({ key: 'price', label: priceLabel(t, pr.key, pr.label), remove: () => s.update({ price: null }) });
    if (s.isNew) out.push({ key: 'new', label: t('shop.newArrivals'), remove: () => s.update({ new: null }) });
    if (s.sale) out.push({ key: 'sale', label: t('shop.onSale'), remove: () => s.update({ sale: null }) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.params, facets, t]);
  const filterCount = chips.filter((c) => c.key !== 'q').length;
  const clearAll = () => s.update({ q: null, sizes: null, colors: null, price: null, new: null, sale: null });
  const canShowMore = products.length < pagination.total;

  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-28 sm:px-8 md:pt-32">
      {/* Header */}
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow text-stone">{countLabel(t, pagination.total, 'shop.pieces.one', 'shop.pieces')}</p>
          <h1 className="mt-2 text-[clamp(40px,6vw,84px)] font-semibold leading-[0.95] tracking-[-0.05em]">
            <SplitText key={title} text={title} />
          </h1>
          {subtitle && <p className="mt-3 max-w-lg text-[15px] text-stone">{subtitle}</p>}
        </div>
      </header>

      {/* Category pills */}
      <nav aria-label={t('shop.categories')} className="no-scrollbar -mx-4 mt-8 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {[{ slug: '', name: t('shop.all'), productCount: 0 } as Pick<Category, 'slug' | 'name' | 'productCount'>, ...categories].map((c) => {
          const active = (activeCategory ?? '') === c.slug;
          const href = c.slug ? `/category/${c.slug}` : '/shop';
          return (
            <Link key={c.slug || 'all'} href={href} scroll={false} className={cn('relative h-10 shrink-0 rounded-full px-4 text-[13px] font-medium leading-10 transition-colors', active ? 'text-paper' : 'bg-white/60 text-ink hover:bg-white')}>
              {active && <motion.span layoutId="shop-cat" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
              <span className="relative">{c.slug ? categoryName(t, c.slug, c.name) : c.name}</span>
            </Link>
          );
        })}
      </nav>

      {/* Toolbar */}
      <div className="sticky top-[72px] z-30 -mx-4 mt-4 flex items-center gap-2 bg-paper/80 px-4 py-3 backdrop-blur-xl sm:mx-0 sm:rounded-full sm:px-2 lg:top-[76px]">
        <Button variant="outline" size="sm" onClick={() => setFiltersOpen(true)} className="lg:hidden">
          <SlidersHorizontal className="h-4 w-4" /> {t('shop.filters')}
          {filterCount > 0 && <span className="rounded-full bg-ink px-1.5 text-[11px] text-paper">{filterCount}</span>}
        </Button>
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          <AnimatePresence initial={false}>
            {chips.map((c) => (
              <motion.button
                key={c.key}
                layout
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                onClick={c.remove}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink pl-3.5 pr-2.5 text-[12px] font-medium text-paper"
                aria-label={t('shop.removeFilter', { label: c.label })}
              >
                {c.label} <X className="h-3.5 w-3.5 opacity-70" />
              </motion.button>
            ))}
            {chips.length > 1 && (
              <motion.button layout key="clear" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={clearAll} className="h-9 shrink-0 px-2 text-[12px] font-medium text-stone underline-offset-2 hover:text-ink hover:underline">
                {t('shop.clearAll')}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        <SortMenu />
        <div className="relative hidden h-9 items-center rounded-full bg-white/70 p-0.5 sm:flex" role="radiogroup" aria-label={t('shop.viewMode')}>
          {(['grid', 'rack'] as const).map((v) => (
            <button key={v} role="radio" aria-checked={s.view === v} onClick={() => s.update({ view: v === 'grid' ? null : v, show: s.params.get('show') })} className={cn('relative flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium', s.view === v ? 'text-paper' : 'text-ink/70')}>
              {s.view === v && <motion.span layoutId="view-toggle" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
              <span className="relative flex items-center gap-1.5">
                {v === 'grid' ? <LayoutGrid className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
                {v === 'grid' ? t('shop.viewGrid') : t('shop.viewRack')}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 grid gap-10 lg:grid-cols-[240px_1fr]">
        <aside className="hidden lg:block">
          <div className="sticky top-[150px]">
            <Filters facets={facets} />
          </div>
        </aside>

        <div className={cn('min-w-0 transition-opacity duration-300', s.pending && 'pointer-events-none opacity-50')} aria-busy={s.pending}>
          {products.length === 0 ? (
            <EmptyState
              icon={<SlidersHorizontal className="h-7 w-7" />}
              title={t('shop.emptyTitle')}
              body={t('shop.emptyBody')}
              action={<Button onClick={clearAll}>{t('shop.clearFilters')}</Button>}
            />
          ) : s.view === 'rack' ? (
            <div data-nav-theme="dark" className="-mx-4 overflow-hidden rounded-none bg-[radial-gradient(ellipse_at_50%_0%,#3b3a40_0%,#26262a_55%,#1b1b1e_100%)] pb-6 pt-10 sm:mx-0 sm:rounded-[var(--radius-panel)]">
              <Rack entries={toRackEntries(products, false, 60)} />
            </div>
          ) : (
            <motion.div layout className="grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 md:grid-cols-3 2xl:grid-cols-4">
              <AnimatePresence mode="popLayout">
                {products.map((p, i) => (
                  <motion.div key={p.id} layout exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', stiffness: 300, damping: 32 }}>
                    <ProductCard product={p} index={i} priority={i < 6} preferColors={s.colors} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
          {canShowMore && (
            <div className="mt-14 flex flex-col items-center gap-3">
              <p className="text-[13px] text-stone">
                {t('shop.showing', { shown: products.length, total: pagination.total })}
              </p>
              <div className="h-1 w-48 overflow-hidden rounded-full bg-ink/10">
                <motion.div className="h-full bg-ink" initial={false} animate={{ width: `${(products.length / pagination.total) * 100}%` }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} />
              </div>
              <Button variant="outline" loading={s.pending} onClick={() => s.update({ show: String(products.length + 24) })}>
                {t('shop.showMore')}
              </Button>
            </div>
          )}
        </div>
      </div>

      <Drawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        side="left"
        title={t('shop.filters')}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={clearAll} className="px-3">
              {t('shop.clearAll')}
            </Button>
            <Button onClick={() => setFiltersOpen(false)} loading={s.pending} className="px-3">
              {countLabel(t, pagination.total, 'shop.showResults.one', 'shop.showResults')}
            </Button>
          </div>
        }
      >
        <div className="pb-6">
          <Filters facets={facets} />
        </div>
      </Drawer>
    </div>
  );
}

function SortMenu() {
  const s = useShopParams();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const current = SORTS.find((x) => x.key === s.sort) ?? SORTS[0];
  return (
    <div ref={ref} className="relative shrink-0">
      <button onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open} className="flex h-9 items-center gap-1.5 rounded-full bg-white/70 px-3.5 text-[12px] font-medium hover:bg-white">
        <span className="hidden text-stone sm:inline">{t('shop.sortBy')}</span> {sortLabel(t, current.key, current.label)}
        <ChevronDown className={cn('h-3.5 w-3.5 transition', open && 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="glass absolute right-0 top-11 z-40 w-52 origin-top-right rounded-2xl !bg-white/90 p-1.5"
          >
            {SORTS.map((o) => (
              <li key={o.key}>
                <button
                  role="option"
                  aria-selected={o.key === s.sort}
                  onClick={() => {
                    s.update({ sort: o.key === 'featured' ? null : o.key });
                    setOpen(false);
                  }}
                  className={cn('w-full rounded-xl px-3 py-2 text-left text-[13px] transition hover:bg-black/5', o.key === s.sort && 'font-semibold')}
                >
                  {sortLabel(t, o.key, o.label)}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
