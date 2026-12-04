'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowLeftRight, Check, ImageIcon, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import type { PriceGuide, SimilarProduct } from '@/lib/admin-types';
import type { LookSlot, ProductListItem } from '@/lib/types';
import type { TranslationKey } from '@/lib/i18n';
import { categoryName } from '@/lib/i18n';
import { pickImage, uploadLoader } from '@/lib/media';
import { cn, formatPrice, isLight } from '@/lib/utils';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Spinner } from '@/components/ui/Button';
import { AiGlow } from '@/components/admin/AiAssist';
import { SIZE_CHOICES, SLOT_ORDER } from '@/components/looks/looks';

/** AI draft progress for a piece made from a photo. `off`: no AI configured, the owner types the name. */
export type DraftState = 'waiting' | 'running' | 'done' | 'failed' | 'off';

/**
 * One piece in the outfit builder: either a new product made from a cut-out photo, or a product the store already sells.
 * A photo piece switched to an existing product keeps its photo fields, so it can switch back.
 */
export type BuilderPiece = {
  key: string;
  kind: 'new' | 'existing';
  /** Place on the figure; null = placed automatically in the first free place. */
  slot: LookSlot | null;
  /** Who chose the place: the owner (kept), or a guess from AI / the product (may change). */
  slotBy: 'owner' | 'auto';
  /** Existing product (kind 'existing'). */
  product: (ProductListItem & { active?: boolean }) | null;
  color: string;
  hex: string;
  colorTouched: boolean;
  /** New product from a photo. */
  photo: { assetId: string; url: string; blurDataUrl: string | null; transparent: boolean } | null;
  alt: string | null;
  name: string;
  price: string;
  /** null = the usual sizes for the piece's place. */
  sizes: string[] | null;
  stock: string;
  /** null = follow the place on the figure (top → tee / Tops…). */
  art: string | null;
  categoryId: string | null;
  description: string;
  material: string;
  details: string[];
  draft: DraftState;
  /** Changes when an AI draft lands, so the filled fields glow. */
  draftToken: number;
  draftError: string | null;
  priceGuide: PriceGuide | null;
  similar: SimilarProduct[];
};

export const SLOT_LABEL: Record<LookSlot, TranslationKey> = {
  head: 'looks.slot.head',
  eyes: 'looks.slot.eyes',
  neck: 'looks.slot.neck',
  top: 'looks.slot.top',
  outer: 'looks.slot.outer',
  wrist: 'looks.slot.wrist',
  waist: 'looks.slot.waist',
  bottom: 'looks.slot.bottom',
  socks: 'looks.slot.socks',
  shoes: 'looks.slot.shoes',
  carry: 'looks.slot.carry',
};

/** The place menu, in the order pieces are listed and numbered everywhere ("Try the look" too): clothes, then accessories. */
const CLOTHES: LookSlot[] = ['top', 'outer', 'bottom', 'shoes'];
const SLOT_MENU: { label: TranslationKey; slots: LookSlot[] }[] = [
  { label: 'looks.slotGroup.clothes', slots: SLOT_ORDER.filter((s) => CLOTHES.includes(s)) },
  { label: 'looks.slotGroup.accessories', slots: SLOT_ORDER.filter((s) => !CLOTHES.includes(s)) },
];

const inputBase = 'h-10 rounded-xl border border-ink/10 bg-white/80 px-3 text-[14px] outline-none transition-[border-color,box-shadow] focus:border-ink/40 focus:shadow-[0_0_0_4px_rgba(18,18,18,0.05)]';
const smallLabel = 'mb-1 block px-1 text-[11px] text-stone';
const CHECKER = 'bg-[length:12px_12px] [background-image:conic-gradient(rgba(0,0,0,.045)_90deg,transparent_90deg_180deg,rgba(0,0,0,.045)_180deg_270deg,transparent_270deg)]';

export function LookPieceCard({
  piece,
  number,
  slot,
  sizes,
  errors,
  conflict,
  duplicateOf,
  highlighted,
  onChange,
  onSlot,
  onRemove,
  onPickExisting,
  onUseNew,
  onUseSimilar,
  onRetryDraft,
  onHover,
}: {
  piece: BuilderPiece;
  number: number;
  /** The place it will be saved in (its own, or the first free one). */
  slot: LookSlot | null;
  /** Sizes it will be created in. */
  sizes: string[];
  errors: Record<string, string>;
  /** Another piece already takes this place. */
  conflict: boolean;
  /** Number of an earlier new piece in the same place: probably the other half of a pair. */
  duplicateOf?: number | null;
  highlighted: boolean;
  onChange: (patch: Partial<BuilderPiece>, fields?: string[]) => void;
  onSlot: (slot: LookSlot) => void;
  onRemove: () => void;
  onPickExisting: () => void;
  onUseNew: () => void;
  onUseSimilar: (match: SimilarProduct) => void;
  onRetryDraft: () => void;
  onHover: (on: boolean) => void;
}) {
  const t = useT();
  const glow = piece.draft === 'done' ? piece.draftToken : 0;
  const existing = piece.kind === 'existing' && piece.product;
  const slotError = errors.slot ?? (conflict && slot ? t('looks.err.slotTaken', { slot: t(SLOT_LABEL[slot]) }) : undefined);

  return (
    <motion.li
      layout
      id={`piece-${piece.key}`}
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={cn(
        'relative list-none rounded-[22px] bg-white/75 p-3 transition-shadow duration-300 sm:p-4',
        highlighted ? 'shadow-[0_0_0_2px_var(--color-sage),0_18px_40px_-26px_rgba(30,26,20,.45)]' : 'shadow-[0_10px_30px_-24px_rgba(30,26,20,.4)]',
        Object.keys(errors).length > 0 && 'shadow-[0_0_0_2px_rgba(194,65,12,.55)]',
      )}
    >
      {/* Top line: number, place on the figure, AI progress, remove */}
      <div className="flex flex-wrap items-center gap-2 pr-9">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-paper">{number}</span>
        <label className="sr-only" htmlFor={`slot-${piece.key}`}>
          {t('looks.place')}
        </label>
        <select
          id={`slot-${piece.key}`}
          value={slot ?? ''}
          onChange={(e) => onSlot(e.target.value as LookSlot)}
          aria-invalid={!!slotError || undefined}
          className={cn(
            'h-8 cursor-pointer rounded-full border bg-paper-deep pl-3 pr-7 text-[12px] font-semibold outline-none transition hover:bg-sand',
            slotError ? 'border-danger/60 text-danger' : 'border-transparent',
          )}
        >
          {!slot && <option value="">{t('looks.place')}</option>}
          {SLOT_MENU.map((group) => (
            <optgroup key={group.label} label={t(group.label)}>
              {group.slots.map((s) => (
                <option key={s} value={s}>
                  {t(SLOT_LABEL[s])}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {piece.slotBy === 'auto' && slot && piece.kind === 'new' && piece.draft !== 'done' && <span className="text-[11px] text-stone">{t('looks.placeGuess')}</span>}
        {piece.kind === 'new' && <DraftPill piece={piece} onRetry={onRetryDraft} />}
        {existing && <span className="rounded-full bg-sage/15 px-2 py-0.5 text-[11px] font-medium text-sage-deep">{t('looks.fromShop')}</span>}
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('looks.removePiece')}
        className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full text-stone transition hover:bg-danger/10 hover:text-danger"
      >
        <X className="h-4 w-4" />
      </button>
      {slotError && (
        <p role="alert" className="mt-1.5 px-1 text-[12px] text-danger">
          {slotError}
        </p>
      )}
      {duplicateOf && conflict && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <span className="min-w-0 flex-1">{t('looks.duplicate', { n: duplicateOf })}</span>
          <button type="button" onClick={onRemove} className="rounded-full bg-ink px-3 py-1.5 font-medium text-paper transition hover:-translate-y-0.5">
            {t('looks.duplicateRemove')}
          </button>
        </div>
      )}

      {existing ? <ExistingBody piece={piece} onChange={onChange} onPickExisting={onPickExisting} onUseNew={onUseNew} errors={errors} /> : <NewBody piece={piece} sizes={sizes} slot={slot} glow={glow} errors={errors} onChange={onChange} onPickExisting={onPickExisting} onUseSimilar={onUseSimilar} />}

      {errors.general && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 px-1 text-[12px] text-danger">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {errors.general}
        </p>
      )}
    </motion.li>
  );
}

function DraftPill({ piece, onRetry }: { piece: BuilderPiece; onRetry: () => void }) {
  const t = useT();
  if (piece.draft === 'waiting' || piece.draft === 'running') {
    return (
      <span className="flex items-center gap-1.5 rounded-full bg-ink/80 px-2.5 py-1 text-[11px] font-medium text-paper">
        <Spinner className="h-3 w-3" /> {piece.draft === 'waiting' ? t('looks.draft.waiting') : t('looks.draft.running')}
      </span>
    );
  }
  if (piece.draft === 'done') {
    return (
      <span className="flex items-center gap-1 rounded-full bg-sage/15 px-2.5 py-1 text-[11px] font-medium text-sage-deep">
        <Sparkles className="h-3 w-3" /> {t('looks.draft.done')}
      </span>
    );
  }
  if (piece.draft === 'failed') {
    return (
      <button type="button" onClick={onRetry} title={piece.draftError ?? undefined} className="flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-medium text-amber-800 transition hover:bg-amber-200">
        <RotateCcw className="h-3 w-3" /> {t('looks.draft.failed')}
      </button>
    );
  }
  return null;
}

/* ---------- New product from a photo ---------- */

function NewBody({
  piece,
  sizes,
  slot,
  glow,
  errors,
  onChange,
  onPickExisting,
  onUseSimilar,
}: {
  piece: BuilderPiece;
  sizes: string[];
  slot: LookSlot | null;
  glow: number;
  errors: Record<string, string>;
  onChange: (patch: Partial<BuilderPiece>, fields?: string[]) => void;
  onPickExisting: () => void;
  onUseSimilar: (match: SimilarProduct) => void;
}) {
  const t = useT();
  const [customSize, setCustomSize] = useState('');
  const [more, setMore] = useState(false);
  const choices = [...new Set([...SIZE_CHOICES[slot ?? 'top'], ...sizes])];
  const toggleSize = (s: string) => onChange({ sizes: sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s] }, ['sizes']);
  const addCustom = () => {
    const s = customSize.trim().slice(0, 12);
    if (s && !sizes.includes(s)) onChange({ sizes: [...sizes, s] }, ['sizes']);
    setCustomSize('');
  };
  const similar = piece.similar[0];
  const guide = piece.priceGuide;
  const busy = piece.draft === 'waiting' || piece.draft === 'running';

  return (
    <div className="mt-3 grid grid-cols-[72px_minmax(0,1fr)] gap-3 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-4">
      {/* Cut-out */}
      <div className={cn('relative aspect-[4/5] overflow-hidden rounded-2xl bg-paper-deep', piece.photo?.transparent && CHECKER)}>
        {piece.photo ? (
          <Image
            src={piece.photo.url}
            alt={piece.alt ?? piece.name}
            fill
            sizes="96px"
            loader={uploadLoader}
            placeholder={piece.photo.blurDataUrl ? 'blur' : 'empty'}
            blurDataURL={piece.photo.blurDataUrl ?? undefined}
            className={piece.photo.transparent ? 'object-contain p-1.5 drop-shadow-[0_8px_8px_rgba(40,30,20,.2)]' : 'object-cover'}
          />
        ) : (
          <span className="flex h-full items-center justify-center text-stone">
            <ImageIcon className="h-5 w-5" />
          </span>
        )}
        {busy && (
          <motion.span
            aria-hidden
            className="absolute inset-x-0 h-10 bg-[linear-gradient(180deg,transparent,rgba(125,140,110,.35)_45%,rgba(255,255,255,.9)_50%,rgba(125,140,110,.35)_55%,transparent)]"
            animate={{ top: ['-20%', '100%'] }}
            transition={{ duration: 1.3, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
          />
        )}
      </div>

      <div className="min-w-0 space-y-3">
        {/* Name + price */}
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_132px]">
          <AiGlow token={glow} rounded="rounded-xl">
            <label className={smallLabel} htmlFor={`name-${piece.key}`}>
              {t('looks.pieceName')}
            </label>
            <input
              id={`name-${piece.key}`}
              value={piece.name}
              placeholder={busy ? t('looks.draft.running') : t('looks.pieceNamePlaceholder')}
              onChange={(e) => onChange({ name: e.target.value }, ['name'])}
              aria-invalid={!!errors.name || undefined}
              className={cn(inputBase, 'w-full placeholder:text-stone/60', errors.name && 'border-danger/60')}
            />
            {errors.name && <p className="px-1 pt-1 text-[12px] text-danger">{errors.name}</p>}
          </AiGlow>
          <div>
            <label className={smallLabel} htmlFor={`price-${piece.key}`}>
              {t('looks.priceUsd')}
            </label>
            <div className={cn(inputBase, 'flex items-center gap-1 px-0 pl-3 focus-within:border-ink/40', errors.price && 'border-danger/60')}>
              <span className="text-stone">$</span>
              <input
                id={`price-${piece.key}`}
                inputMode="decimal"
                value={piece.price}
                placeholder="0.00"
                onChange={(e) => onChange({ price: e.target.value }, ['price'])}
                aria-invalid={!!errors.price || undefined}
                className="h-full w-full min-w-0 bg-transparent pr-3 tabular-nums outline-none placeholder:text-stone/50"
              />
            </div>
            {errors.price && <p className="px-1 pt-1 text-[12px] text-danger">{errors.price}</p>}
          </div>
        </div>

        {guide && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[12px] text-stone">
            <Sparkles className="h-3 w-3 text-sage-deep" />
            {t('looks.priceGuide', {
              range: guide.minCents === guide.maxCents ? formatPrice(guide.minCents, { compact: true }) : `${formatPrice(guide.minCents, { compact: true })}–${formatPrice(guide.maxCents, { compact: true })}`,
            })}
            <button type="button" onClick={() => onChange({ price: String(guide.medianCents / 100) }, ['price'])} className="font-medium text-ink underline underline-offset-2 hover:no-underline">
              {t('looks.usePrice', { price: formatPrice(guide.medianCents, { compact: true }) })}
            </button>
          </p>
        )}

        {/* Sizes */}
        <div>
          <p className={smallLabel}>{t('looks.sizes')}</p>
          <AiGlow token={glow} rounded="rounded-2xl">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('looks.sizes')}>
              {choices.map((s) => {
                const on = sizes.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleSize(s)}
                    className={cn('h-8 min-w-9 rounded-full px-2.5 text-[12px] font-medium tabular-nums transition active:scale-95', on ? 'bg-ink text-paper' : 'bg-paper-deep text-ink/70 hover:bg-sand')}
                  >
                    {s === 'One Size' ? t('looks.oneSize') : s}
                  </button>
                );
              })}
              <span className="flex h-8 items-center rounded-full bg-paper-deep pl-2.5 pr-1">
                <input
                  value={customSize}
                  onChange={(e) => setCustomSize(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustom();
                    }
                  }}
                  placeholder={t('looks.otherSize')}
                  aria-label={t('looks.otherSize')}
                  className="w-14 bg-transparent text-[12px] outline-none placeholder:text-stone"
                />
                <button type="button" onClick={addCustom} aria-label={t('looks.addSize')} className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white">
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </span>
            </div>
          </AiGlow>
          {errors.sizes && <p className="px-1 pt-1 text-[12px] text-danger">{errors.sizes}</p>}
        </div>

        {/* Stock + colour */}
        <div className="flex flex-wrap items-start gap-3">
          <div>
            <label className={smallLabel} htmlFor={`stock-${piece.key}`}>
              {t('looks.stockPerSize')}
            </label>
            <input
              id={`stock-${piece.key}`}
              type="number"
              min={0}
              inputMode="numeric"
              value={piece.stock}
              placeholder="0"
              onChange={(e) => onChange({ stock: e.target.value }, ['stock'])}
              aria-invalid={!!errors.stock || undefined}
              className={cn(inputBase, 'w-24 tabular-nums', errors.stock && 'border-danger/60')}
            />
          </div>
          <div className="min-w-[150px] flex-1">
            <label className={smallLabel} htmlFor={`colour-${piece.key}`}>
              {t('looks.colour')}
            </label>
            <AiGlow token={glow} rounded="rounded-xl">
              <div className={cn(inputBase, 'flex min-w-0 items-center gap-2 pl-1.5', errors.color && 'border-danger/60')}>
                <input
                  type="color"
                  aria-label={t('looks.pickColour')}
                  value={/^#[0-9a-f]{6}$/i.test(piece.hex) ? piece.hex.toLowerCase() : '#cccccc'}
                  onChange={(e) => onChange({ hex: e.target.value.toUpperCase(), colorTouched: true }, ['color'])}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent"
                />
                <input
                  id={`colour-${piece.key}`}
                  value={piece.color}
                  onChange={(e) => onChange({ color: e.target.value, colorTouched: true }, ['color'])}
                  className="h-full min-w-0 flex-1 bg-transparent outline-none"
                />
              </div>
            </AiGlow>
          </div>
        </div>
        {(errors.stock || errors.color) && <p className="px-1 text-[12px] text-danger">{errors.stock ?? errors.color}</p>}

        {/* Optional longer text, filled by AI */}
        {more ? (
          <div>
            <label className={smallLabel} htmlFor={`desc-${piece.key}`}>
              {t('looks.description')}
            </label>
            <textarea
              id={`desc-${piece.key}`}
              rows={2}
              value={piece.description}
              placeholder={t('looks.descriptionPlaceholder')}
              onChange={(e) => onChange({ description: e.target.value }, ['description'])}
              className={cn(inputBase, 'h-auto w-full py-2 placeholder:text-stone/60', errors.description && 'border-danger/60')}
            />
            {errors.description && <p className="px-1 pt-1 text-[12px] text-danger">{errors.description}</p>}
          </div>
        ) : null}

        {similar && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-paper/80 px-3 py-2 text-[12px]">
            <ProductThumb src={similar.image} art={similar.art} hex={similar.colors[0]?.hex ?? '#CCCCCC'} alt="" sizes="40px" className="h-10 w-9" />
            <span className="min-w-0 flex-1 text-stone">{t('looks.similar', { name: similar.name })}</span>
            <button type="button" onClick={() => onUseSimilar(similar)} className="rounded-full bg-ink px-3 py-1.5 font-medium text-paper transition hover:-translate-y-0.5">
              {t('looks.useSimilar')}
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[12px]">
          <button type="button" onClick={onPickExisting} className="flex items-center gap-1 font-medium text-ink/70 transition hover:text-ink">
            <ArrowLeftRight className="h-3.5 w-3.5" /> {t('looks.useExisting')}
          </button>
          {!more && (
            <button type="button" onClick={() => setMore(true)} className={cn('font-medium transition hover:text-ink', errors.description ? 'text-danger' : 'text-ink/70')}>
              {t('looks.moreDetails')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- A product the store already sells ---------- */

function ExistingBody({
  piece,
  errors,
  onChange,
  onPickExisting,
  onUseNew,
}: {
  piece: BuilderPiece;
  errors: Record<string, string>;
  onChange: (patch: Partial<BuilderPiece>, fields?: string[]) => void;
  onPickExisting: () => void;
  onUseNew: () => void;
}) {
  const t = useT();
  const product = piece.product!;
  return (
    <div className="mt-3 grid grid-cols-[72px_minmax(0,1fr)] gap-3 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-4">
      <ProductThumb src={pickImage(product.images, piece.color)} art={product.art} hex={piece.hex} alt="" sizes="96px" className="aspect-[4/5] h-auto w-full rounded-2xl" />
      <div className="min-w-0">
        <p className="eyebrow truncate !text-[10px] text-stone">{categoryName(t, product.category.slug, product.category.name)}</p>
        <Link href={`/admin/products/${product.id}`} target="_blank" className="block truncate text-[15px] font-medium hover:underline">
          {product.name}
        </Link>
        <p className="text-[13px] tabular-nums text-stone">{formatPrice(product.priceCents)}</p>
        {product.active === false && (
          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-amber-700">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {t('looks.archivedPiece')}
          </p>
        )}

        <p className={cn(smallLabel, 'mt-3')}>
          {t('looks.colour')}: <span className="font-medium text-ink">{piece.color}</span>
        </p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('looks.colour')}>
          {product.colors.map((c) => {
            const on = c.name === piece.color;
            return (
              <button
                key={c.name}
                type="button"
                role="radio"
                aria-checked={on}
                title={c.inStock ? c.name : `${c.name} · ${t('soldOut')}`}
                aria-label={c.name}
                onClick={() => onChange({ color: c.name, hex: c.hex, colorTouched: true }, ['color'])}
                className={cn('relative h-8 w-8 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)] transition active:scale-90', on && 'ring-2 ring-ink ring-offset-2 ring-offset-white', !c.inStock && 'opacity-40')}
                style={{ background: c.hex }}
              >
                {on && <Check className={cn('absolute inset-0 m-auto h-3.5 w-3.5', isLight(c.hex) ? 'text-ink' : 'text-white')} />}
              </button>
            );
          })}
        </div>
        {errors.color && <p className="px-1 pt-1 text-[12px] text-danger">{errors.color}</p>}

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[12px]">
          <button type="button" onClick={onPickExisting} className="flex items-center gap-1 font-medium text-ink/70 transition hover:text-ink">
            <ArrowLeftRight className="h-3.5 w-3.5" /> {t('looks.changeProduct')}
          </button>
          {piece.photo && (
            <button type="button" onClick={onUseNew} className="flex items-center gap-1 font-medium text-ink/70 transition hover:text-ink">
              <ImageIcon className="h-3.5 w-3.5" /> {t('looks.useNewInstead')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
