'use client';

import Link from 'next/link';
import { motion } from 'motion/react';
import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { Check, ChevronDown, Heart, Trash2 } from 'lucide-react';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { cn } from '@/lib/utils';
import type { BagItem } from '@/lib/types';
import { formatPrice } from '@/lib/utils';
import { useBag } from '@/components/providers/BagProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { QuantityStepper } from '@/components/ui/Selectors';
import { rich } from '@/components/account/rich';

export function BagLine({ item, onNavigate, large }: { item: BagItem; onNavigate?: () => void; large?: boolean }) {
  const bag = useBag();
  const t = useT();
  const busy = bag.pending.has(item.id);
  const [editing, setEditing] = useState(false);
  const wishlist = useWishlist();
  const [saving, setSaving] = useState(false);
  /** Save for later: keep it in the wishlist and take it out of the bag, with an undo. */
  const saveForLater = async () => {
    setSaving(true);
    const ok = await wishlist.save(item.product);
    setSaving(false);
    if (!ok) return;
    await bag.remove(item, { silent: true });
    toast.success(t('cart.savedForLater', { name: item.product.name }), {
      description: `${item.variant.color} · ${item.variant.size}`,
      action: { label: t('undo'), onClick: () => void bag.add(item.variant.id, item.quantity, { silent: true }) },
    });
  };
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 60, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 36 }}
      className="flex gap-3 border-b border-ink/5 py-4 last:border-0 sm:gap-4"
    >
      <Link
        href={`/product/${item.product.slug}?color=${encodeURIComponent(item.variant.color)}`}
        onClick={onNavigate}
        className="shrink-0 rounded-2xl transition hover:opacity-90"
      >
        <ProductThumb
          src={pickImage(item.product.images, item.variant.color)}
          art={item.product.art}
          hex={item.variant.colorHex}
          alt={t('cart.itemAlt', { name: item.product.name, color: item.variant.color })}
          sizes={large ? '112px' : '80px'}
          className={`rounded-2xl ${large ? 'h-28 w-24 sm:h-32 sm:w-28' : 'h-24 w-20'}`}
        />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/product/${item.product.slug}`} onClick={onNavigate} className="block truncate text-[15px] font-medium hover:underline">
              {item.product.name}
            </Link>
            <button
              type="button"
              onClick={() => setEditing((e) => !e)}
              aria-expanded={editing}
              aria-label={t('cart.editOptions', { name: item.product.name })}
              className="-ml-2 mt-0.5 flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] text-stone transition hover:bg-black/5 hover:text-ink"
            >
              {item.variant.color} · {item.variant.size}
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-300', editing && 'rotate-180')} />
            </button>
          </div>
          <span className="text-[15px] font-medium tabular-nums">{formatPrice(item.lineTotalCents)}</span>
        </div>
        <AnimatePresence initial={false}>
          {editing && <OptionPicker item={item} busy={busy} onDone={() => setEditing(false)} />}
        </AnimatePresence>
        {item.variant.stock <= 3 && item.variant.stock > 0 && <p className="mt-1 text-[12px] text-danger">{t('onlyLeft', { count: item.variant.stock })}</p>}
        <div className="mt-auto flex flex-nowrap items-center justify-between gap-2 pt-3 [&>*:first-child]:shrink-0">
          <QuantityStepper small value={item.quantity} max={Math.min(10, item.variant.stock)} disabled={busy} onChange={(q) => bag.update(item, q)} />
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => void saveForLater()}
              disabled={busy || saving}
              className="group/save flex min-h-9 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] text-stone transition hover:bg-black/5 hover:text-ink disabled:opacity-50"
              aria-label={t('cart.saveForLaterNamed', { name: item.product.name })}
            >
              <Heart className="h-3.5 w-3.5 shrink-0 transition-transform duration-300 group-hover/save:scale-125 group-hover/save:fill-current" /> <span className="hidden whitespace-nowrap min-[400px]:inline">{t('cart.saveForLater')}</span>
            </button>
            <button
              type="button"
              onClick={() => bag.remove(item)}
              className="flex min-h-9 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] text-stone transition hover:bg-black/5 hover:text-ink"
              aria-label={t('cart.removeItem', { name: item.product.name })}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" /> <span className="hidden whitespace-nowrap min-[400px]:inline">{t('remove')}</span>
            </button>
          </div>
        </div>
      </div>
    </motion.li>
  );
}

export function FreeShippingMeter({ subtotal, threshold }: { subtotal: number; threshold: number }) {
  const t = useT();
  const pct = threshold <= 0 ? 1 : Math.min(1, subtotal / threshold);
  const remaining = threshold - subtotal;
  return (
    <div className="rounded-2xl bg-white/60 p-4">
      <p className="text-[13px]">
        {remaining > 0 ? (
          rich(t('cart.freeShippingAway'), { amount: <strong className="font-semibold">{formatPrice(remaining, { compact: true })}</strong> })
        ) : (
          <motion.strong initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="inline-block font-semibold">
            {t('cart.freeShippingUnlocked')}
          </motion.strong>
        )}
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink/10">
        <motion.div className="h-full rounded-full bg-sage" initial={false} animate={{ width: `${pct * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
      </div>
    </div>
  );
}

export function TotalsTable({ totals, className }: { totals: { subtotalCents: number; shippingCents: number; taxCents: number; totalCents: number }; className?: string }) {
  const t = useT();
  return (
    <dl className={`space-y-2 text-[14px] ${className ?? ''}`}>
      <div className="flex justify-between gap-3">
        <dt className="text-stone">{t('subtotal')}</dt>
        <dd className="tabular-nums">{formatPrice(totals.subtotalCents)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-stone">{t('shipping')}</dt>
        <dd className="tabular-nums">{totals.shippingCents === 0 ? (totals.subtotalCents ? t('free') : '—') : formatPrice(totals.shippingCents)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-stone">{t('cart.estimatedTax')}</dt>
        <dd className="tabular-nums">{formatPrice(totals.taxCents)}</dd>
      </div>
      <div className="flex justify-between gap-3 border-t border-ink/10 pt-3 text-[16px] font-semibold">
        <dt>{t('total')}</dt>
        <dd className="tabular-nums">{formatPrice(totals.totalCents)}</dd>
      </div>
    </dl>
  );
}

/** Change size or colour in place: each tap swaps the line to that option (keeping the quantity). */
function OptionPicker({ item, busy, onDone }: { item: BagItem; busy: boolean; onDone: () => void }) {
  const bag = useBag();
  const t = useT();
  const variants = item.product.variants;
  const colours = [...new Map(variants.map((v) => [v.color, v.colorHex])).entries()];
  const sizes = [...new Set(variants.map((v) => v.size))];
  const find = (color: string, size: string) => variants.find((v) => v.color === color && v.size === size);
  const pickColour = (color: string) => {
    // Keep the size when this colour has it in stock, otherwise the first size that is.
    const v = find(color, item.variant.size);
    const next = v && v.stock > 0 ? v : variants.find((x) => x.color === color && x.stock > 0);
    if (next) void bag.change(item, next.id);
  };
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 36 }}
      className="overflow-hidden"
    >
      <div className={cn('mt-2 space-y-3 rounded-2xl bg-white/70 p-3 transition-opacity', busy && 'pointer-events-none opacity-60')}>
        {colours.length > 1 && (
          <div>
            <p className="mb-1.5 text-[11px] text-stone">
              {t('colour')}: <span className="font-medium text-ink">{item.variant.color}</span>
            </p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('colour')}>
              {colours.map(([name, hex]) => {
                const on = name === item.variant.color;
                const available = variants.some((v) => v.color === name && v.stock > 0);
                return (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={name}
                    title={available ? name : `${name} · ${t('soldOut')}`}
                    disabled={!available && !on}
                    onClick={() => pickColour(name)}
                    className={cn('h-8 w-8 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)] transition active:scale-90', on && 'ring-2 ring-ink ring-offset-2 ring-offset-white', !available && 'opacity-35')}
                    style={{ background: hex }}
                  />
                );
              })}
            </div>
          </div>
        )}
        <div>
          <p className="mb-1.5 text-[11px] text-stone">
            {t('size')}: <span className="font-medium text-ink">{item.variant.size}</span>
          </p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('size')}>
            {sizes.map((size) => {
              const v = find(item.variant.color, size);
              const on = size === item.variant.size;
              const ok = !!v && v.stock > 0;
              return (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!ok && !on}
                  onClick={() => v && void bag.change(item, v.id)}
                  className={cn(
                    'h-8 min-w-9 rounded-full px-3 text-[12px] font-medium tabular-nums transition active:scale-95',
                    on ? 'bg-ink text-paper' : ok ? 'bg-paper-deep text-ink hover:bg-sand' : 'cursor-not-allowed bg-paper-deep text-ink/25 line-through',
                  )}
                >
                  {size}
                </button>
              );
            })}
          </div>
        </div>
        <button type="button" onClick={onDone} className="flex items-center gap-1 text-[12px] font-medium text-ink/70 transition hover:text-ink">
          <Check className="h-3.5 w-3.5" /> {t('cart.editDone')}
        </button>
      </div>
    </motion.div>
  );
}
