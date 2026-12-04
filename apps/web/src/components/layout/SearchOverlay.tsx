'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, CornerDownLeft, Search, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { ProductListItem } from '@/lib/types';
import { formatPrice } from '@/lib/utils';
import { useUI, useScrollLock } from '@/components/providers/UIProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { Spinner } from '@/components/ui/Button';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryName, type TranslationKey } from '@/lib/i18n';
import { countLabel } from '@/components/shop/labels';

/** The catalogue is in English, so each suggestion searches its English term while showing a translated label. */
const SUGGESTIONS: { q: string; label: TranslationKey }[] = [
  { q: 'Linen', label: 'home.search.s.linen' },
  { q: 'Sneaker', label: 'home.search.s.sneaker' },
  { q: 'Jacket', label: 'home.search.s.jacket' },
  { q: 'Watch', label: 'home.search.s.watch' },
  { q: 'Tote', label: 'home.search.s.tote' },
  { q: 'Cobalt', label: 'home.search.s.cobalt' },
  { q: 'Hoodie', label: 'home.search.s.hoodie' },
  { q: 'Sunglasses', label: 'home.search.s.sunglasses' },
];

/** Command-palette style search with live results and keyboard navigation. */
export function SearchOverlay() {
  const { searchOpen, setSearchOpen } = useUI();
  const router = useRouter();
  const pathname = usePathname();
  const mounted = useMounted();
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ProductListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  useScrollLock(searchOpen);

  useEffect(() => setSearchOpen(false), [pathname, setSearchOpen]);
  useEffect(() => {
    if (searchOpen) setTimeout(() => inputRef.current?.focus(), 60);
    else {
      setQ('');
      setResults([]);
      setActive(-1);
    }
  }, [searchOpen]);

  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await api<{ products: ProductListItem[] }>('/search/suggest', { params: { q: term }, signal: ctrl.signal });
        setResults(r.products);
        setActive(-1);
      } catch {
        /* aborted or offline */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  const submit = (term = q) => {
    if (!term.trim()) return;
    router.push(`/shop?q=${encodeURIComponent(term.trim())}`);
    setSearchOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setSearchOpen(false);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0 && results[active]) {
        router.push(`/product/${results[active].slug}`);
        setSearchOpen(false);
      } else submit();
    }
  };

  const hint = useMemo(() => (q.trim() && !loading && results.length === 0 ? t('home.search.noMatches', { q: q.trim() }) : null), [q, loading, results.length, t]);

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {searchOpen && (
        <div className="fixed inset-0 z-[85]" role="dialog" aria-modal="true" aria-label={t('search')}>
          <motion.div className="absolute inset-0 bg-ink/30 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSearchOpen(false)} />
          <motion.div
            data-lenis-prevent
            className="glass relative mx-auto mt-3 max-h-[calc(100dvh-24px)] w-[min(760px,calc(100vw-24px))] overflow-y-auto rounded-[28px] !bg-paper/90 sm:mt-[10vh]"
            initial={{ opacity: 0, y: -24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          >
            <div className="flex items-center gap-3 border-b border-ink/5 px-5">
              {loading ? <Spinner className="h-5 w-5 text-stone" /> : <Search className="h-5 w-5 text-stone" />}
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t('home.search.placeholder')}
                className="h-14 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-stone/70 sm:h-16 sm:text-[18px]"
                aria-label={t('home.search.label')}
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="search-results"
                aria-activedescendant={active >= 0 ? `sr-${active}` : undefined}
              />
              <button onClick={() => setSearchOpen(false)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-black/5" aria-label={t('home.search.close')}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3">
              {!q.trim() && (
                <div className="p-3">
                  <p className="eyebrow text-stone">{t('home.search.popular')}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {SUGGESTIONS.map((s, i) => (
                      <motion.button
                        key={s.q}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 + i * 0.03 }}
                        onClick={() => setQ(s.q)}
                        className="rounded-full bg-white/80 px-4 py-2 text-[13px] transition hover:bg-ink hover:text-paper"
                      >
                        {t(s.label)}
                      </motion.button>
                    ))}
                  </div>
                </div>
              )}
              {hint && (
                <motion.p key={hint} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="p-4 text-[14px] text-stone">
                  {hint}
                </motion.p>
              )}
              <ul id="search-results" role="listbox">
                {results.map((p, i) => (
                  <motion.li key={p.id} role="option" id={`sr-${i}`} aria-selected={active === i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }}>
                    <Link
                      href={`/product/${p.slug}`}
                      onMouseEnter={() => setActive(i)}
                      className={`flex items-center gap-4 rounded-2xl p-2 pr-4 transition ${active === i ? 'bg-white' : ''}`}
                    >
                      <ProductThumb src={pickImage(p.images, p.colors[0]?.name)} art={p.art} hex={p.colors[0]?.hex ?? '#ccc'} alt="" sizes="48px" className="h-14 w-12" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{p.name}</span>
                        <span className="text-[12px] text-stone">
                          {categoryName(t, p.category.slug, p.category.name)} · {countLabel(t, p.colors.length, 'shop.colourCount.one', 'shop.colourCount')}
                        </span>
                      </span>
                      <span className="text-[14px] tabular-nums">{formatPrice(p.priceCents, { compact: true })}</span>
                      <ArrowUpRight className={`h-4 w-4 transition ${active === i ? 'opacity-100' : 'opacity-0'}`} />
                    </Link>
                  </motion.li>
                ))}
              </ul>
              {results.length > 0 && (
                <button onClick={() => submit()} className="mt-1 flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-[14px] font-medium hover:bg-white">
                  <span className="min-w-0 truncate">{t('home.search.seeAll', { q: q.trim() })}</span>
                  <span className="hidden shrink-0 items-center gap-1 text-[12px] text-stone sm:flex">
                    <CornerDownLeft className="h-3.5 w-3.5" /> Enter
                  </span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
