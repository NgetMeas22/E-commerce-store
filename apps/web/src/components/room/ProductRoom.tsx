'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useAnimationFrame, useInView, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Move3d, Pause, Play, RotateCw, X } from 'lucide-react';
import type { ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { pickImage } from '@/lib/media';
import { useBag } from '@/components/providers/BagProvider';
import { ProductArt, hasBackView } from '@/components/product/ProductArt';
import { ProductMedia } from '@/components/product/ProductMedia';
import { WishlistButton } from '@/components/product/WishlistButton';
import { toRackEntries, type RackEntry } from '@/components/rack/Rack';
import { Swatches } from '@/components/ui/Selectors';
import { ColorChange } from '@/components/ui/ColorChange';
import { Button } from '@/components/ui/Button';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryName, type TranslationKey } from '@/lib/i18n';
import { sizeLabel } from '@/components/shop/labels';

const EASE = [0.16, 1, 0.3, 1] as const;
const pad = (n: number) => String(n).padStart(2, '0');
/** How long each room-full of pieces stays before the next one drifts in. */
const ROTATE_MS = 9000;
/** Above this many sets the pager shows "3 / 14" instead of a dot per set. */
const MAX_DOTS = 14;

/** Where each item floats: % of the stage, depth in px (negative = further away), and a resting roll. */
type Spot = { x: number; y: number; z: number; r: number };
const DESKTOP: Spot[] = [
  { x: 60, y: 31, z: 40, r: -9 },
  { x: 80, y: 21, z: -240, r: 8 },
  { x: 93, y: 47, z: -430, r: -5 },
  { x: 72, y: 62, z: 150, r: 6 },
  { x: 90, y: 81, z: -110, r: -12 },
  { x: 50, y: 74, z: -200, r: 10 },
  { x: 58, y: 9, z: -600, r: -4 },
  { x: 22, y: 82, z: -420, r: 12 },
  { x: 98, y: 9, z: -760, r: 4 },
];
const MOBILE: Spot[] = [
  { x: 30, y: 54, z: 60, r: -8 },
  { x: 74, y: 47, z: -180, r: 8 },
  { x: 64, y: 72, z: 120, r: 6 },
  { x: 22, y: 82, z: -280, r: -10 },
  { x: 84, y: 88, z: -420, r: 10 },
  { x: 52, y: 37, z: -560, r: -4 },
];

/** The item inside the 400×440 drawing (fractions): crops away empty canvas so every kind frames tightly. */
type Frame = { x: number; y: number; w: number; h: number };
const FRAMES: Record<string, Frame> = {
  sneaker: { x: 0.09, y: 0.34, w: 0.83, h: 0.4 },
  runner: { x: 0.1, y: 0.36, w: 0.82, h: 0.41 },
  boot: { x: 0.13, y: 0.08, w: 0.78, h: 0.69 },
  tee: { x: 0.12, y: 0.1, w: 0.76, h: 0.84 },
  ringer: { x: 0.12, y: 0.1, w: 0.76, h: 0.84 },
  polo: { x: 0.12, y: 0.1, w: 0.76, h: 0.84 },
  shirt: { x: 0.11, y: 0.1, w: 0.78, h: 0.85 },
  sweater: { x: 0.11, y: 0.1, w: 0.78, h: 0.85 },
  hoodie: { x: 0.11, y: 0.01, w: 0.78, h: 0.94 },
  jacket: { x: 0.11, y: 0.1, w: 0.78, h: 0.85 },
  coat: { x: 0.11, y: 0.1, w: 0.78, h: 0.9 },
  trousers: { x: 0.26, y: 0.07, w: 0.48, h: 0.91 },
  jeans: { x: 0.26, y: 0.07, w: 0.48, h: 0.91 },
  shorts: { x: 0.24, y: 0.19, w: 0.52, h: 0.53 },
  tote: { x: 0.17, y: 0.08, w: 0.66, h: 0.87 },
  backpack: { x: 0.24, y: 0.07, w: 0.52, h: 0.86 },
  crossbody: { x: 0.22, y: 0.06, w: 0.56, h: 0.82 },
  watch: { x: 0.34, y: 0.04, w: 0.43, h: 0.92 },
  cap: { x: 0.15, y: 0.26, w: 0.82, h: 0.43 },
  beanie: { x: 0.17, y: 0.19, w: 0.66, h: 0.61 },
  sunglasses: { x: 0.02, y: 0.36, w: 0.96, h: 0.35 },
  belt: { x: 0.14, y: 0.21, w: 0.72, h: 0.66 },
};
const frameOf = (art: string) => FRAMES[art] ?? { x: 0.1, y: 0.08, w: 0.8, h: 0.85 };

/** Height / width of an item's box: its photo's shape, or the cropped drawing. */
function aspectOf(entry: RackEntry) {
  const photo = pickImage(entry.product.images, entry.color);
  if (photo) return photo.transparent && photo.width && photo.height ? photo.height / photo.width : 1.25;
  const f = frameOf(entry.product.art);
  return (f.h * 440) / (f.w * 400);
}

/** Size label (a translation key) and grid layout for the size system a product uses. */
function sizeSystem(sizes: string[]): { label: TranslationKey | null; cols: number } {
  if (sizes.length === 1 && /one size/i.test(sizes[0]!)) return { label: null, cols: 1 };
  const numbers = sizes.every((s) => /^\d+$/.test(s));
  if (numbers && Number(sizes[0]) >= 35) return { label: 'shop.room.shoeSize', cols: 4 };
  if (numbers) return { label: 'shop.room.waist', cols: 5 };
  return { label: 'size', cols: 5 };
}

/** The item drawn edge to edge in its box: a cut-out photo, a framed photo card, or the cropped drawing (front or back). */
function RoomArt({ entry, color, hex, flip, back }: { entry: RackEntry; color?: string; hex?: string; flip?: boolean; back?: boolean }) {
  const t = useT();
  const c = color ?? entry.color;
  const h = hex ?? entry.hex;
  const photo = pickImage(entry.product.images, c);
  if (photo) {
    return (
      <span
        className={cn('relative block w-full', flip && photo.transparent && '-scale-x-100', !photo.transparent && 'overflow-hidden rounded-[20px] shadow-[0_24px_50px_-24px_rgba(30,26,20,.45)]')}
        style={{ aspectRatio: `1 / ${aspectOf({ ...entry, color: c }).toFixed(3)}` }}
      >
        <ProductMedia product={entry.product} image={photo} hex={h} fit={photo.transparent ? 'contain' : 'cover'} shadow={false} sizes="(min-width: 768px) 40vw, 80vw" />
      </span>
    );
  }
  const f = frameOf(entry.product.art);
  const art = (view: 'front' | 'back') => (
    <span className="absolute" style={{ left: `${(-f.x / f.w) * 100}%`, top: `${(-f.y / f.h) * 100}%`, width: `${100 / f.w}%`, aspectRatio: '400 / 440' }}>
      <ProductArt kind={entry.product.art} color={h} view={view} shadow={false} title={t(view === 'back' ? 'shop.nameInColorBack' : 'shop.nameInColor', { name: entry.product.name, color: c })} />
    </span>
  );
  const box = { aspectRatio: `${(f.w * 400).toFixed(1)} / ${(f.h * 440).toFixed(1)}` };
  if (back === undefined) {
    return (
      <span className={cn('relative block w-full', flip && '-scale-x-100')} style={box}>
        {art('front')}
      </span>
    );
  }
  // Close-up of a garment: front and back faces, turned in 3D.
  return (
    <motion.span
      className="relative block w-full [transform-style:preserve-3d]"
      style={box}
      animate={{ rotateY: back ? 180 : 0 }}
      transition={{ type: 'spring', stiffness: 80, damping: 14 }}
    >
      <span className="absolute inset-0 overflow-visible [backface-visibility:hidden]">{art('front')}</span>
      <span className="absolute inset-0 overflow-visible [backface-visibility:hidden] [transform:rotateY(180deg)]">{art('back')}</span>
    </motion.span>
  );
}

/** One item per product, cycling through categories, for a mixed room (Shop all). */
function mixedEntries(products: ProductListItem[], max: number): RackEntry[] {
  const byCat = new Map<string, ProductListItem[]>();
  for (const p of products) byCat.set(p.category.slug, [...(byCat.get(p.category.slug) ?? []), p]);
  const queues = [...byCat.values()];
  const out: RackEntry[] = [];
  while (out.length < max && queues.some((q) => q.length)) {
    for (const q of queues) {
      const p = q.shift();
      const c = p && (p.colors.find((x) => x.inStock) ?? p.colors[0]);
      if (p && c) out.push({ key: `${p.id}-${c.name}`, product: p, color: c.name, hex: c.hex });
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Soft background per category, so each room has its own light. */
const TONES: Record<string, [string, string, string]> = {
  tops: ['#fffaf3', '#f3ece1', '#e6dccb'],
  bottoms: ['#fafbf6', '#eceee5', '#d9dccf'],
  outerwear: ['#f7f6f4', '#e9e7e3', '#d6d3cd'],
  shoes: ['#ffffff', '#f1f1ee', '#e4e3df'],
  bags: ['#f9fbf5', '#e9eee1', '#cfd6c3'],
  watches: ['#f8f8f9', '#e8e9ec', '#d3d5da'],
  accessories: ['#fffaf2', '#f4ecdf', '#e6dccb'],
  /** Outfits: a soft sage studio, the colour of the outfit pages. */
  outfits: ['#fbfcf8', '#eef0e8', '#dde2d4'],
};

/**
 * A 3D product room: items float in a real 3D space (CSS perspective, each at its own depth). The room tilts
 * with the pointer and a soft light follows it, far items fall out of focus, the hovered item names itself in
 * giant type, and a click flies it forward into a close-up with colours, sizes, add-to-bag, drag-to-turn and,
 * for garments, a turn to see the back.
 *
 * The room holds a fixed number of spots, so a catalogue bigger than that is shown one room-full at a time: every
 * few seconds the pieces drift forward and fade while the next set floats in from the back. It pauses while a piece
 * is hovered or open, while the room is off screen or the tab is hidden, and never runs with reduced motion.
 */
export function ProductRoom({
  products,
  title,
  tone,
  mixed,
  className,
}: {
  products: ProductListItem[];
  /** e.g. "The Shoe Room". */
  title: string;
  /** Category slug for the background tint. */
  tone?: string;
  /** One item per product across categories (Shop all) instead of every colourway. */
  mixed?: boolean;
  className?: string;
}) {
  const desktop = useMediaQuery('(min-width: 768px)', true);
  const reduce = useReducedMotion();
  const bag = useBag();
  const t = useT();
  const spots = desktop ? DESKTOP : MOBILE;
  const entries = useMemo(() => (mixed ? mixedEntries(products, Infinity) : toRackEntries(products, true, Infinity)), [products, mixed]);
  const perRoom = Math.min(spots.length, entries.length);
  const pages = Math.max(1, Math.ceil(entries.length / spots.length));
  const [pageState, setPage] = useState(0);
  const page = pageState % pages;
  // The pieces in the room now. The last set is topped up from the start, so every spot is filled.
  const visible = useMemo(() => Array.from({ length: perRoom }, (_, j) => (page * spots.length + j) % entries.length), [page, perRoom, spots.length, entries.length]);
  const [current, setCurrent] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [color, setColor] = useState('');
  const [size, setSize] = useState<string | undefined>();
  const [back, setBack] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const seen = useInView(sectionRef, { once: true, amount: 0.2 });
  const onScreen = useInView(sectionRef, { amount: 0.35 });
  const [playing, setPlaying] = useState(true);
  const [tabHidden, setTabHidden] = useState(false);
  const [stage, setStage] = useState({ w: 1200, h: 680 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pointer → room tilt (parallax comes from the 3D scene itself) and a light that follows it.
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const sx = useSpring(nx, { stiffness: 60, damping: 18 });
  const sy = useSpring(ny, { stiffness: 60, damping: 18 });
  const tiltScale = focus === null ? 1 : 0.25;
  const rotateY = useTransform(sx, (v) => v * 7 * tiltScale);
  const rotateX = useTransform(sy, (v) => v * -5 * tiltScale);
  const lightX = useTransform(sx, (v) => `${50 + v * 40}%`);
  const lightY = useTransform(sy, (v) => `${40 + v * 35}%`);
  const light = useMotionTemplate`radial-gradient(700px circle at ${lightX} ${lightY}, rgba(255,255,255,.75), rgba(255,255,255,0) 60%)`;

  const shown = focus ?? hover ?? current;
  const entry = entries[shown] ?? entries[0];
  const focused = focus !== null ? entries[focus] : undefined;

  // Auto-rotation progress (0 → 1), advanced per frame below; the pager's active dot fills with it.
  const progress = useMotionValue(0);
  const goPage = useCallback(
    (to: number) => {
      const next = ((to % pages) + pages) % pages;
      setPage(next);
      setCurrent((next * spots.length) % Math.max(1, entries.length));
      setHover(null);
      progress.set(0);
    },
    [pages, spots.length, entries.length, progress],
  );

  const openAt = useCallback(
    (i: number) => {
      const e = entries[i];
      if (!e) return;
      // Stepping past this set in the close-up brings in the set that holds the piece.
      if (!visible.includes(i)) setPage(Math.floor(i / spots.length));
      setFocus(i);
      setCurrent(i);
      setColor(e.color);
      setBack(false);
      const sizes = e.product.sizes;
      setSize(sizes.length === 1 ? sizes[0] : undefined);
    },
    [entries, visible, spots.length],
  );
  const step = useCallback((d: number) => openAt(((focus ?? current) + d + entries.length) % entries.length), [openAt, focus, current, entries.length]);

  // Auto-rotation only advances while nobody is looking at a piece.
  const rotating = pages > 1 && !reduce;
  const paused = !playing || focus !== null || hover !== null || !onScreen || tabHidden;
  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useAnimationFrame((_, delta) => {
    if (!rotating || paused) return;
    const next = progress.get() + Math.min(delta, 100) / ROTATE_MS;
    if (next < 1) progress.set(next);
    else goPage(page + 1);
  });

  useEffect(() => {
    if (focus === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocus(null);
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus, step]);

  if (!entry) return null;

  const baseW = desktop ? Math.max(150, Math.min(260, stage.w * 0.17)) : Math.max(110, Math.min(170, stage.w * 0.36));
  const product = focused?.product;
  const hex = product?.colors.find((c) => c.name === color)?.hex ?? focused?.hex ?? '#ccc';
  const variant = product?.variants.find((v) => v.color === color && v.size === size);
  const sizesFor = (p: ProductListItem, c: string) => p.sizes.map((s) => ({ s, ok: p.variants.some((v) => v.color === c && v.size === s && v.stock > 0) }));
  const system = product ? sizeSystem(product.sizes) : null;
  const canTurn = !!product && !pickImage(product.images, color) && hasBackView(product.art);
  const [c0, c1, c2] = TONES[tone ?? ''] ?? TONES.shoes!;
  const pairs = !mixed && tone === 'shoes';
  const categoryOf = (p: ProductListItem) => categoryName(t, p.category.slug, p.category.name);

  const add = async () => {
    if (!product || !variant) return;
    await bag.add(variant.id, 1, { from: heroRef.current, art: product.art, color: hex, image: pickImage(product.images, color)?.url, productName: `${product.name} (${variant.size})` });
  };

  return (
    <section ref={sectionRef} aria-label={title} className={cn('relative isolate overflow-hidden', className)} style={{ background: `radial-gradient(ellipse at 60% 35%, ${c0} 0%, ${c1} 45%, ${c2} 100%)` }}>
      {!reduce && <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: light }} />}
      <div
        ref={stageRef}
        className="relative mx-auto h-[clamp(620px,92vh,820px)] max-w-[1600px] [perspective:1400px]"
        onPointerMove={(e) => {
          if (reduce || e.pointerType !== 'mouse') return;
          const r = e.currentTarget.getBoundingClientRect();
          nx.set(((e.clientX - r.left) / r.width) * 2 - 1);
          ny.set(((e.clientY - r.top) / r.height) * 2 - 1);
        }}
        onPointerLeave={() => {
          nx.set(0);
          ny.set(0);
        }}
      >
        {/* ---------- Title (gallery) ---------- */}
        <AnimatePresence>
          {focus === null && (
            <motion.div
              key="title"
              className="pointer-events-none absolute left-5 right-5 top-[8%] z-[60] md:left-[5%] md:right-auto md:top-[14%] md:max-w-[44%]"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30, filter: 'blur(6px)' }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              <p className="eyebrow text-stone">
                {title} · <span className="tabular-nums text-ink">{pad(shown + 1)}</span> / {pad(entries.length)}
              </p>
              <div className="mt-3 overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.h2
                    key={entry.key}
                    className="display text-[clamp(40px,6.4vw,104px)] uppercase"
                    initial={{ y: '100%', opacity: 0, rotateX: -60 }}
                    animate={{ y: 0, opacity: 1, rotateX: 0 }}
                    exit={{ y: '-100%', opacity: 0, rotateX: 60 }}
                    transition={{ duration: 0.55, ease: EASE }}
                    style={{ transformOrigin: '50% 100%' }}
                  >
                    {entry.product.name}
                  </motion.h2>
                </AnimatePresence>
              </div>
              <p className="mt-4 flex items-baseline gap-3 text-[15px]">
                <span className="font-semibold tabular-nums">{formatPrice(entry.product.priceCents)}</span>
                <span className="text-stone">
                  {entry.color}
                  {mixed ? ` · ${categoryOf(entry.product)}` : ''}
                </span>
              </p>
              <button type="button" onClick={() => openAt(shown)} className="pointer-events-auto group/vd mt-2 inline-flex items-center gap-1.5 py-1.5 text-[13px] font-medium underline-offset-4 hover:underline">
                {t('shop.lookCloser')} <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover/vd:translate-x-1" />
              </button>
              {pages > 1 && (
                <SetPager
                  page={page}
                  pages={pages}
                  progress={progress}
                  rotating={rotating}
                  playing={playing}
                  onPage={goPage}
                  onToggle={() => setPlaying((v) => !v)}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ---------- 3D scene ---------- */}
        <motion.div className="absolute inset-0 [transform-style:preserve-3d]" style={{ rotateX, rotateY }}>
          <AnimatePresence>
          {visible.map((i, j) => {
            const e = entries[i]!;
            const aspect = aspectOf(e);
            // Similar visual weight for every kind: tall things (coats, watches) get narrower boxes.
            const width = baseW * Math.max(0.45, Math.min(1.1, Math.sqrt(0.5 / aspect)));
            const heroW = desktop ? Math.min(stage.w * 0.4, 560, (stage.h * 0.7) / aspect) : Math.min(stage.w * 0.78, (stage.h * 0.42) / aspect);
            return (
              <FloatingItem
                key={`${page}:${e.key}`}
                entry={e}
                index={j}
                spot={spots[j]!}
                seen={seen}
                width={width}
                aspect={aspect}
                stage={stage}
                hero={desktop ? { x: 0.34, y: 0.5, w: heroW } : { x: 0.5, y: 0.3, w: heroW }}
                mode={focus === null ? 'gallery' : focus === i ? 'hero' : 'away'}
                hovered={hover === i}
                heroColor={focus === i ? color : undefined}
                heroHex={focus === i ? hex : undefined}
                back={focus === i && canTurn ? back : undefined}
                reduce={!!reduce}
                heroRef={focus === i ? heroRef : undefined}
                onHover={(on) => {
                  setHover(on ? i : null);
                  if (on) setCurrent(i);
                }}
                onOpen={() => openAt(i)}
              />
            );
          })}
          </AnimatePresence>
        </motion.div>

        {focus === null && (
          <p className="pointer-events-none absolute bottom-5 left-5 z-[60] hidden items-center gap-2 text-[12px] text-stone md:left-[5%] md:flex">
            <Move3d className="h-4 w-4" /> {t(pairs ? 'shop.room.hintPair' : 'shop.room.hintPiece')}
          </p>
        )}

        {/* ---------- Close-up UI ---------- */}
        <AnimatePresence>
          {focused && product && system && (
            <>
              <motion.button
                key="close"
                type="button"
                onClick={() => setFocus(null)}
                className="group/close glass absolute right-4 top-4 z-[70] flex h-11 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition hover:bg-white md:right-[4%] md:top-[7%]"
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                {t('close')} <X className="h-4 w-4 transition-transform duration-300 group-hover/close:rotate-90" />
              </motion.button>

              <motion.div
                key="panel"
                className="glass absolute inset-x-3 bottom-3 z-[70] rounded-[26px] !bg-white/75 p-5 md:inset-x-auto md:bottom-auto md:right-[4%] md:top-1/2 md:w-[360px] md:-translate-y-1/2 md:p-6"
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 40 }}
                transition={{ duration: 0.55, ease: EASE, delay: 0.1 }}
              >
                <p className="eyebrow text-stone">
                  {pad(focus! + 1)} / {pad(entries.length)} · {categoryOf(product)}
                </p>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={product.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }}>
                    <h3 className="display mt-2 text-[clamp(28px,3vw,42px)] uppercase">{product.name}</h3>
                    <p className="mt-2 text-[17px] font-semibold tabular-nums">{formatPrice(product.priceCents)}</p>
                  </motion.div>
                </AnimatePresence>
                <div className="mt-4 hidden md:block">
                  <p className="mb-2 text-[12px] text-stone">
                    {t('colour')} · <span className="text-ink">{color}</span>
                  </p>
                  <Swatches
                    size="sm"
                    colors={product.colors}
                    value={color}
                    onChange={(c) => {
                      setColor(c);
                      setSize(product.sizes.length === 1 ? product.sizes[0] : undefined);
                    }}
                    layoutId="room-sw"
                  />
                </div>
                {system.label && (
                  <>
                    <p className="eyebrow mt-5 text-stone">{t(system.label)}</p>
                    <div className={cn('mt-2 grid gap-1.5', system.cols === 4 ? 'grid-cols-4' : 'grid-cols-5')}>
                      {sizesFor(product, color).map(({ s, ok }) => (
                        <button
                          key={s}
                          type="button"
                          disabled={!ok}
                          onClick={() => setSize(s)}
                          aria-pressed={size === s}
                          className={cn(
                            'h-10 rounded-xl border text-[13px] font-medium tabular-nums transition duration-200',
                            size === s ? 'border-ink bg-ink text-paper' : 'border-ink/10 bg-white/70 hover:-translate-y-0.5 hover:border-ink/40',
                            !ok && 'cursor-not-allowed text-stone/50 line-through hover:translate-y-0',
                          )}
                        >
                          {sizeLabel(t, s)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="mt-4 flex gap-2">
                  <Button className="flex-1" onClick={add} disabled={!variant} loading={variant ? bag.pending.has(variant.id) : false}>
                    {variant ? t('shop.addToBagPrice', { price: formatPrice(product.priceCents, { compact: true }) }) : system.label ? t('shop.selectSize') : t('soldOut')}
                  </Button>
                  <WishlistButton product={product} size="md" />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <Link href={`/product/${product.slug}?color=${encodeURIComponent(color)}`} className="group/fd inline-flex items-center gap-1 text-[13px] text-stone transition hover:text-ink">
                    {t('shop.viewFullDetails')} <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover/fd:-translate-y-0.5 group-hover/fd:translate-x-0.5" />
                  </Link>
                  {canTurn && (
                    <button type="button" onClick={() => setBack((b) => !b)} className="group/turn inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 text-[12px] font-medium transition hover:bg-white">
                      <RotateCw className="h-3.5 w-3.5 transition-transform duration-500 group-hover/turn:rotate-180" />
                      {back ? t('shop.room.showFront') : t('shop.room.turnAround')}
                    </button>
                  )}
                </div>
              </motion.div>

              {/* Thumbnails + pager */}
              <motion.div
                key="pager"
                className="absolute left-4 top-4 z-[70] flex items-center gap-1 md:bottom-[6%] md:left-[5%] md:top-auto md:gap-4"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                transition={{ duration: 0.45, ease: EASE, delay: 0.15 }}
              >
                <div className="hidden gap-1.5 lg:flex">
                  {visible.map((i) => ({ e: entries[i]!, i })).map(({ e, i }) => (
                    <button
                      key={e.key}
                      type="button"
                      onClick={() => openAt(i)}
                      aria-label={t('shop.nameInColor', { name: e.product.name, color: e.color })}
                      className={cn(
                        'flex h-12 w-12 items-center justify-center rounded-xl p-1.5 transition duration-300 hover:-translate-y-1',
                        i === focus ? 'bg-white shadow-[0_8px_20px_-10px_rgba(0,0,0,.4)] ring-1 ring-ink' : 'bg-white/50 hover:bg-white',
                      )}
                    >
                      <span className="block max-h-full" style={{ width: `${Math.min(100, 100 / Math.max(1, aspectOf(e)))}%` }}>
                        <RoomArt entry={e} />
                      </span>
                    </button>
                  ))}
                </div>
                <div className="glass flex items-center gap-1 rounded-full p-1">
                  <button type="button" onClick={() => step(-1)} aria-label={t(pairs ? 'shop.prevPair' : 'shop.prevPiece')} className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white active:scale-90">
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <span className="px-1 text-[12px] tabular-nums">
                    {pad(focus! + 1)} / {pad(entries.length)}
                  </span>
                  <button type="button" onClick={() => step(1)} aria-label={t(pairs ? 'shop.nextPair' : 'shop.nextPiece')} className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-paper transition hover:bg-black active:scale-90">
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

function FloatingItem({
  entry,
  index,
  spot,
  seen,
  width,
  aspect,
  stage,
  hero,
  mode,
  hovered,
  heroColor,
  heroHex,
  back,
  reduce,
  heroRef,
  onHover,
  onOpen,
}: {
  entry: RackEntry;
  index: number;
  spot: Spot;
  /** The room has scrolled into view: pieces float in then, not before. */
  seen: boolean;
  width: number;
  aspect: number;
  stage: { w: number; h: number };
  hero: { x: number; y: number; w: number };
  mode: 'gallery' | 'hero' | 'away';
  hovered: boolean;
  heroColor?: string;
  heroHex?: string;
  back?: boolean;
  reduce: boolean;
  heroRef?: React.RefObject<HTMLDivElement | null>;
  onHover: (on: boolean) => void;
  onOpen: () => void;
}) {
  const t = useT();
  // Only shoes face either way; garments, bags and watches always face the front.
  const flip = ['sneaker', 'runner', 'boot'].includes(entry.product.art) && index % 3 === 1;
  const blur = spot.z < 0 ? Math.min(5.5, -spot.z / 120) : 0;
  const isHero = mode === 'hero';
  // Laid out at close-up size and scaled down in the room, so the close-up renders at scale 1
  // (an SVG scaled up by a transform is rasterised small and looks soft).
  const base = Math.max(hero.w, width);
  const s = width / base;
  const height = base * aspect;

  // Close-up: drag sideways to turn the item; it springs back to its pose.
  const turn = useMotionValue(0);
  const turnSpring = useSpring(turn, { stiffness: 120, damping: 14 });
  const drag = useRef<{ x: number } | null>(null);
  // Pieces arrive one after another; once settled, hover reacts at once.
  const [settled, setSettled] = useState(false);
  const delay = settled ? 0 : index * 0.07;

  const target =
    mode === 'hero'
      ? { x: (hero.x - spot.x / 100) * stage.w, y: (hero.y - spot.y / 100) * stage.h, z: 0, rotate: -4, scale: hero.w / base, opacity: 1, filter: 'blur(0px)' }
      : mode === 'away'
        ? { x: (spot.x / 100 - 0.5) * stage.w * 0.5, y: 0, z: spot.z - 700, rotate: spot.r * 2, scale: 0.9 * s, opacity: 0, filter: `blur(${(12 / s).toFixed(1)}px)` }
        : {
            x: 0,
            y: 0,
            z: hovered ? spot.z + 120 : spot.z,
            rotate: hovered ? spot.r * 0.3 : spot.r,
            scale: hovered ? 1.08 * s : s,
            opacity: spot.z < -600 && !hovered ? 0.6 : 1,
            filter: `blur(${hovered ? 0 : (blur / s).toFixed(1)}px)`,
          };

  return (
    <motion.div
      className="absolute"
      style={{ left: `${spot.x}%`, top: `${spot.y}%`, width: base, marginLeft: -base / 2, marginTop: -height / 2, zIndex: isHero ? 50 : hovered ? 40 : Math.round(30 + spot.z / 30) }}
      initial={{ opacity: 0, z: spot.z - 520, y: 40, scale: s, filter: 'blur(8px)' }}
      animate={seen || mode !== 'gallery' ? target : undefined}
      // Leaving: a set drifts forward past the viewer and fades; a close-up slides off to the side.
      exit={
        isHero
          ? { opacity: 0, x: target.x - 160, filter: 'blur(8px)', transition: { duration: 0.35 } }
          : { z: spot.z + 520, opacity: 0, filter: 'blur(10px)', transition: { duration: 0.8, ease: [0.4, 0, 0.2, 1] } }
      }
      onAnimationComplete={() => !settled && setSettled(true)}
      transition={mode === 'hero' ? { type: 'spring', stiffness: 70, damping: 16, mass: 1 } : { type: 'spring', stiffness: 90, damping: 18, delay, opacity: { duration: 0.5, delay }, filter: { duration: 0.6, delay } }}
    >
      <motion.button
        type="button"
        ref={heroRef as React.RefObject<HTMLButtonElement | null> | undefined}
        tabIndex={mode === 'away' ? -1 : 0}
        aria-label={
          isHero
            ? t('shop.room.dragToTurn', { name: entry.product.name })
            : t('shop.room.itemLabel', { name: entry.product.name, color: entry.color, price: formatPrice(entry.product.priceCents, { compact: true }) })
        }
        onClick={() => mode === 'gallery' && onOpen()}
        onPointerEnter={(e) => mode === 'gallery' && e.pointerType === 'mouse' && onHover(true)}
        onPointerLeave={() => mode === 'gallery' && onHover(false)}
        onFocus={() => mode === 'gallery' && onHover(true)}
        onBlur={() => mode === 'gallery' && onHover(false)}
        onPointerDown={(e) => {
          if (!isHero) return;
          drag.current = { x: e.clientX };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!isHero || !drag.current) return;
          turn.set(Math.max(-50, Math.min(50, (e.clientX - drag.current.x) * 0.35)));
        }}
        onPointerUp={() => {
          drag.current = null;
          turn.set(0);
        }}
        className={cn('relative block w-full [transform-style:preserve-3d]', isHero ? 'cursor-grab touch-pan-y active:cursor-grabbing' : 'cursor-pointer', mode === 'away' && 'pointer-events-none')}
        style={{ rotateY: turnSpring }}
      >
        {/* Idle float: each item bobs and sways in depth on its own rhythm; the close-up sways more */}
        <motion.span
          className="relative block [transform-style:preserve-3d]"
          animate={
            reduce
              ? undefined
              : isHero
                ? { y: [0, -10, 0], rotateY: [-12, 12, -12], rotateX: [4, -2, 4] }
                : { y: [0, -9 - (index % 3) * 3, 0], rotateY: [-9, 9, -9] }
          }
          transition={
            isHero
              ? { y: { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }, rotateY: { duration: 8, repeat: Infinity, ease: 'easeInOut' }, rotateX: { duration: 6, repeat: Infinity, ease: 'easeInOut' } }
              : {
                  y: { duration: 3.4 + (index % 4) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 },
                  rotateY: { duration: 6 + (index % 3), repeat: Infinity, ease: 'easeInOut', delay: index * 0.45 },
                }
          }
        >
          <span className={cn('block transition-[filter] duration-500', hovered || isHero ? 'drop-shadow-[0_28px_22px_rgba(30,26,20,.28)]' : 'drop-shadow-[0_18px_16px_rgba(30,26,20,.18)]')}>
            <ColorChange value={heroColor ?? entry.color} hex={heroHex ?? entry.hex}>
              <RoomArt entry={entry} color={heroColor} hex={heroHex} flip={flip} back={back} />
            </ColorChange>
          </span>
        </motion.span>
        {/* Contact shadow on the "floor" below */}
        <motion.span
          aria-hidden
          className="pointer-events-none absolute left-[16%] right-[16%] top-full mt-[8%] block aspect-[6/1] rounded-[50%] bg-[radial-gradient(closest-side,rgba(30,26,20,.3),rgba(30,26,20,0))]"
          animate={reduce ? { opacity: hovered || isHero ? 0.9 : 0.5 } : { opacity: hovered || isHero ? [0.9, 0.55, 0.9] : [0.5, 0.3, 0.5], scaleX: [1, 0.82, 1] }}
          transition={{ duration: 3.4 + (index % 4) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 }}
        />
      </motion.button>
    </motion.div>
  );
}

/** Dots (or "3 / 14") for the sets, with previous / next and pause. The active dot fills as the next set nears. */
function SetPager({
  page,
  pages,
  progress,
  rotating,
  playing,
  onPage,
  onToggle,
}: {
  page: number;
  pages: number;
  progress: MotionValue<number>;
  rotating: boolean;
  playing: boolean;
  onPage: (page: number) => void;
  onToggle: () => void;
}) {
  const t = useT();
  const fill = useTransform(progress, (v) => (rotating ? v : 1));
  return (
    <div className="pointer-events-auto mt-4 flex items-center gap-2" role="group" aria-label={t('shop.room.set', { n: page + 1, total: pages })}>
      <button
        type="button"
        onClick={() => onPage(page - 1)}
        aria-label={t('shop.room.prevSet')}
        className="glass flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white active:scale-90"
      >
        <ArrowLeft className="h-4 w-4" />
      </button>
      {pages <= MAX_DOTS ? (
        <div className="flex items-center gap-1.5 px-1">
          {Array.from({ length: pages }, (_, k) => (
            <button
              key={k}
              type="button"
              onClick={() => onPage(k)}
              aria-label={t('shop.room.goToSet', { n: k + 1 })}
              aria-current={k === page ? 'true' : undefined}
              className="group/dot flex h-6 items-center"
            >
              <span
                className={cn(
                  'relative block h-1.5 overflow-hidden rounded-full transition-[width,background-color] duration-500 ease-[var(--ease-out-expo)]',
                  k === page ? 'w-7 bg-ink/15' : 'w-1.5 bg-ink/20 group-hover/dot:bg-ink/45',
                )}
              >
                {k === page && <motion.span className="absolute inset-0 origin-left rounded-full bg-ink" style={{ scaleX: fill }} />}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <span className="flex items-center gap-2 px-1 text-[12px] tabular-nums text-stone">
          <span className="text-ink">{pad(page + 1)}</span> / {pad(pages)}
          <span className="relative block h-[3px] w-14 overflow-hidden rounded-full bg-ink/15">
            <motion.span className="absolute inset-0 origin-left rounded-full bg-ink" style={{ scaleX: fill }} />
          </span>
        </span>
      )}
      <button
        type="button"
        onClick={() => onPage(page + 1)}
        aria-label={t('shop.room.nextSet')}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-paper transition hover:bg-black active:scale-90"
      >
        <ArrowRight className="h-4 w-4" />
      </button>
      {rotating && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={t(playing ? 'shop.room.pause' : 'shop.room.play')}
          aria-pressed={!playing}
          className="flex h-9 w-9 items-center justify-center rounded-full text-ink/70 transition hover:bg-white/70 hover:text-ink active:scale-90"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
      )}
    </div>
  );
}
