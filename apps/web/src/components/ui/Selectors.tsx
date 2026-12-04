'use client';

import { motion } from 'motion/react';
import { Minus, Plus } from 'lucide-react';
import { cn, isLight } from '@/lib/utils';
import type { Color } from '@/lib/types';
import { useT } from '@/components/providers/LocaleProvider';
import { sizeLabel } from '@/components/shop/labels';

/** Colour swatches with a sliding selection ring (shared layout animation). */
export function Swatches({
  colors,
  value,
  onChange,
  size = 'md',
  layoutId,
  dark,
}: {
  colors: Color[];
  value?: string;
  onChange?: (name: string) => void;
  size?: 'sm' | 'md';
  layoutId: string;
  dark?: boolean;
}) {
  const t = useT();
  const dim = size === 'sm' ? 'h-4 w-4' : 'h-7 w-7';
  const ring = size === 'sm' ? '-inset-[3px]' : '-inset-[5px]';
  return (
    <div role={onChange ? 'radiogroup' : undefined} aria-label={t('colour')} className={cn('flex flex-wrap items-center', size === 'sm' ? 'gap-2' : 'gap-3')}>
      {colors.map((c) => {
        const selected = c.name === value;
        const soldOut = c.inStock === false;
        const content = (
          <>
            {selected && (
              <motion.span
                layoutId={layoutId}
                className={cn('absolute rounded-full border-[1.5px]', ring, dark ? 'border-white' : 'border-ink')}
                transition={{ type: 'spring', stiffness: 500, damping: 34 }}
              />
            )}
            <span
              className={cn('block rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)]', dim)}
              style={{ backgroundColor: c.hex }}
            />
            {soldOut && <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[130%] -translate-x-1/2 -translate-y-1/2 rotate-45 bg-stone/80" />}
          </>
        );
        if (!onChange) return <span key={c.name} title={c.name} className="relative">{content}</span>;
        return (
          <button
            key={c.name}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={soldOut ? t('shop.colourSoldOut', { name: c.name }) : c.name}
            title={c.name}
            onClick={() => onChange(c.name)}
            className={cn('relative rounded-full transition-transform duration-200 hover:scale-110', !isLight(c.hex) && 'text-white')}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}

/** Size pills; unavailable sizes are struck through but still focusable for screen readers. */
export function SizePills({
  sizes,
  value,
  onChange,
  isAvailable,
  layoutId,
  compact,
}: {
  sizes: string[];
  value?: string;
  onChange: (s: string) => void;
  isAvailable?: (s: string) => boolean;
  layoutId: string;
  compact?: boolean;
}) {
  const t = useT();
  return (
    <div role="radiogroup" aria-label={t('size')} className="flex flex-wrap gap-2">
      {sizes.map((s) => {
        const available = isAvailable ? isAvailable(s) : true;
        const selected = s === value;
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={!available}
            onClick={() => available && onChange(s)}
            className={cn(
              'relative rounded-full text-[13px] font-medium transition-colors duration-200',
              compact ? 'h-8 min-w-8 px-2.5' : 'h-11 min-w-11 px-4',
              selected ? 'text-paper' : available ? 'bg-white/70 text-ink hover:bg-white' : 'cursor-not-allowed bg-white/40 text-stone/60 line-through',
            )}
          >
            {selected && (
              <motion.span layoutId={layoutId} className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />
            )}
            <span className="relative">{sizeLabel(t, s)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function QuantityStepper({
  value,
  onChange,
  max = 10,
  disabled,
  small,
}: {
  value: number;
  onChange: (n: number) => void;
  max?: number;
  disabled?: boolean;
  small?: boolean;
}) {
  const t = useT();
  return (
    <div className={cn('inline-flex items-center rounded-full border border-ink/10 bg-white/70', small ? 'h-8' : 'h-11')}>
      <button
        type="button"
        aria-label={t('shop.decreaseQty')}
        disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}
        className={cn('flex h-full items-center justify-center rounded-full text-ink transition hover:bg-black/5 disabled:opacity-30', small ? 'w-8' : 'w-11')}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className={cn('relative overflow-hidden text-center font-medium tabular-nums', small ? 'w-5 text-[13px]' : 'w-6 text-sm')} aria-live="polite">
        <motion.span key={value} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="block">
          {value}
        </motion.span>
      </span>
      <button
        type="button"
        aria-label={t('shop.increaseQty')}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
        className={cn('flex h-full items-center justify-center rounded-full text-ink transition hover:bg-black/5 disabled:opacity-30', small ? 'w-8' : 'w-11')}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
