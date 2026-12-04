'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import type { ColorFamily, Facets } from '@/lib/types';
import { cn, isLight } from '@/lib/utils';
import { PRICE_RANGES, useShopParams } from './useShopParams';
import { useT } from '@/components/providers/LocaleProvider';
import { familyLabel, priceLabel, sizeGroupLabel, sizeLabel } from './labels';

/** A filter section that folds away; the header shows how many options are on and a quick Clear. */
function Group({ title, active = 0, onClear, defaultOpen = true, children }: { title: string; active?: number; onClear?: () => void; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const t = useT();
  return (
    <div role="group" aria-label={title} className="border-b border-ink/5 py-4 first:pt-0 last:border-0">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="group flex flex-1 items-center gap-2 py-1 text-left text-[13px] font-semibold">
          {title}
          {active > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-[11px] font-medium text-paper">{active}</span>}
          <ChevronDown className={cn('ml-auto h-4 w-4 text-stone transition-transform duration-300 group-hover:text-ink', !open && '-rotate-90')} />
        </button>
        {active > 0 && onClear && (
          <button type="button" onClick={onClear} className="-my-1 py-1 text-[12px] text-stone underline-offset-2 hover:text-ink hover:underline">
            {t('shop.clear')}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }} className="overflow-hidden">
            <div className="pt-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Families from the API, or one family per colour when talking to an older API. */
const familiesOf = (facets: Facets): ColorFamily[] => facets.colorFamilies ?? facets.colors.map((c) => ({ key: c.name, label: c.name, hex: c.hex, colors: [c.name] }));

export function Filters({ facets }: { facets: Facets }) {
  const s = useShopParams();
  const t = useT();
  const [shades, setShades] = useState(false);
  const sizeGroups = facets.sizeGroups ?? [{ label: 'Size', sizes: facets.sizes }];
  const families = familiesOf(facets);
  const showGroupLabels = sizeGroups.length > 1;

  const toggleFamily = (f: ColorFamily) => {
    const all = f.colors.every((c) => s.colors.includes(c));
    s.update({ colors: all ? s.colors.filter((c) => !f.colors.includes(c)) : [...new Set([...s.colors, ...f.colors])] });
  };

  return (
    <div>
      <Group title={t('size')} active={s.sizes.length} onClear={() => s.update({ sizes: null })}>
        <div className="space-y-3">
          {sizeGroups.map((g) => (
            <div key={g.label}>
              {showGroupLabels && <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-stone [&:lang(km)]:tracking-normal">{sizeGroupLabel(t, g.label)}</p>}
              <div className="grid grid-cols-5 gap-1.5">
                {g.sizes.map((size) => {
                  const on = s.sizes.includes(size);
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => s.toggleIn('sizes', size)}
                      aria-pressed={on}
                      className={cn(
                        'h-9 rounded-xl text-[12px] font-medium tabular-nums transition duration-200',
                        /one size/i.test(size) && 'col-span-3',
                        on ? 'bg-ink text-paper' : 'bg-white/70 hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_6px_14px_-10px_rgba(0,0,0,.4)]',
                      )}
                    >
                      {sizeLabel(t, size)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Group>

      <Group title={t('colour')} active={families.filter((f) => f.colors.some((c) => s.colors.includes(c))).length} onClear={() => s.update({ colors: null })}>
        <div className="grid grid-cols-2 gap-1">
          {families.map((f) => {
            const picked = f.colors.filter((c) => s.colors.includes(c)).length;
            const on = picked === f.colors.length;
            const some = picked > 0 && !on;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => toggleFamily(f)}
                aria-pressed={on ? true : some ? 'mixed' : false}
                title={f.colors.length > 1 ? f.colors.join(', ') : undefined}
                className={cn('group flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 text-left text-[13px] transition', on || some ? 'bg-white' : 'hover:bg-white/60')}
              >
                <span
                  className={cn('relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)] transition-transform duration-300 group-hover:scale-110', some && 'ring-2 ring-ink/30 ring-offset-1')}
                  style={{ background: f.key === 'metallic' ? 'linear-gradient(135deg,#E9D8A6,#C9A961 45%,#A8ABB0 55%,#E4E6E9)' : f.hex }}
                >
                  {on && (
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}>
                      <Check className={cn('h-3.5 w-3.5', isLight(f.hex) ? 'text-ink' : 'text-white')} strokeWidth={3} />
                    </motion.span>
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{familyLabel(t, f.key, f.label)}</span>
                {f.colors.length > 1 && <span className="text-[11px] tabular-nums text-stone/70">{f.colors.length}</span>}
              </button>
            );
          })}
        </div>

        {/* Exact shades, for when "Blue" is too broad */}
        {facets.colorFamilies && facets.colors.length > families.length && (
          <div className="mt-2">
            <button type="button" onClick={() => setShades((v) => !v)} aria-expanded={shades} className="flex items-center gap-1 px-1 text-[12px] text-stone transition hover:text-ink">
              {shades ? t('shop.hideExactShades') : t('shop.exactShades')}
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-300', shades && 'rotate-180')} />
            </button>
            <AnimatePresence initial={false}>
              {shades && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                  <div className="flex flex-wrap gap-1.5 px-1 pt-2.5">
                    {facets.colors.map((c) => {
                      const on = s.colors.includes(c.name);
                      return (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => s.toggleIn('colors', c.name)}
                          aria-pressed={on}
                          aria-label={c.name}
                          title={c.name}
                          className={cn('h-7 w-7 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)] transition duration-200 hover:scale-110', on && 'ring-2 ring-ink ring-offset-2')}
                          style={{ backgroundColor: c.hex }}
                        />
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </Group>

      <Group title={t('price')} active={s.price ? 1 : 0} onClear={() => s.update({ price: null })}>
        <div className="space-y-0.5">
          {PRICE_RANGES.map((r) => {
            const on = s.price === r.key;
            return (
              <button key={r.key} type="button" onClick={() => s.update({ price: on ? null : r.key })} aria-pressed={on} className="flex w-full items-center gap-3 rounded-xl px-1 py-1.5 text-[13px] transition hover:bg-white/60">
                <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border transition', on ? 'border-ink bg-ink' : 'border-ink/25')}>
                  {on && <span className="h-1.5 w-1.5 rounded-full bg-paper" />}
                </span>
                {priceLabel(t, r.key, r.label)}
              </button>
            );
          })}
        </div>
      </Group>

      <Group title={t('shop.highlights')} active={Number(s.isNew) + Number(s.sale)} onClear={() => s.update({ new: null, sale: null })}>
        <div className="space-y-0.5">
          {[
            { k: 'new', label: t('shop.newArrivals'), on: s.isNew },
            { k: 'sale', label: t('shop.onSale'), on: s.sale },
          ].map((h) => (
            <label key={h.k} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-1 py-1.5 text-[13px] hover:bg-white/60">
              {h.label}
              <button
                type="button"
                role="switch"
                aria-checked={h.on}
                aria-label={h.label}
                onClick={() => s.update({ [h.k]: h.on ? null : 'true' })}
                className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', h.on ? 'bg-sage' : 'bg-ink/15')}
              >
                <motion.span layout className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow', h.on ? 'right-0.5' : 'left-0.5')} transition={{ type: 'spring', stiffness: 600, damping: 32 }} />
              </button>
            </label>
          ))}
        </div>
      </Group>
    </div>
  );
}
