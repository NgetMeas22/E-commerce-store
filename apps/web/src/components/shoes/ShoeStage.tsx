'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Move3d, X } from 'lucide-react';
import type { ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { pickImage } from '@/lib/media';
import { pickVariant } from '@/lib/variants';
import { useBag } from '@/components/providers/BagProvider';
import { ProductArt } from '@/components/product/ProductArt';
import { ProductMedia } from '@/components/product/ProductMedia';
import { WishlistButton } from '@/components/product/WishlistButton';
import { toRackEntries, type RackEntry } from '@/components/rack/Rack';
import { Swatches } from '@/components/ui/Selectors';
import { Button } from '@/components/ui/Button';
import { useMediaQuery } from '@/hooks/useMediaQuery';

const EASE = [0.16, 1, 0.3, 1] as const;
const pad = (n: number) => String(n).padStart(2, '0');

/** Where each pair floats: % of the stage, depth in px (negative = further away), and a resting roll. */
type Spot = { x: number; y: number; z: number; r: number };
const DESKTOP: Spot[] = [
  { x: 60, y: 31, z: 40, r: -9 },
  { x: 80, y: 21, z: -240, r: 8 },
  { x: 93, y: 47, z: -430, r: -5 },
  { x: 72, y: 62, z: 150, r: 6 },
  { x: 90, y: 81, z: -110, r: -12 },
  { x: 50, y: 74, z: -200, r: 10 },
  { x: 44, y: 13, z: -600, r: -4 },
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

/** Vertical crop of the 400×440 SVG art to the shoe itself (fraction of the art height). */
const CROP: Record<string, { top: number; h: number }> = {
  sneaker: { top: 0.35, h: 0.4 },
  runner: { top: 0.36, h: 0.41 },
  boot: { top: 0.08, h: 0.68 },
};

/** Height / width of a shoe's box. */
const aspectOf = (entry: RackEntry) => (pickImage(entry.product.images, entry.color) ? 0.75 : (CROP[entry.product.art] ?? { h: 0.5 }).h * 1.1);

/** A shoe drawn edge to edge in its box (SVG cropped to the shoe, or a cut-out photo). */
function ShoeArt({ entry, color, hex, flip }: { entry: RackEntry; color?: string; hex?: string; flip?: boolean }) {
  const c = color ?? entry.color;
  const h = hex ?? entry.hex;
  const photo = pickImage(entry.product.images, c);
  const crop = CROP[entry.product.art] ?? { top: 0.3, h: 0.5 };
  if (photo) {
    return (
      <span className={cn('relative block aspect-[4/3] w-full', flip && '-scale-x-100')}>
        <ProductMedia product={entry.product} image={photo} hex={h} fit="contain" sizes="(min-width: 768px) 40vw, 80vw" />
      </span>
    );
  }
  return (
    <span className={cn('relative block w-full', flip && '-scale-x-100')} style={{ aspectRatio: `1 / ${(crop.h * 1.1).toFixed(3)}` }}>
      <span className="absolute inset-x-0" style={{ top: `${(-crop.top / crop.h) * 100}%`, aspectRatio: '400 / 440' }}>
        <ProductArt kind={entry.product.art} color={h} shadow={false} title={`${entry.product.name} in ${c}`} />
      </span>
    </span>
  );
}

/**
 * THE SHOE ROOM — pairs float in a real 3D space (CSS perspective, each at its own depth). The room
 * tilts with the pointer, far pairs fall out of focus, the hovered pair names itself in giant type, and a
 * click flies it forward into a close-up with sizes, colours and add-to-bag.
 */
export function ShoeStage({ products, className }: { products: ProductListItem[]; className?: string }) {
  const desktop = useMediaQuery('(min-width: 768px)', true);
  const reduce = useReducedMotion();
  const bag = useBag();
  const spots = desktop ? DESKTOP : MOBILE;
  const entries = useMemo(
    () => toRackEntries(products.filter((p) => ['sneaker', 'runner', 'boot'].includes(p.art)), true, spots.length),
    [products, spots.length],
  );
  const [current, setCurrent] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [color, setColor] = useState('');
  const [size, setSize] = useState<string | undefined>();
  const stageRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 1200, h: 680 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pointer → room tilt (and per-depth parallax via the 3D scene itself).
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const sx = useSpring(nx, { stiffness: 60, damping: 18 });
  const sy = useSpring(ny, { stiffness: 60, damping: 18 });
  const tiltScale = focus === null ? 1 : 0.25;
  const rotateY = useTransform(sx, (v) => v * 7 * tiltScale);
  const rotateX = useTransform(sy, (v) => v * -5 * tiltScale);

  const shown = focus ?? hover ?? current;
  const entry = entries[shown] ?? entries[0];
  const focused = focus !== null ? entries[focus] : undefined;

  const openAt = useCallback(
    (i: number) => {
      const e = entries[i];
      if (!e) return;
      setFocus(i);
      setCurrent(i);
      setColor(e.color);
      setSize(undefined);
    },
    [entries],
  );
  const step = useCallback((d: number) => openAt(((focus ?? current) + d + entries.length) % entries.length), [openAt, focus, current, entries.length]);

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

  const itemW = desktop ? Math.max(150, Math.min(260, stage.w * 0.17)) : Math.max(110, Math.min(170, stage.w * 0.36));
  const hero = desktop ? { x: 0.34, y: 0.5, w: Math.min(stage.w * 0.42, 560) } : { x: 0.5, y: 0.3, w: stage.w * 0.78 };
  const product = focused?.product;
  const hex = product?.colors.find((c) => c.name === color)?.hex ?? focused?.hex ?? '#ccc';
  const variant = product?.variants.find((v) => v.color === color && v.size === size);
  const sizesFor = (p: ProductListItem, c: string) => p.sizes.map((s) => ({ s, ok: p.variants.some((v) => v.color === c && v.size === s && v.stock > 0) }));

  const add = async () => {
    if (!product || !variant) return;
    await bag.add(variant.id, 1, { from: heroRef.current, art: product.art, color: hex, image: pickImage(product.images, color)?.url, productName: `${product.name} (${variant.size})` });
  };

  return (
    <section
      aria-label="The shoe room"
      className={cn('relative isolate overflow-hidden bg-[radial-gradient(ellipse_at_60%_35%,#ffffff_0%,#f1f1ee_45%,#e4e3df_100%)]', className)}
    >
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
                The Shoe Room · <span className="tabular-nums text-ink">{pad(shown + 1)}</span> / {pad(entries.length)}
              </p>
              <div className="mt-3 overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.h2
                    key={entry.key}
                    className="display text-[clamp(44px,7vw,112px)] uppercase"
                    initial={{ y: '100%', opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: '-100%', opacity: 0 }}
                    transition={{ duration: 0.55, ease: EASE }}
                  >
                    {entry.product.name}
                  </motion.h2>
                </AnimatePresence>
              </div>
              <p className="mt-4 flex items-baseline gap-3 text-[15px]">
                <span className="font-semibold tabular-nums">{formatPrice(entry.product.priceCents)}</span>
                <span className="text-stone">{entry.color}</span>
              </p>
              <button
                type="button"
                onClick={() => openAt(shown)}
                className="pointer-events-auto group/vd mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium underline-offset-4 hover:underline"
              >
                Look closer <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover/vd:translate-x-1" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ---------- 3D scene ---------- */}
        <motion.div className="absolute inset-0 [transform-style:preserve-3d]" style={{ rotateX, rotateY }}>
          {entries.map((e, i) => (
            <FloatingShoe
              key={e.key}
              entry={e}
              index={i}
              spot={spots[i]!}
              width={itemW}
              stage={stage}
              hero={hero}
              mode={focus === null ? 'gallery' : focus === i ? 'hero' : 'away'}
              hovered={hover === i}
              heroColor={focus === i ? color : undefined}
              heroHex={focus === i ? hex : undefined}
              reduce={!!reduce}
              heroRef={focus === i ? heroRef : undefined}
              onHover={(on) => {
                setHover(on ? i : null);
                if (on) setCurrent(i);
              }}
              onOpen={() => openAt(i)}
            />
          ))}
        </motion.div>

        {focus === null && (
          <p className="pointer-events-none absolute bottom-5 left-5 z-[60] hidden items-center gap-2 text-[12px] text-stone md:left-[5%] md:flex">
            <Move3d className="h-4 w-4" /> Move to tilt the room · hover a pair · click to look closer
          </p>
        )}

        {/* ---------- Close-up UI ---------- */}
        <AnimatePresence>
          {focused && product && (
            <>
              <motion.button
                key="close"
                type="button"
                onClick={() => setFocus(null)}
                className="glass absolute right-4 top-4 z-[70] flex h-11 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition hover:bg-white md:right-[4%] md:top-[7%]"
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                Close <X className="h-4 w-4" />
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
                  {pad(focus! + 1)} / {pad(entries.length)} · {product.category.name}
                </p>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={product.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }}>
                    <h3 className="display mt-2 text-[clamp(30px,3.2vw,44px)] uppercase">{product.name}</h3>
                    <p className="mt-2 text-[17px] font-semibold tabular-nums">{formatPrice(product.priceCents)}</p>
                  </motion.div>
                </AnimatePresence>
                <div className="mt-4 hidden md:block">
                  <p className="mb-2 text-[12px] text-stone">
                    Colour · <span className="text-ink">{color}</span>
                  </p>
                  <Swatches size="sm" colors={product.colors} value={color} onChange={(c) => { setColor(c); setSize(undefined); }} layoutId="shoe-sw" />
                </div>
                <p className="eyebrow mt-5 text-stone">Shoe size (EU)</p>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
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
                      {s}
                    </button>
                  ))}
                </div>
                <div className="mt-4 flex gap-2">
                  <Button className="flex-1" onClick={add} disabled={!variant} loading={variant ? bag.pending.has(variant.id) : false}>
                    {variant ? `Add to bag · ${formatPrice(product.priceCents, { compact: true })}` : 'Select a size'}
                  </Button>
                  <WishlistButton product={product} size="md" />
                </div>
                <Link href={`/product/${product.slug}?color=${encodeURIComponent(color)}`} className="group/fd mt-3 inline-flex items-center gap-1 text-[13px] text-stone transition hover:text-ink">
                  View full details <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover/fd:-translate-y-0.5 group-hover/fd:translate-x-0.5" />
                </Link>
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
                <div className="hidden gap-1.5 md:flex">
                  {entries.map((e, i) => (
                    <button
                      key={e.key}
                      type="button"
                      onClick={() => openAt(i)}
                      aria-label={`${e.product.name} in ${e.color}`}
                      className={cn(
                        'flex h-12 w-14 items-center justify-center rounded-xl p-1.5 transition duration-300 hover:-translate-y-1',
                        i === focus ? 'bg-white shadow-[0_8px_20px_-10px_rgba(0,0,0,.4)] ring-1 ring-ink' : 'bg-white/50 hover:bg-white',
                      )}
                    >
                      <ShoeArt entry={e} />
                    </button>
                  ))}
                </div>
                <div className="glass flex items-center gap-1 rounded-full p-1">
                  <button type="button" onClick={() => step(-1)} aria-label="Previous pair" className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white active:scale-90">
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <span className="px-1 text-[12px] tabular-nums">
                    {pad(focus! + 1)} / {pad(entries.length)}
                  </span>
                  <button type="button" onClick={() => step(1)} aria-label="Next pair" className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-paper transition hover:bg-black active:scale-90">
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

function FloatingShoe({
  entry,
  index,
  spot,
  width,
  stage,
  hero,
  mode,
  hovered,
  heroColor,
  heroHex,
  reduce,
  heroRef,
  onHover,
  onOpen,
}: {
  entry: RackEntry;
  index: number;
  spot: Spot;
  width: number;
  stage: { w: number; h: number };
  hero: { x: number; y: number; w: number };
  mode: 'gallery' | 'hero' | 'away';
  hovered: boolean;
  heroColor?: string;
  heroHex?: string;
  reduce: boolean;
  heroRef?: React.RefObject<HTMLDivElement | null>;
  onHover: (on: boolean) => void;
  onOpen: () => void;
}) {
  const flip = index % 3 === 1;
  const blur = spot.z < 0 ? Math.min(5.5, -spot.z / 120) : 0;
  const isHero = mode === 'hero';
  // Every pair is laid out at close-up size and scaled down in the room, so the close-up renders
  // at scale 1 (an SVG scaled up by a transform is rasterised small and looks soft).
  const base = Math.max(hero.w, width);
  const s = width / base;
  const height = base * aspectOf(entry);

  // Close-up: drag sideways to turn the pair; it springs back to its pose.
  const turn = useMotionValue(0);
  const turnSpring = useSpring(turn, { stiffness: 120, damping: 14 });
  const drag = useRef<{ x: number } | null>(null);

  const target =
    mode === 'hero'
      ? { x: (hero.x - spot.x / 100) * stage.w, y: (hero.y - spot.y / 100) * stage.h, z: 0, rotate: -6, scale: hero.w / base, opacity: 1, filter: 'blur(0px)' }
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
      initial={{ opacity: 0, z: spot.z - 400, y: 40, scale: s }}
      whileInView={mode === 'gallery' ? target : undefined}
      animate={mode === 'gallery' ? undefined : target}
      viewport={{ once: true, amount: 0.2 }}
      transition={
        mode === 'hero'
          ? { type: 'spring', stiffness: 70, damping: 16, mass: 1 }
          : { type: 'spring', stiffness: 90, damping: 18, delay: mode === 'gallery' ? 0 : 0, opacity: { duration: 0.5 } }
      }
    >
      <motion.button
        type="button"
        ref={heroRef as React.RefObject<HTMLButtonElement | null> | undefined}
        tabIndex={mode === 'away' ? -1 : 0}
        aria-label={isHero ? `${entry.product.name}: drag to turn` : `${entry.product.name} in ${entry.color}, ${formatPrice(entry.product.priceCents, { compact: true })}. Look closer`}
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
        {/* Idle float: each pair bobs on its own rhythm; the close-up also sways in 3D */}
        <motion.span
          className="relative block"
          animate={
            reduce
              ? undefined
              : isHero
                ? { y: [0, -10, 0], rotateY: [-14, 14, -14], rotateX: [4, -2, 4] }
                : { y: [0, -9 - (index % 3) * 3, 0] }
          }
          transition={
            isHero
              ? { y: { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }, rotateY: { duration: 8, repeat: Infinity, ease: 'easeInOut' }, rotateX: { duration: 6, repeat: Infinity, ease: 'easeInOut' } }
              : { duration: 3.4 + (index % 4) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 }
          }
        >
          <span className={cn('block transition-[filter] duration-500', hovered || isHero ? 'drop-shadow-[0_28px_22px_rgba(30,26,20,.28)]' : 'drop-shadow-[0_18px_16px_rgba(30,26,20,.18)]')}>
            <ShoeArt entry={entry} color={heroColor} hex={heroHex} flip={flip} />
          </span>
        </motion.span>
        {/* Contact shadow on the "floor" below */}
        <ContactShadow active={hovered || isHero} reduce={reduce} index={index} />
      </motion.button>
    </motion.div>
  );
}

function ContactShadow({ active, reduce, index }: { active: boolean; reduce: boolean; index: number }) {
  const mv: MotionValue<number> = useMotionValue(1);
  return (
    <motion.span
      aria-hidden
      className="pointer-events-none absolute -bottom-[22%] left-[14%] right-[14%] block h-[12%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(30,26,20,.32),rgba(30,26,20,0))]"
      style={{ scale: mv }}
      animate={reduce ? { opacity: active ? 0.9 : 0.5 } : { opacity: active ? [0.9, 0.55, 0.9] : [0.5, 0.3, 0.5], scaleX: [1, 0.82, 1] }}
      transition={{ duration: 3.4 + (index % 4) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 }}
    />
  );
}
