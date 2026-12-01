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
import { ProductArt } from '@/components/product/ProductArt';
import { Spinner } from '@/components/ui/Button';
import { useMounted } from '@/hooks/useMounted';

const SUGGESTIONS = ['Linen', 'Sneaker', 'Jacket', 'Watch', 'Tote', 'Cobalt', 'Hoodie', 'Sunglasses'];

/** Command-palette style search with live results and keyboard navigation. */
export function SearchOverlay() {
  const { searchOpen, setSearchOpen } = useUI();
  const router = useRouter();
  const pathname = usePathname();
  const mounted = useMounted();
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
    const t = setTimeout(async () => {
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
      clearTimeout(t);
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

  const hint = useMemo(() => (q.trim() && !loading && results.length === 0 ? `No matches for “${q.trim()}”. Try a colour, fabric or category.` : null), [q, loading, results.length]);

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {searchOpen && (
        <div className="fixed inset-0 z-[85]" role="dialog" aria-modal="true" aria-label="Search">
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
                placeholder="Search products, colours, materials…"
                className="h-16 flex-1 bg-transparent text-[18px] outline-none placeholder:text-stone/70"
                aria-label="Search the store"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="search-results"
                aria-activedescendant={active >= 0 ? `sr-${active}` : undefined}
              />
              <button onClick={() => setSearchOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5" aria-label="Close search">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3">
              {!q.trim() && (
                <div className="p-3">
                  <p className="eyebrow text-stone">Popular searches</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {SUGGESTIONS.map((s, i) => (
                      <motion.button
                        key={s}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 + i * 0.03 }}
                        onClick={() => setQ(s)}
                        className="rounded-full bg-white/80 px-4 py-2 text-[13px] transition hover:bg-ink hover:text-paper"
                      >
                        {s}
                      </motion.button>
                    ))}
                  </div>
                </div>
              )}
              {hint && <p className="p-4 text-[14px] text-stone">{hint}</p>}
              <ul id="search-results" role="listbox">
                {results.map((p, i) => (
                  <motion.li key={p.id} role="option" id={`sr-${i}`} aria-selected={active === i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }}>
                    <Link
                      href={`/product/${p.slug}`}
                      onMouseEnter={() => setActive(i)}
                      className={`flex items-center gap-4 rounded-2xl p-2 pr-4 transition ${active === i ? 'bg-white' : ''}`}
                    >
                      <span className="h-14 w-12 shrink-0 rounded-xl bg-paper-deep p-1">
                        <ProductArt kind={p.art} color={p.colors[0]?.hex ?? '#ccc'} shadow={false} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{p.name}</span>
                        <span className="text-[12px] text-stone">
                          {p.category.name} · {p.colors.length} colours
                        </span>
                      </span>
                      <span className="text-[14px] tabular-nums">{formatPrice(p.priceCents, { compact: true })}</span>
                      <ArrowUpRight className={`h-4 w-4 transition ${active === i ? 'opacity-100' : 'opacity-0'}`} />
                    </Link>
                  </motion.li>
                ))}
              </ul>
              {results.length > 0 && (
                <button onClick={() => submit()} className="mt-1 flex w-full items-center justify-between rounded-2xl px-4 py-3 text-[14px] font-medium hover:bg-white">
                  See all results for “{q.trim()}”
                  <span className="flex items-center gap-1 text-[12px] text-stone">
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
