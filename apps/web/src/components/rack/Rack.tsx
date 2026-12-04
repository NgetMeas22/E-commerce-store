'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
  type MotionValue,
} from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, RotateCw, X } from 'lucide-react';
import type { ProductImage, ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { pickVariant } from '@/lib/variants';
import { useBag } from '@/components/providers/BagProvider';
import { HANG_TOP, MOUNT_ANCHOR, ProductArt, RackMount, hangerRest, hasBackView, mountFor } from '@/components/product/ProductArt';
import { ProductMedia } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { Stage } from '@/components/ui/Overlay';
import { ColorChange } from '@/components/ui/ColorChange';
import { Button } from '@/components/ui/Button';
import { Rating } from '@/components/ui/Misc';
import { WishlistButton } from '@/components/product/WishlistButton';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryName } from '@/lib/i18n';
import { sizeLabel } from '@/components/shop/labels';

export type RackEntry = { key: string; product: ProductListItem; color: string; hex: string };

/** Turn products into rack entries; optionally hang each colourway separately for a colourful rack. */
export function toRackEntries(products: ProductListItem[], expandColors = false, max = 18): RackEntry[] {
  const entries: RackEntry[] = [];
  for (const p of products) {
    const colors = expandColors ? p.colors.filter((c) => c.inStock) : [p.colors.find((c) => c.inStock) ?? p.colors[0]!];
    for (const c of colors) if (c) entries.push({ key: `${p.id}-${c.name}`, product: p, color: c.name, hex: c.hex });
  }
  // Interleave so the same product's colourways aren't all side by side.
  const byProduct = new Map<string, RackEntry[]>();
  for (const e of entries) byProduct.set(e.product.id, [...(byProduct.get(e.product.id) ?? []), e]);
  const out: RackEntry[] = [];
  // Rotate each product's colour queue so neighbouring hangers show different colours.
  const queues = [...byProduct.values()].map((q, i) => [...q.slice(i % q.length), ...q.slice(0, i % q.length)]);
  while (out.length < Math.min(max, entries.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next) out.push(next);
      if (out.length >= max) break;
    }
  }
  return out;
}

const ITEM_W = { base: 210, md: 260 };
/** A rack item's width as CSS; the rail and swing pivot are derived from it so every hook sits on the rail. */
const ITEM_W_CSS = `clamp(${ITEM_W.base}px, 22vw, ${ITEM_W.md}px)`;
const RAIL_H = 5;
const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * THE RACK — garments hanging on a chrome rail.
 * Hover to bring one forward · Click for the spotlight · Double-click to add · Drag (or scroll sideways) to slide.
 */
export function Rack({ entries, className, showHint = true }: { entries: RackEntry[]; className?: string; showHint?: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const xVelocity = useVelocity(x);
  // Garments lean against the direction of travel while the rail moves.
  const lean = useSpring(useTransform(xVelocity, [-2500, 0, 2500], [14, 0, -14], { clamp: true }), { stiffness: 140, damping: 14 });
  const [bounds, setBounds] = useState({ left: 0, right: 0 });
  const dragging = useRef(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const hovered = entries.find((e) => e.key === hoverKey);
  const t = useT();

  useLayoutEffect(() => {
    const measure = () => {
      if (!viewport.current || !track.current) return;
      const overflow = track.current.scrollWidth - viewport.current.clientWidth;
      setBounds({ left: -Math.max(0, overflow), right: 0 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (viewport.current) ro.observe(viewport.current);
    if (track.current) ro.observe(track.current);
    return () => ro.disconnect();
  }, [entries.length]);

  const slideBy = useCallback(
    (dx: number) => {
      const target = Math.max(bounds.left, Math.min(bounds.right, x.get() + dx));
      animate(x, target, { type: 'spring', stiffness: 120, damping: 22 });
    },
    [bounds, x],
  );

  // Horizontal trackpad / shift+wheel scrolling moves the rail.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!dx) return;
      e.preventDefault();
      x.set(Math.max(bounds.left, Math.min(bounds.right, x.get() - dx)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [bounds, x]);

  return (
    <div className={cn('relative select-none', className)}>
      {/* Chrome rail */}
      <div className="pointer-events-none absolute inset-x-0 z-0 h-[5px] rounded-full bg-gradient-to-b from-[#f2f3f5] via-[#9a9ea6] to-[#4a4d53] shadow-[0_6px_18px_rgba(0,0,0,.6)]" style={{ top: hangerRest(ITEM_W_CSS, '12px') }} />
      <div ref={viewport} className="relative overflow-hidden pb-6 pt-3" data-lenis-prevent-wheel>
        <motion.div
          ref={track}
          className="flex w-max cursor-grab touch-pan-y items-start px-[6vw] active:cursor-grabbing"
          style={{ x }}
          drag="x"
          dragConstraints={bounds}
          dragElastic={0.08}
          dragTransition={{ power: 0.28, timeConstant: 320, bounceStiffness: 200, bounceDamping: 26 }}
          onDragStart={() => (dragging.current = true)}
          onDragEnd={() => setTimeout(() => (dragging.current = false), 0)}
        >
          {entries.map((e, i) => (
            <RackItem
              key={e.key}
              entry={e}
              index={i}
              lean={lean}
              dragging={dragging}
              dim={!!hoverKey && hoverKey !== e.key}
              lifted={hoverKey === e.key}
              onHover={(on) => setHoverKey((k) => (on ? e.key : k === e.key ? null : k))}
              onView={() => setViewing(i)}
            />
          ))}
        </motion.div>
      </div>

      {showHint && (
        <div className="mt-1 flex items-center justify-between gap-4 px-[6vw]">
          <div className="relative h-10 min-w-0 flex-1 overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              {hovered ? (
                <motion.p
                  key={hovered.key}
                  className="absolute inset-0 flex items-center gap-3 truncate"
                  initial={{ y: 14, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -14, opacity: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                >
                  <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-white">{hovered.product.name}</span>
                  <span className="font-serif text-[19px] text-[#d9cfb9]">{formatPrice(hovered.product.priceCents)}</span>
                  <span className="hidden truncate text-[12px] text-white/45 sm:inline">{t('shop.rack.lookCloserColour', { color: hovered.color })}</span>
                </motion.p>
              ) : (
                <motion.p
                  key="hint"
                  className="absolute inset-0 flex items-center text-[12px] leading-snug tracking-wide text-white/45 [&:lang(km)]:tracking-normal"
                  initial={{ y: 14, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -14, opacity: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                >
                  <span className="hidden md:inline">{t('shop.rack.hintDesktop')}</span>
                  <span className="line-clamp-2 md:hidden">{t('shop.rack.hintTouch')}</span>
                </motion.p>
              )}
            </AnimatePresence>
          </div>
          <div className="flex shrink-0 gap-2">
            <button onClick={() => slideBy(520)} aria-label={t('shop.rack.slideLeft')} className="glass-dark flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:-translate-x-0.5 hover:bg-white/15 active:scale-90">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button onClick={() => slideBy(-520)} aria-label={t('shop.rack.slideRight')} className="glass-dark flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:translate-x-0.5 hover:bg-white/15 active:scale-90">
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <RackSpotlight entries={entries} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function RackItem({
  entry,
  index,
  lean,
  dragging,
  dim,
  lifted,
  onHover,
  onView,
}: {
  entry: RackEntry;
  index: number;
  lean: MotionValue<number>;
  dragging: React.RefObject<boolean>;
  dim: boolean;
  lifted: boolean;
  onHover: (on: boolean) => void;
  onView: () => void;
}) {
  const bag = useBag();
  const t = useT();
  const { product, hex, color } = entry;
  const garment = useRef<HTMLDivElement>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointer = useRef<{ x: number; t: number } | null>(null);
  // Sway: low damping so it swings and settles like fabric on a hook.
  const swayTarget = useMotionValue(0);
  const sway = useSpring(swayTarget, { stiffness: 90, damping: 5, mass: 1.2 });
  const rotate = useTransform([sway, lean] as MotionValue<number>[], ([s, l]) => (s as number) + (l as number));
  const tagRotate = useTransform(rotate, (r) => r * 1.8 - 4);
  const [flying, setFlying] = useState(false);
  const photo = pickImage(product.images, color);

  const impulse = (velocityX: number) => {
    const angle = Math.max(-16, Math.min(16, velocityX * 0.018));
    swayTarget.set(angle);
    setTimeout(() => swayTarget.set(0), 90);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    const prev = lastPointer.current;
    lastPointer.current = { x: e.clientX, t: now };
    if (!prev) return impulse(e.movementX * 30);
    const vx = ((e.clientX - prev.x) / Math.max(1, now - prev.t)) * 1000;
    if (Math.abs(vx) > 250 && Math.abs(sway.getVelocity()) < 40) impulse(vx);
  };

  const add = async () => {
    const v = pickVariant(product, color);
    if (!v) return;
    setFlying(true);
    await bag.add(v.id, 1, { from: garment.current, art: product.art, color: hex, image: photo?.url, productName: `${product.name} (${v.size})` });
    setTimeout(() => setFlying(false), 650);
  };

  const onClick = () => {
    if (dragging.current) return;
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
      add();
      return;
    }
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null;
      onView();
    }, 260);
  };

  return (
    <motion.div
      className="relative shrink-0"
      style={{ width: ITEM_W_CSS, zIndex: lifted ? 20 : 1 }}
      initial={{ opacity: 0, y: -40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: Math.min(index, 8) * 0.06, type: 'spring', stiffness: 180, damping: 16 }}
    >
      {/* Neighbours step back while one piece is pulled forward */}
      <motion.div
        animate={{ opacity: dim ? 0.42 : 1, filter: dim ? 'blur(1.2px) saturate(0.7)' : 'blur(0px) saturate(1)', scale: dim ? 0.97 : 1 }}
        transition={{ duration: 0.4, ease: EASE }}
      >
        <motion.div className="relative" style={{ rotate, transformOrigin: `50% ${hangerRest(ITEM_W_CSS, `${RAIL_H / 2}px`)}` }}>
          <motion.button
            type="button"
            onPointerEnter={(e) => {
              lastPointer.current = null;
              onHover(true);
              if (e.pointerType === 'mouse') impulse((e.movementX || 1) * 40);
            }}
            onPointerLeave={() => onHover(false)}
            onFocus={() => onHover(true)}
            onBlur={() => onHover(false)}
            onPointerMove={onPointerMove}
            onClick={onClick}
            onKeyDown={(e) => {
              if (e.key.toLowerCase() === 'a') {
                e.preventDefault();
                add();
              }
            }}
            aria-label={t('shop.rack.itemLabel', { name: product.name, color, price: formatPrice(product.priceCents, { compact: true }) })}
            style={{ transformOrigin: `50% ${hangerRest(ITEM_W_CSS, `${RAIL_H / 2}px`)}` }}
            className="group relative block w-full rounded-3xl outline-offset-4"
            animate={
              flying
                ? { y: [0, -40, -30], scale: [1, 0.92, 0.9], opacity: [1, 0, 0] }
                : { y: lifted ? -6 : 0, scale: lifted ? 1.05 : 1, opacity: 1 }
            }
            transition={flying ? { duration: 0.5, times: [0, 0.6, 1] } : { type: 'spring', stiffness: 260, damping: 18 }}
          >
            {/* Soft light pooled behind the piece so black items stay readable on the dark wall */}
            <span aria-hidden className="pointer-events-none absolute inset-x-[-8%] bottom-[8%] top-[24%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(255,250,240,.26),rgba(255,250,240,.08)_60%,transparent)]" />
            <div
              ref={garment}
              className={cn(
                'pointer-events-none mx-auto w-full transition-[filter] duration-500',
                lifted ? 'drop-shadow-[0_44px_36px_rgba(0,0,0,.7)]' : 'drop-shadow-[0_30px_30px_rgba(0,0,0,.55)]',
              )}
            >
              <HungPiece product={product} color={color} hex={hex} photo={photo} sizes="(min-width: 768px) 260px, 210px" />
            </div>
            {/* Paper price tag hung off the right side so it never hides the garment or hardware */}
            <motion.div
              className="pointer-events-none absolute right-[2%] top-[13%] z-30 w-[56px] origin-top rounded-[4px] bg-tag px-1.5 pb-1.5 pt-2.5 text-center text-ink shadow-[0_10px_20px_rgba(0,0,0,.4)] ring-1 ring-black/10 md:w-[62px]"
              style={{ rotate: tagRotate }}
            >
              <span aria-hidden className="absolute -top-3 left-1/2 h-3 w-px -translate-x-1/2 bg-white/45" />
              <span className="absolute left-1/2 top-1 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-stage/80" />
              <span className="block font-serif text-[9px] uppercase leading-none tracking-wider">Krama</span>
              <span className="mt-0.5 block truncate text-[7px] text-stone">{product.name}</span>
              <span className="mx-auto mt-1 block h-px w-5 bg-ink/35" />
              <span className="mt-0.5 block font-serif text-[17px] leading-none md:text-[19px]">{formatPrice(product.priceCents, { compact: true })}</span>
            </motion.div>
          </motion.button>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

/**
 * A product hung on its matching hardware (suit hanger inside tops, clip hanger on bottoms,
 * S-hook on bags, peg on small items; full wooden hanger above a framed photo card).
 */
function HungPiece({
  product,
  color,
  hex,
  photo: photoProp,
  view = 'front',
  sizes,
  title,
}: {
  product: ProductListItem;
  color: string;
  hex: string;
  photo?: ProductImage | null;
  view?: 'front' | 'back';
  sizes: string;
  title?: string;
}) {
  const photo = photoProp === undefined ? pickImage(product.images, color) : photoProp;
  const framed = !!photo && !photo.transparent;
  const mount = mountFor(product.art);

  // Align the item's top edge with the mount's anchor in 400-wide item units.
  const marginTop = framed
    ? '25%'
    : photo?.transparent
      ? `${mount === 'suit' ? 7 : mount === 'hook' ? 9.5 : mount === 'clip' ? 13 : 14.5}%`
      : `${(((MOUNT_ANCHOR[mount] - (HANG_TOP[product.art] ?? 48)) / 400) * 100).toFixed(2)}%`;

  return (
    <div className="relative flow-root w-full">
      {!framed && <RackMount mount={mount} layer="back" art={product.art} className="absolute inset-x-0 top-0 z-0" />}
      <div
        style={{ marginTop }}
        className={cn(
          'relative z-10',
          framed
            ? 'mx-auto aspect-[4/5] w-[84%] overflow-hidden rounded-[18px] bg-stage-2 ring-1 ring-white/15'
            : photo?.transparent
              ? 'aspect-[10/11] w-full'
              : 'aspect-[400/440] w-full',
        )}
      >
        {view === 'back' && !photo ? (
          <ProductArt kind={product.art} color={hex} view="back" shadow={false} title={title} />
        ) : (
          <ProductMedia product={product} color={color} hex={hex} image={photo} fit={framed ? 'cover' : 'contain'} shadow={false} sizes={sizes} title={title} />
        )}
        {framed && <span className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/35 to-transparent" />}
      </div>
      <RackMount mount={framed ? 'suit' : mount} layer="front" art={product.art} visibleHanger={framed} className="absolute inset-x-0 top-0 z-20" />
    </div>
  );
}

/* --------------------------------- Spotlight --------------------------------- */

/**
 * Click-to-view: the piece is taken off the rack and hung alone under a spotlight. It swings in on
 * its hanger, colour tags hang beside it on strings, neighbours wait in the dark at either side,
 * and a Front / Back toggle turns it round on the hook.
 */
function RackSpotlight({ entries, index, onIndex, onClose }: { entries: RackEntry[]; index: number | null; onIndex: (i: number) => void; onClose: () => void }) {
  const entry = index !== null ? entries[index] : undefined;
  const t = useT();
  return (
    <Stage open={!!entry} onClose={onClose} label={entry ? t('shop.rack.spotlightNamed', { name: entry.product.name }) : t('shop.rack.spotlight')} className="bg-stage text-white">
      {entry && index !== null && <SpotlightBody entries={entries} index={index} onIndex={onIndex} onClose={onClose} />}
    </Stage>
  );
}

const RAIL_TOP = 'top-[clamp(84px,13vh,130px)]';
const RAIL_TOP_CSS = 'clamp(84px, 13vh, 130px)';
const SPOT_W = 'min(43vh, 72vw, 470px)';
const GHOST_W = 'min(22vh, 200px)';
/** Top of a hung piece whose hanger rests on the spotlight rail. */
const hungTop = (width: string) => `calc(${RAIL_TOP_CSS} - ${hangerRest(width)})`;

function SpotlightBody({ entries, index, onIndex, onClose }: { entries: RackEntry[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const bag = useBag();
  const reduce = useReducedMotion();
  const t = useT();
  const entry = entries[index]!;
  const { product } = entry;
  const [dir, setDir] = useState(0);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const color = picked[entry.key] ?? entry.color;
  const hex = product.colors.find((c) => c.name === color)?.hex ?? entry.hex;
  const [size, setSize] = useState<string | undefined>(() => pickVariant(product, color)?.size);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const artRef = useRef<HTMLDivElement>(null);
  const photo = pickImage(product.images, color);
  const canTurn = !photo && hasBackView(product.art);
  const variant = product.variants.find((v) => v.color === color && v.size === size && v.stock > 0);
  const n = entries.length;
  const prev = entries[(index - 1 + n) % n]!;
  const next = entries[(index + 1) % n]!;

  useEffect(() => {
    setSize(pickVariant(product, color)?.size);
  }, [product, color]);
  useEffect(() => setSide('front'), [entry.key]);

  // Pendulum: nudges decay slowly, like a hanger on a rail.
  const swingTarget = useMotionValue(0);
  const swing = useSpring(swingTarget, { stiffness: 70, damping: 4.5, mass: 1.3 });
  const impulse = useCallback(
    (deg: number) => {
      if (reduce) return;
      swingTarget.set(deg);
      setTimeout(() => swingTarget.set(0), 110);
    },
    [reduce, swingTarget],
  );
  const last = useRef<{ x: number; t: number } | null>(null);

  const go = useCallback(
    (d: number) => {
      setDir(d);
      onIndex((index + d + n) % n);
    },
    [index, n, onIndex],
  );
  const pickColor = (c: string) => {
    setPicked((p) => ({ ...p, [entry.key]: c }));
    impulse(7);
  };
  const turn = () => {
    setSide((s) => (s === 'front' ? 'back' : 'front'));
    impulse(-5);
  };
  const add = async () => {
    if (!variant) return;
    await bag.add(variant.id, 1, { from: artRef.current, art: product.art, color: hex, image: photo?.url, productName: `${product.name} (${variant.size})` });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key.toLowerCase() === 'f' && canTurn) turn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const sizes = product.sizes.map((s) => ({ s, ok: product.variants.some((v) => v.color === color && v.size === s && v.stock > 0) }));

  return (
    <div className="absolute inset-0">
      {/* Spotlight cone + floor */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-10%] h-[90%] w-[min(900px,120vw)] -translate-x-1/2 bg-[radial-gradient(ellipse_at_50%_0%,rgba(255,250,235,.16)_0%,rgba(255,250,235,.05)_40%,rgba(255,255,255,0)_70%)]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1.2 }}
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[30%] bg-gradient-to-t from-black/70 to-transparent" />

      {/* Rail */}
      <motion.div
        aria-hidden
        className={cn('pointer-events-none absolute inset-x-0 h-[5px] bg-gradient-to-b from-[#f2f3f5] via-[#9a9ea6] to-[#4a4d53] shadow-[0_6px_18px_rgba(0,0,0,.6)]', RAIL_TOP)}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.8, ease: EASE }}
      />

      {/* Top bar */}
      <div className="absolute inset-x-4 top-4 z-30 flex items-center justify-between md:inset-x-8 md:top-6">
        <p className="eyebrow min-w-0 text-white/50">
          {t('shop.rack.title')} · <span className="tabular-nums text-white">{String(index + 1).padStart(2, '0')}</span> / {String(n).padStart(2, '0')}
        </p>
        <button onClick={onClose} className="group glass-dark flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition hover:bg-white/15 active:scale-95">
          {t('close')} <X className="h-4 w-4 transition-transform group-hover:rotate-90" />
        </button>
      </div>

      {/* Neighbours waiting in the dark */}
      {[
        { e: prev, side: 'left' as const, d: -1 },
        { e: next, side: 'right' as const, d: 1 },
      ].map(({ e, side: s, d }) => (
        <button
          key={`${s}-${e.key}`}
          type="button"
          onClick={() => go(d)}
          aria-label={t(d < 0 ? 'shop.rack.prevNamed' : 'shop.rack.nextNamed', { name: e.product.name })}
          className={cn(
            'group/ghost absolute z-10 hidden w-[min(22vh,200px)] origin-top opacity-25 blur-[3px] transition duration-500 hover:opacity-60 hover:blur-[1px] md:block',
            s === 'left' ? 'left-[7vw] -rotate-3' : 'right-[7vw] rotate-3',
          )}
          style={{ top: hungTop(GHOST_W) }}
        >
          <HungPiece product={e.product} color={e.color} hex={e.hex} sizes="200px" />
        </button>
      ))}

      {/* Prev / next */}
      {[-1, 1].map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => go(d)}
          aria-label={t(d < 0 ? 'shop.prevPiece' : 'shop.nextPiece')}
          className={cn(
            'glass-dark absolute top-[42%] z-30 flex h-12 w-12 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90',
            d < 0 ? 'left-3 hover:-translate-x-0.5 md:left-8' : 'right-3 hover:translate-x-0.5 md:right-8',
          )}
        >
          {d < 0 ? <ArrowLeft className="h-5 w-5" /> : <ArrowRight className="h-5 w-5" />}
        </button>
      ))}

      {/* The hung piece */}
      <div className="absolute left-1/2 z-20 w-[min(43vh,72vw,470px)] -translate-x-1/2" style={{ top: hungTop(SPOT_W) }}>
        <AnimatePresence mode="popLayout" custom={dir} initial>
          <motion.div
            key={entry.key}
            custom={dir}
            className="relative origin-top"
            variants={{
              enter: (d: number) => (d === 0 ? { y: reduce ? 0 : -90, opacity: 0, rotate: reduce ? 0 : 9 } : { x: d * 460, opacity: 0, rotate: reduce ? 0 : -d * 16 }),
              center: { x: 0, y: 0, opacity: 1, rotate: 0 },
              exit: (d: number) => ({ x: -d * 460, opacity: 0, rotate: reduce ? 0 : d * 12 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{
              x: { type: 'spring', stiffness: 120, damping: 20 },
              y: { type: 'spring', stiffness: 160, damping: 14 },
              opacity: { duration: 0.35 },
              // Under-damped: it swings past centre a few times before it settles.
              rotate: { type: 'spring', stiffness: 60, damping: 5, mass: 1.2 },
            }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.3}
            onDragEnd={(_, info) => {
              if (info.offset.x < -70 || info.velocity.x < -500) go(1);
              else if (info.offset.x > 70 || info.velocity.x > 500) go(-1);
            }}
          >
            <motion.div
              className="relative cursor-grab active:cursor-grabbing"
              style={{ rotate: swing, transformOrigin: `50% ${hangerRest(SPOT_W, `${RAIL_H / 2}px`)}` }}
              onPointerMove={(e) => {
                if (e.pointerType !== 'mouse') return;
                const now = performance.now();
                const p = last.current;
                last.current = { x: e.clientX, t: now };
                if (!p) return;
                const vx = ((e.clientX - p.x) / Math.max(1, now - p.t)) * 1000;
                if (Math.abs(vx) > 300 && Math.abs(swing.getVelocity()) < 30) impulse(Math.max(-8, Math.min(8, vx * 0.008)));
              }}
              onPointerLeave={() => (last.current = null)}
            >
              {/* Turns round on the hook; a new colour spins in with a wash of that colour behind it */}
              <ColorChange value={color} hex={hex}>
              <div className="[perspective:1400px]">
                <motion.div
                  className="relative [transform-style:preserve-3d]"
                  animate={{ rotateY: side === 'back' ? 180 : 0 }}
                  transition={{ type: 'spring', stiffness: 90, damping: 15 }}
                >
                  <div ref={artRef} className="drop-shadow-[0_50px_50px_rgba(0,0,0,.7)] [backface-visibility:hidden]">
                    <HungPiece product={product} color={color} hex={hex} photo={photo} sizes="420px" title={t('shop.nameInColor', { name: product.name, color })} />
                  </div>
                  {canTurn && (
                    <div className="absolute inset-0 drop-shadow-[0_50px_50px_rgba(0,0,0,.7)] [backface-visibility:hidden] [transform:rotateY(180deg)]">
                      <HungPiece product={product} color={color} hex={hex} photo={null} view="back" sizes="420px" title={t('shop.backOf', { name: product.name, color })} />
                    </div>
                  )}
                </motion.div>
              </div>
              </ColorChange>
            </motion.div>

            {/* Colour tags hanging from the rail on strings */}
            {product.colors.length > 1 && (
              <div className="absolute left-full top-0 hidden gap-3 md:flex" role="radiogroup" aria-label={t('colour')}>
                {product.colors.map((c, i) => (
                  <ColourTag key={c.name} name={c.name} hex={c.hex} active={c.name === color} soldOut={!c.inStock} index={i} onPick={() => pickColor(c.name)} />
                ))}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Details dock */}
      <div className="absolute inset-x-0 bottom-0 z-30 px-4 pb-5 md:pb-8">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={entry.product.id} className="text-center" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE }}>
            <p className="eyebrow text-white/45">{categoryName(t, product.category.slug, product.category.name)}</p>
            <h2 className="display mt-1.5 text-[clamp(30px,4.4vw,60px)] uppercase">{product.name}</h2>
            <div className="mt-2 flex items-center justify-center gap-3 text-[14px]">
              <span className="font-serif text-[22px] text-[#d9cfb9]">{formatPrice(product.priceCents)}</span>
              <span className="text-white/40">·</span>
              <span className="text-white/70">{color}</span>
              <Rating value={product.rating} count={product.ratingCount} className="hidden text-white/50 sm:inline-flex [&_span]:text-white [&_svg]:fill-white [&_svg]:text-white" />
            </div>
          </motion.div>
        </AnimatePresence>
        {/* Phones: the colour tags sit in a row here instead of hanging beside the piece */}
        {product.colors.length > 1 && (
          <div className="mt-3 flex flex-wrap justify-center gap-2 md:hidden" role="radiogroup" aria-label={t('colour')}>
            {product.colors.map((c) => (
              <button
                key={c.name}
                type="button"
                role="radio"
                aria-checked={c.name === color}
                aria-label={c.inStock ? c.name : t('shop.colourSoldOut', { name: c.name })}
                onClick={() => pickColor(c.name)}
                className={cn('relative h-10 w-7 rounded-[4px] ring-1 transition active:scale-90', c.name === color ? 'ring-2 ring-white' : 'ring-white/20', !c.inStock && 'opacity-40')}
                style={{ background: c.hex }}
              >
                <span className="absolute left-1/2 top-1 h-1 w-1 -translate-x-1/2 rounded-full bg-stage/80" />
              </button>
            ))}
          </div>
        )}
        <div className="glass-dark mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-[26px] p-2 md:rounded-full">
          {canTurn && (
            <div className="flex rounded-full bg-white/5 p-1" role="radiogroup" aria-label={t('shop.rack.side')}>
              {(['front', 'back'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={side === s}
                  onClick={() => side !== s && turn()}
                  className={cn('relative h-8 rounded-full px-3.5 text-[12px] font-medium transition-colors', side === s ? 'text-ink' : 'text-white/70 hover:text-white')}
                >
                  {side === s && <motion.span layoutId="spot-side" className="absolute inset-0 rounded-full bg-white" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                  <span className="relative">{t(s === 'front' ? 'shop.rack.front' : 'shop.rack.back')}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-1" role="radiogroup" aria-label={t('size')}>
            {sizes.map(({ s, ok }) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={size === s}
                aria-disabled={!ok}
                onClick={() => ok && setSize(s)}
                className={cn(
                  'h-9 min-w-9 rounded-full px-2.5 text-[12px] font-medium tabular-nums transition duration-200',
                  size === s ? 'bg-white text-ink' : ok ? 'bg-white/8 text-white hover:-translate-y-0.5 hover:bg-white/15' : 'cursor-not-allowed text-white/25 line-through',
                )}
              >
                {sizeLabel(t, s)}
              </button>
            ))}
          </div>
          <Button variant="light" onClick={add} disabled={!variant} loading={variant ? bag.pending.has(variant.id) : false} className="group/add">
            {variant ? t('shop.addToBagPrice', { price: formatPrice(product.priceCents, { compact: true }) }) : t('shop.selectSize')}
          </Button>
          <WishlistButton product={product} className="!border-white/15 !bg-white/10 !text-white" />
        </div>
        <div className="mt-3 flex items-center justify-center gap-5 text-[12px] text-white/50">
          {canTurn && (
            <button type="button" onClick={turn} className="hidden items-center gap-1.5 transition hover:text-white md:inline-flex">
              <RotateCw className="h-3.5 w-3.5" /> {t('shop.rack.turn')}
            </button>
          )}
          <Link href={`/product/${product.slug}?color=${encodeURIComponent(color)}`} className="group/fd inline-flex items-center gap-1 py-1.5 transition hover:text-white">
            {t('shop.viewFullDetails')} <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover/fd:-translate-y-0.5 group-hover/fd:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

/** A paper colour tag on a string; it swings when touched and drops lower when chosen. */
function ColourTag({ name, hex, active, soldOut, index, onPick }: { name: string; hex: string; active: boolean; soldOut: boolean; index: number; onPick: () => void }) {
  const target = useMotionValue(0);
  const rot = useSpring(target, { stiffness: 120, damping: 5 });
  const nudge = (d: number) => {
    target.set(d);
    setTimeout(() => target.set(0), 90);
  };
  const t = useT();
  const stringLen = 46 + (index % 3) * 18 + (active ? 26 : 0);
  return (
    <motion.button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={soldOut ? t('shop.colourSoldOut', { name }) : name}
      title={name}
      onClick={() => {
        onPick();
        nudge(14);
      }}
      onPointerEnter={() => nudge(index % 2 ? -10 : 10)}
      className="group/tag relative flex origin-top flex-col items-center outline-offset-2"
      style={{ rotate: rot }}
      initial={{ y: -30, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ delay: 0.3 + index * 0.08, type: 'spring', stiffness: 200, damping: 14 }}
    >
      <motion.span className="block w-px bg-white/35" animate={{ height: stringLen }} transition={{ type: 'spring', stiffness: 200, damping: 18 }} />
      <span
        className={cn(
          'relative block h-[46px] w-[30px] rounded-[5px] shadow-[0_10px_18px_-6px_rgba(0,0,0,.7)] ring-1 transition-transform duration-300 group-hover/tag:scale-110 md:h-[54px] md:w-[34px]',
          active ? 'ring-2 ring-white' : 'ring-white/15',
          soldOut && 'opacity-40',
        )}
        style={{ background: `linear-gradient(160deg, ${hex} 0%, ${hex} 60%, rgba(0,0,0,.25) 140%)` }}
      >
        <span className="absolute left-1/2 top-1.5 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-stage/80 ring-1 ring-white/30" />
      </span>
      <span className={cn('mt-1.5 whitespace-nowrap text-[10px] transition-opacity', active ? 'text-white opacity-100' : 'text-white/60 opacity-0 group-hover/tag:opacity-100')}>{name}</span>
    </motion.button>
  );
}

export function RackSkeleton() {
  return (
    <div className="flex gap-10 overflow-hidden px-[6vw] pt-6">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-[300px] w-[220px] shrink-0 animate-pulse rounded-3xl bg-white/5" />
      ))}
    </div>
  );
}
