'use client';

import Link from 'next/link';
import { motion } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import type { Category, ProductListItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { FloatingProduct } from '@/components/product/ProductMedia';
import { Tilt } from '@/components/ui/Tilt';
import { useLocale } from '@/components/providers/LocaleProvider';
import { categoryName } from '@/lib/i18n';
import { categoryTagline, countLabel } from '@/components/shop/labels';

const TONES: Record<string, string> = {
  tops: 'bg-[#e6dccb]',
  bottoms: 'bg-[#d9dccf]',
  outerwear: 'bg-[#2a2b2e] text-white',
  shoes: 'bg-[#e9e4dc]',
  bags: 'bg-[#cfd6c3]',
  watches: 'bg-[#1d1f24] text-white',
  accessories: 'bg-[#efe6d6]',
};

const SPAN: Record<string, string> = {
  tops: 'md:col-span-2 md:row-span-2',
  outerwear: 'md:row-span-2',
  shoes: 'md:col-span-1',
};

/** Bento grid of categories; each tile fans out a few of its products on hover. */
export function CategoryGrid({ categories, products }: { categories: Category[]; products: ProductListItem[] }) {
  const { t, locale } = useLocale();
  return (
    <div className="grid auto-rows-[220px] grid-cols-2 gap-3 md:auto-rows-[260px] md:grid-cols-4">
      {categories.map((c, ci) => {
        const items = products.filter((p) => p.category.slug === c.slug).slice(0, 3);
        const big = c.slug === 'tops';
        const tagline = categoryTagline(t, c.slug, c.tagline);
        return (
          <motion.div
            key={c.slug}
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '0px 0px -10% 0px' }}
            transition={{ duration: 0.9, delay: ci * 0.06, ease: [0.16, 1, 0.3, 1] }}
            className={cn('col-span-1', SPAN[c.slug], c.slug === 'accessories' && 'col-span-2 md:col-span-2', c.slug === 'tops' && 'col-span-2')}
          >
            <Tilt max={4} className="h-full rounded-[var(--radius-panel)]">
            <Link href={`/category/${c.slug}`} className={cn('group relative flex h-full flex-col justify-between overflow-hidden rounded-[var(--radius-panel)] p-5 transition-shadow duration-500 hover:shadow-[0_34px_60px_-30px_rgba(30,26,20,.55)] md:p-6', TONES[c.slug] ?? 'bg-sand')}>
              <div className="relative z-10 flex items-start justify-between">
                <div>
                  <h3 className={cn('font-semibold tracking-[-0.04em]', big ? 'text-[clamp(32px,4vw,56px)] leading-none' : locale === 'km' ? 'text-[18px] sm:text-[22px]' : 'text-[19px] sm:text-2xl')}>
                    {categoryName(t, c.slug, c.name)}
                  </h3>
                  <p className="mt-1 text-[12px] opacity-60">{countLabel(t, c.productCount, 'shop.pieces.one', 'shop.pieces')}</p>
                  {big && tagline && <p className="mt-3 hidden max-w-xs text-[14px] opacity-70 md:block">{tagline}</p>}
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-ink transition duration-500 group-hover:rotate-45 group-hover:bg-white sm:h-10 sm:w-10">
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </div>
              <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-center', big ? 'h-[72%]' : 'h-[64%]')}>
                {items.map((p, i) => {
                  const mid = (items.length - 1) / 2;
                  const off = i - mid;
                  return (
                    <div
                      key={p.id}
                      className={cn(
                        'absolute bottom-[-6%] transition-transform duration-700 ease-[var(--ease-out-expo)]',
                        big ? 'w-[44%]' : c.slug === 'accessories' ? 'w-[30%]' : 'w-[52%]',
                        off === 0 ? 'z-10 group-hover:-translate-y-3 group-hover:scale-105' : 'opacity-90',
                        off < 0 && '-translate-x-[38%] -rotate-6 group-hover:-translate-x-[62%] group-hover:-rotate-12',
                        off > 0 && 'translate-x-[38%] rotate-6 group-hover:translate-x-[62%] group-hover:rotate-12',
                      )}
                    >
                      <FloatingProduct product={p} color={p.colors[0]?.name} hex={p.colors[0]?.hex ?? '#ccc'} sizes="(min-width: 768px) 16vw, 40vw" />
                    </div>
                  );
                })}
              </div>
            </Link>
            </Tilt>
          </motion.div>
        );
      })}
    </div>
  );
}
