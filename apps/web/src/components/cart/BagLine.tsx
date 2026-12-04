'use client';

import Link from 'next/link';
import { motion } from 'motion/react';
import { Trash2 } from 'lucide-react';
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
            <p className="mt-0.5 text-[13px] text-stone">
              {item.variant.color} · {item.variant.size}
            </p>
          </div>
          <span className="text-[15px] font-medium tabular-nums">{formatPrice(item.lineTotalCents)}</span>
        </div>
        {item.variant.stock <= 3 && item.variant.stock > 0 && <p className="mt-1 text-[12px] text-danger">{t('onlyLeft', { count: item.variant.stock })}</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <QuantityStepper small value={item.quantity} max={Math.min(10, item.variant.stock)} disabled={busy} onChange={(q) => bag.update(item, q)} />
          <button
            onClick={() => bag.remove(item)}
            className="flex min-h-9 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] text-stone transition hover:bg-black/5 hover:text-ink"
            aria-label={t('cart.removeItem', { name: item.product.name })}
          >
            <Trash2 className="h-3.5 w-3.5" /> {t('remove')}
          </button>
        </div>
      </div>
    </motion.li>
  );
}

export function FreeShippingMeter({ subtotal, threshold }: { subtotal: number; threshold: number }) {
  const t = useT();
  const pct = Math.min(1, subtotal / threshold);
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
