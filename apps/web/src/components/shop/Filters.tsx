'use client';

import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { Facets } from '@/lib/types';
import { cn, isLight } from '@/lib/utils';
import { PRICE_RANGES, useShopParams } from './useShopParams';

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="border-b border-ink/5 py-5 first:pt-0 last:border-0">
      <h3 className="mb-3 text-[13px] font-semibold">{title}</h3>
      {children}
    </div>
  );
}

export function Filters({ facets }: { facets: Facets }) {
  const s = useShopParams();
  return (
    <div>
      <Group title="Size">
        <div className="flex flex-wrap gap-1.5">
          {facets.sizes.map((size) => {
            const on = s.sizes.includes(size);
            return (
              <button
                key={size}
                onClick={() => s.toggleIn('sizes', size)}
                aria-pressed={on}
                className={cn('h-9 min-w-10 rounded-full px-3 text-[12px] font-medium transition', on ? 'bg-ink text-paper' : 'bg-white/70 hover:bg-white')}
              >
                {size}
              </button>
            );
          })}
        </div>
      </Group>
      <Group title="Colour">
        <div className="grid grid-cols-2 gap-1">
          {facets.colors.map((c) => {
            const on = s.colors.includes(c.name);
            return (
              <button
                key={c.name}
                onClick={() => s.toggleIn('colors', c.name)}
                aria-pressed={on}
                className={cn('flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 text-left text-[13px] transition', on ? 'bg-white' : 'hover:bg-white/60')}
              >
                <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)]" style={{ backgroundColor: c.hex }}>
                  {on && (
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}>
                      <Check className={cn('h-3.5 w-3.5', isLight(c.hex) ? 'text-ink' : 'text-white')} strokeWidth={3} />
                    </motion.span>
                  )}
                </span>
                <span className="truncate">{c.name}</span>
              </button>
            );
          })}
        </div>
      </Group>
      <Group title="Price">
        <div className="space-y-1">
          {PRICE_RANGES.map((r) => {
            const on = s.price === r.key;
            return (
              <button key={r.key} onClick={() => s.update({ price: on ? null : r.key })} aria-pressed={on} className="flex w-full items-center gap-3 rounded-xl px-1 py-1.5 text-[13px] hover:bg-white/60">
                <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border transition', on ? 'border-ink bg-ink' : 'border-ink/25')}>
                  {on && <span className="h-1.5 w-1.5 rounded-full bg-paper" />}
                </span>
                {r.label}
              </button>
            );
          })}
        </div>
      </Group>
      <Group title="Highlights">
        <div className="space-y-1">
          {[
            { k: 'new', label: 'New arrivals', on: s.isNew },
            { k: 'sale', label: 'On sale', on: s.sale },
          ].map((t) => (
            <label key={t.k} className="flex cursor-pointer items-center justify-between rounded-xl px-1 py-1.5 text-[13px] hover:bg-white/60">
              {t.label}
              <button
                role="switch"
                aria-checked={t.on}
                aria-label={t.label}
                onClick={() => s.update({ [t.k]: t.on ? null : 'true' })}
                className={cn('relative h-6 w-10 rounded-full transition-colors', t.on ? 'bg-sage' : 'bg-ink/15')}
              >
                <motion.span layout className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow', t.on ? 'right-0.5' : 'left-0.5')} transition={{ type: 'spring', stiffness: 600, damping: 32 }} />
              </button>
            </label>
          ))}
        </div>
      </Group>
    </div>
  );
}
