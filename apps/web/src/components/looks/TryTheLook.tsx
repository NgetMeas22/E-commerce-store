'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, animate, motion, useInView, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Pause, Play, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ApiLook, ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { pickImage } from '@/lib/media';
import { pickVariant } from '@/lib/variants';
import { useBag } from '@/components/providers/BagProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryName } from '@/lib/i18n';
import { ProductArt } from '@/components/product/ProductArt';
import { ProductMedia, ProductThumb } from '@/components/product/ProductMedia';
import { Button } from '@/components/ui/Button';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { fromApi, resolveLooks, type Look, type LookPiece } from './looks';

/** Figure height, in figure widths. */
const H = 2.15;
/** Seconds each look stays up while auto-playing. */
const DURATION = 6;
/** Horizontal spacing of the lineup by distance from the centre, in figure widths. */
const SPREAD = [0, 1.55, 2.85, 3.95];
const DEPTH = [
  { scale: 1, blur: 0, opacity: 1, y: 0 },
  { scale: 0.88, blur: 1.6, opacity: 0.72, y: -10 },
  { scale: 0.78, blur: 3.2, opacity: 0.46, y: -18 },
  { scale: 0.7, blur: 5, opacity: 0.26, y: -24 },
];
const EASE = [0.16, 1, 0.3, 1] as const;
const pad = (n: number) => String(n).padStart(2, '0');
const pct = (u: number, of = 1) => `${(u / of) * 100}%`;

/* ------------------------------ Outfit geometry ------------------------------ */
// Pieces are placed on an invisible mannequin, in figure widths (x) and figure widths down from the top (y).

type Box = { left: number; top: number; width: number; flip?: boolean; z: number };

/** Small pieces stand in a column beside the figure, like a flat lay: watch, belt, then socks. */
const SIDE: Partial<Record<LookPiece['slot'], Box>> = {
  wrist: { left: -0.17, top: 0.96, width: 0.28, z: 6 },
  waist: { left: -0.21, top: 1.27, width: 0.33, z: 6 },
  socks: { left: -0.2, top: 1.6, width: 0.34, z: 6 },
};

/** `layered`: the outfit also has a top, so a jacket or coat sits behind it, a little larger, and shows around it. */
function boxesFor(p: LookPiece, layered: boolean): Box[] {
  const k = p.product.art;
  switch (p.slot) {
    case 'head':
      return [{ left: 0.31, top: 0, width: 0.38, z: 3 }];
    case 'eyes':
      // Worn at eye height by the invisible wearer.
      return [{ left: 0.33, top: 0.03, width: 0.34, z: 5 }];
    case 'neck':
      return [{ left: 0.29, top: 0.2, width: 0.42, z: 5 }];
    case 'top':
      return [{ left: 0, top: 0.28, width: 1, z: 4 }];
    case 'outer':
      return layered ? [{ left: -0.1, top: 0.23, width: 1.2, z: 3 }] : [{ left: 0, top: 0.28, width: 1, z: 4 }];
    case 'bottom':
      return k === 'shorts' ? [{ left: 0.08, top: 0.94, width: 0.84, z: 2 }] : [{ left: 0.1, top: 1.06, width: 0.8, z: 2 }];
    case 'shoes': {
      // Sneakers and runners are drawn toe-left, boots toe-right: feet point outwards either way.
      const toeLeft = k !== 'boot';
      return [
        { left: 0.05, top: 1.7, width: 0.44, flip: !toeLeft, z: 1 },
        { left: 0.51, top: 1.7, width: 0.44, flip: toeLeft, z: 1 },
      ];
    }
    case 'carry':
      if (k === 'tote') return [{ left: 0.68, top: 0.92, width: 0.46, z: 6 }];
      if (k === 'backpack') return [{ left: 0.7, top: 0.84, width: 0.42, z: 6 }];
      return [{ left: 0.6, top: 0.78, width: 0.46, z: 6 }];
    case 'wrist':
    case 'waist':
    case 'socks':
      return [SIDE[p.slot]!];
  }
}

function pinFor(p: LookPiece, layered: boolean): [number, number] {
  switch (p.slot) {
    case 'head':
      return [0.5, 0.19];
    case 'eyes':
      return [0.62, 0.2];
    case 'neck':
      return [0.42, 0.44];
    case 'top':
      return [0.3, 0.74];
    case 'outer':
      // On the part of the jacket that shows beside the top.
      return layered ? [0.94, 1.2] : [0.3, 0.74];
    case 'bottom':
      return p.product.art === 'shorts' ? [0.34, 1.24] : [0.33, 1.5];
    case 'shoes':
      return [0.2, 1.93];
    case 'carry':
    case 'wrist':
    case 'waist':
    case 'socks': {
      const b = boxesFor(p, layered)[0]!;
      return [b.left + b.width / 2, b.top + b.width * 0.62];
    }
  }
}

function PieceArt({ piece }: { piece: LookPiece }) {
  const photo = pickImage(piece.product.images, piece.color);
  // Only cut-out photos can stand in for the drawing; a framed photo would show its backdrop.
  if (photo?.transparent) return <ProductMedia product={piece.product} image={photo} hex={piece.hex} fit="contain" sizes="200px" />;
  return <ProductArt kind={piece.product.art} color={piece.hex} shadow={false} />;
}

/** The outfit on its invisible mannequin. Also the live preview in the back-office outfit builder. */
export function LookFigure({
  look,
  highlight,
  pins,
  pinScale = 1,
  activePin,
  onPin,
  onPieceHover,
  pieceRefs,
}: {
  look: Look;
  highlight: number | null;
  pins?: boolean;
  pinScale?: number;
  activePin?: number | null;
  onPin?: (i: number) => void;
  onPieceHover?: (i: number | null) => void;
  pieceRefs?: React.RefObject<(HTMLElement | null)[]>;
}) {
  const layered = look.pieces.some((p) => p.slot === 'top');
  return (
    <div className="relative w-full" style={{ aspectRatio: `1 / ${H}` }}>
      {/* Floor shadow */}
      <span aria-hidden className="absolute -inset-x-[6%] bottom-[-1%] h-[4%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(40,32,22,.28),rgba(40,32,22,0))]" />
      {look.pieces.map((p, i) =>
        boxesFor(p, layered).map((b, j) => (
          <motion.div
            key={`${p.product.id}-${j}`}
            ref={j === 0 && pieceRefs ? (el) => void (pieceRefs.current[i] = el) : undefined}
            className="absolute drop-shadow-[0_10px_12px_rgba(40,30,20,.16)]"
            style={{ left: pct(b.left), top: pct(b.top, H), width: pct(b.width), aspectRatio: '400 / 440', zIndex: b.z }}
            initial={false}
            animate={{ opacity: highlight === null || highlight === i ? 1 : 0.22, scale: highlight === i ? 1.03 : 1 }}
            transition={{ duration: 0.35, ease: EASE }}
            onPointerEnter={() => onPieceHover?.(i)}
            onPointerLeave={() => onPieceHover?.(null)}
          >
            <div className={cn('h-full w-full', b.flip && '-scale-x-100')}>
              <PieceArt piece={p} />
            </div>
          </motion.div>
        )),
      )}
      <AnimatePresence>
        {pins &&
          look.pieces.map((p, i) => {
            const [x, y] = pinFor(p, layered);
            return (
              <motion.button
                key={`pin-${p.product.id}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPin?.(i);
                }}
                onPointerEnter={() => onPieceHover?.(i)}
                onPointerLeave={() => onPieceHover?.(null)}
                aria-label={`${i + 1}: ${p.product.name}, ${formatPrice(p.product.priceCents, { compact: true })}`}
                className="group/pin absolute z-20 -translate-x-1/2 -translate-y-1/2"
                style={{ left: pct(x), top: pct(y, H) }}
                initial={{ opacity: 0, scale: 0 }}
                animate={{ opacity: 1, scale: pinScale }}
                exit={{ opacity: 0, scale: 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24, delay: 0.25 + i * 0.07 }}
              >
                <span className="absolute inset-0 animate-ping rounded-full bg-white/70 [animation-duration:2.4s]" />
                <span
                  className={cn(
                    'relative flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold shadow-[0_6px_18px_-6px_rgba(0,0,0,.45)] transition-colors duration-300',
                    activePin === i ? 'border-ink bg-ink text-paper' : 'border-white bg-white/95 text-ink group-hover/pin:bg-ink group-hover/pin:text-paper',
                  )}
                >
                  {i + 1}
                </span>
                {/* Label that slides out of the pin */}
                <span className="pointer-events-none absolute left-full top-1/2 ml-2 -translate-y-1/2 -translate-x-1 whitespace-nowrap rounded-full bg-white/95 px-3 py-1.5 text-left text-[11px] leading-tight opacity-0 shadow-[0_10px_24px_-10px_rgba(0,0,0,.35)] transition-all duration-300 group-hover/pin:translate-x-0 group-hover/pin:opacity-100">
                  <span className="block font-semibold text-ink">{p.product.name}</span>
                  <span className="text-stone">{formatPrice(p.product.priceCents, { compact: true })}</span>
                </span>
              </motion.button>
            );
          })}
      </AnimatePresence>
    </div>
  );
}

/* --------------------------------- Section --------------------------------- */

/**
 * TRY THE LOOK — styled outfits stand in a lineup with depth of field (the centre look is sharp,
 * the rest recede and blur). Click the centre look to step in: numbered pins mark every piece and
 * the side panel lists them, ready to add one by one or as a full look.
 */
/** `looks` come from the back office; until any exist, the curated looks in ./looks.ts are shown. */
export function TryTheLook({ products, looks: built = [] }: { products: ProductListItem[]; looks?: ApiLook[] }) {
  const t = useT();
  const looks = useMemo(() => (built.length ? fromApi(built) : resolveLooks(products, t)), [built, products, t]);
  const bag = useBag();
  const reduce = useReducedMotion();
  const desktop = useMediaQuery('(min-width: 1024px)', true);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [hoverFigure, setHoverFigure] = useState<number | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [activePin, setActivePin] = useState<number | null>(null);
  const [panelHover, setPanelHover] = useState(false);
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const [addingAll, setAddingAll] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pieceRefs = useRef<(HTMLElement | null)[]>([]);
  const rowRefs = useRef<(HTMLElement | null)[]>([]);
  const inView = useInView(sectionRef, { amount: 0.35 });
  const [stage, setStage] = useState({ w: 1000, h: 560 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const look = looks[index] ?? looks[0];
  const n = looks.length;

  const go = useCallback(
    (delta: number) => {
      if (!n) return;
      setIndex((i) => (i + delta + n) % n);
      setActivePin(null);
      setHighlight(null);
    },
    [n],
  );
  const select = (i: number) => {
    setIndex(i);
    setActivePin(null);
    setHighlight(null);
  };

  // Auto-play: a progress bar fills under the current look, then the lineup moves on.
  const progress = useMotionValue(0);
  const progressWidth = useTransform(progress, (v) => `${v * 100}%`);
  const auto = playing && inView && !open && hoverFigure === null && !panelHover && !reduce && n > 1;
  useEffect(() => progress.set(0), [index, progress]);
  useEffect(() => {
    if (!auto) return;
    const c = animate(progress, 1, { duration: (1 - progress.get()) * DURATION, ease: 'linear', onComplete: () => go(1) });
    return () => c.stop();
  }, [auto, index, go, progress]);

  // Cursor badge ("VIEW") that trails the pointer over the lineup.
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const bx = useSpring(mx, { stiffness: 380, damping: 30 });
  const by = useSpring(my, { stiffness: 380, damping: 30 });

  if (!look) return null;

  const figW = desktop
    ? Math.max(120, Math.min(205, stage.w * 0.175, (stage.h * 0.66) / H))
    : Math.max(96, Math.min(150, stage.w * 0.36, (stage.h * 0.62) / H));
  const figH = figW * H;
  const zoom = Math.max(1.15, Math.min(1.6, (stage.h * 0.8) / figH));
  const total = look.pieces.reduce((s, p) => s + p.product.priceCents, 0);
  const sizeFor = (p: LookPiece) => sizes[`${look.id}:${p.product.id}`] ?? pickVariant(p.product, p.color)?.size;
  const variantFor = (p: LookPiece) => {
    const size = sizeFor(p);
    return p.product.variants.find((v) => v.color === p.color && v.size === size && v.stock > 0) ?? pickVariant(p.product, p.color);
  };

  const addPiece = async (i: number, silent = false) => {
    const p = look.pieces[i]!;
    const v = variantFor(p);
    if (!v) {
      if (!silent) toast.error(t('looks.pieceSoldOut', { name: p.product.name, color: p.color }));
      return false;
    }
    return bag.add(v.id, 1, {
      from: pieceRefs.current[i] ?? rowRefs.current[i],
      art: p.product.art,
      color: p.hex,
      image: pickImage(p.product.images, p.color)?.url,
      productName: `${p.product.name} (${v.size})`,
      silent,
    });
  };

  const addAll = async () => {
    setAddingAll(true);
    let added = 0;
    for (let i = 0; i < look.pieces.length; i++) {
      if (await addPiece(i, true)) added++;
      await new Promise((r) => setTimeout(r, 120));
    }
    setAddingAll(false);
    if (added) toast.success(t('looks.addedAll', { look: look.name, added, total: look.pieces.length }), { action: { label: t('viewBag'), onClick: () => bag.setOpen(true) } });
  };

  const focusRow = (i: number) => {
    setActivePin(i);
    setHighlight(i);
    rowRefs.current[i]?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <section
      ref={sectionRef}
      id="looks"
      aria-label={t('looks.sectionLabel')}
      className="relative isolate overflow-hidden bg-[linear-gradient(180deg,#f7f6f2_0%,#f1efea_62%,#e8e5de_100%)] py-10 md:py-14"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
        if (e.key === 'Escape' && open) setOpen(false);
      }}
    >
      {/* Studio light + floor line */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[-10%] -z-10 h-[70%] w-[80%] -translate-x-1/2 rounded-[50%] bg-white/80 blur-[90px]" />

      <div className="mx-auto grid max-w-[1440px] gap-4 px-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6">
        {/* ------------------------------ Stage ------------------------------ */}
        <div className="relative min-w-0">
          <div
            ref={stageRef}
            className={cn('relative h-[clamp(440px,64vh,600px)] touch-pan-y select-none overflow-hidden rounded-[var(--radius-panel)]', !open && hoverFigure !== null && 'md:cursor-none')}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              mx.set(e.clientX - r.left);
              my.set(e.clientY - r.top);
            }}
          >
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[26%] bg-gradient-to-t from-[#e2ded5]/70 to-transparent" />

            {/* Heading swaps between the lineup title and the open look's name */}
            <div className="pointer-events-none absolute left-1 top-1 z-30 md:left-3 md:top-3">
              <AnimatePresence mode="wait" initial={false}>
                {open ? (
                  <motion.div key={`open-${look.id}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.45, ease: EASE }}>
                    <p className="eyebrow text-stone">{t('looks.lookNumber', { n: pad(index + 1) })}</p>
                    <h3 className="mt-1 text-[clamp(22px,2.4vw,34px)] font-medium tracking-[-0.03em]">{look.name}</h3>
                    <p className="mt-1 max-w-[30ch] text-[13px] text-stone">{look.mood}</p>
                  </motion.div>
                ) : (
                  <motion.div key="title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.45, ease: EASE }}>
                    <h2 className="text-[clamp(30px,3.6vw,54px)] font-medium leading-none tracking-[-0.045em]">
                      {t('looks.title')}
                      <span className="text-sage">.</span>
                    </h2>
                    <p className="mt-2 text-[13px] text-stone">
                      {n === 1 ? t('looks.subtitleOne') : t('looks.subtitle', { count: n })} <span className="hidden sm:inline">{t('looks.subtitleHint')}</span>
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <AnimatePresence>
              {open && (
                <motion.button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('looks.close')}
                  className="glass absolute right-2 top-2 z-30 flex h-11 w-11 items-center justify-center rounded-full transition hover:rotate-90 hover:bg-white md:right-3 md:top-3"
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.6 }}
                >
                  <X className="h-4 w-4" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Lineup */}
            <motion.div
              className="absolute inset-0"
              drag={open ? false : 'x'}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.18}
              onDragEnd={(_, info) => {
                if (info.offset.x < -50 || info.velocity.x < -380) go(1);
                else if (info.offset.x > 50 || info.velocity.x > 380) go(-1);
              }}
            >
              {looks.map((l, i) => {
                let d = i - index;
                if (d > n / 2) d -= n;
                if (d < -n / 2) d += n;
                const dist = Math.min(3, Math.abs(d));
                const visible = Math.abs(d) <= (desktop ? 3 : 1);
                const depth = DEPTH[dist]!;
                const isActive = d === 0;
                const hovered = hoverFigure === i && !open;
                const x = Math.sign(d) * SPREAD[dist]! * figW * (desktop ? 1 : 0.82);
                return (
                  <motion.div
                    key={l.id}
                    className="absolute bottom-[9%] left-1/2 origin-bottom"
                    style={{ width: figW, marginLeft: -figW / 2, zIndex: 10 - dist }}
                    initial={false}
                    animate={
                      open && !isActive
                        ? { x: x * 1.5, y: depth.y, scale: depth.scale * 0.9, opacity: 0, filter: 'blur(10px)' }
                        : {
                            x,
                            y: isActive && open ? -12 : hovered ? depth.y - 8 : depth.y,
                            scale: isActive && open ? zoom : hovered && !isActive ? depth.scale * 1.04 : depth.scale,
                            opacity: visible ? (hovered ? Math.min(1, depth.opacity + 0.25) : depth.opacity) : 0,
                            filter: `blur(${hovered ? depth.blur * 0.35 : depth.blur}px)`,
                          }
                    }
                    transition={{ type: 'spring', stiffness: 120, damping: 20, mass: 0.9 }}
                  >
                    {/* A div, not a button: the open look holds pin buttons. */}
                    <div
                      role={open ? undefined : 'button'}
                      tabIndex={visible && !open ? 0 : -1}
                      aria-hidden={!visible || (open && !isActive) || undefined}
                      aria-label={open ? undefined : t(isActive ? 'looks.openLook' : 'looks.showLook', { n: pad(i + 1), name: l.name })}
                      onClick={() => {
                        if (open || !visible) return;
                        if (isActive) setOpen(true);
                        else select(i);
                      }}
                      onKeyDown={(e) => {
                        if (open || (e.key !== 'Enter' && e.key !== ' ')) return;
                        e.preventDefault();
                        if (isActive) setOpen(true);
                        else select(i);
                      }}
                      onPointerEnter={(e) => e.pointerType === 'mouse' && setHoverFigure(i)}
                      onPointerLeave={() => setHoverFigure(null)}
                      className={cn('block w-full rounded-3xl outline-offset-8', open ? 'cursor-default' : 'cursor-pointer', !visible && 'pointer-events-none')}
                    >
                      <motion.div
                        animate={isActive && !reduce ? { y: [0, -4, 0] } : { y: 0 }}
                        transition={isActive && !reduce ? { duration: 5, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.4 }}
                      >
                        <LookFigure
                          look={l}
                          highlight={isActive ? highlight : null}
                          pins={isActive && open}
                          pinScale={1 / zoom}
                          activePin={activePin}
                          onPin={focusRow}
                          onPieceHover={isActive && open ? setHighlight : undefined}
                          pieceRefs={isActive ? pieceRefs : undefined}
                        />
                      </motion.div>
                    </div>
                  </motion.div>
                );
              })}
            </motion.div>

            {/* Cursor badge */}
            <AnimatePresence>
              {hoverFigure !== null && !open && (
                <motion.span
                  aria-hidden
                  className="pointer-events-none absolute left-0 top-0 z-40 hidden h-[68px] w-[68px] items-center justify-center rounded-full border border-ink/10 bg-white/90 text-[10px] font-semibold tracking-[0.14em] text-ink shadow-[0_12px_30px_-10px_rgba(0,0,0,.35)] backdrop-blur md:flex"
                  style={{ x: bx, y: by, translateX: '-50%', translateY: '-50%' }}
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                >
                  {hoverFigure === index ? t('looks.view') : t('looks.lookBadge', { n: pad(hoverFigure + 1) })}
                </motion.span>
              )}
            </AnimatePresence>

            {open && (
              <p className="pointer-events-none absolute inset-x-0 bottom-3 z-20 text-center text-[10px] font-medium uppercase tracking-[0.2em] text-stone">{t('looks.tapPin')}</p>
            )}
          </div>

          {/* Timeline */}
          <div className="mt-3 flex items-center gap-2 md:gap-4">
            <button type="button" onClick={() => go(-1)} aria-label={t('looks.previous')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:-translate-x-0.5 hover:bg-white/80 active:scale-90">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 flex-1 items-end gap-1.5 md:gap-2" role="tablist" aria-label={t('looks.tablist')}>
              {looks.map((l, i) => {
                const active = i === index;
                return (
                  <button
                    key={l.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => select(i)}
                    className={cn('group/seg min-w-0 text-left transition-[flex-grow] duration-500 ease-[var(--ease-out-expo)]', active ? 'flex-[4]' : 'flex-1')}
                  >
                    <span className="block h-[2px] overflow-hidden rounded-full bg-ink/12 transition-colors group-hover/seg:bg-ink/30">
                      {active ? <motion.span className="block h-full bg-ink" style={{ width: reduce || !playing ? '100%' : progressWidth }} /> : null}
                    </span>
                    <span className={cn('mt-2 flex items-baseline gap-2 truncate text-[11px] tabular-nums tracking-wide', active ? 'text-ink' : 'text-stone group-hover/seg:text-ink')}>
                      {pad(i + 1)}
                      {active && <span className="truncate font-medium">{l.name}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? t('looks.pause') : t('looks.play')}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/80 active:scale-90"
            >
              {playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
            </button>
            <button type="button" onClick={() => go(1)} aria-label={t('looks.next')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:translate-x-0.5 hover:bg-white/80 active:scale-90">
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* ------------------------------ Panel ------------------------------ */}
        <aside
          className="glass flex min-h-0 flex-col rounded-[var(--radius-panel)] !bg-white/70 p-4 lg:h-[clamp(440px,64vh,600px)] lg:p-5"
          onPointerEnter={() => setPanelHover(true)}
          onPointerLeave={() => {
            setPanelHover(false);
            setHighlight(null);
          }}
        >
          <div className="flex items-baseline justify-between">
            <p className="text-[15px] font-semibold tracking-tight">{t('looks.inThisLook')}</p>
            <p className="eyebrow text-stone">{t('looks.pieceCount', { count: look.pieces.length })}</p>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.ul
              key={look.id}
              className="no-scrollbar -mx-1 mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto px-1"
              initial="hidden"
              animate="show"
              exit="hidden"
              variants={{ show: { transition: { staggerChildren: 0.06 } }, hidden: {} }}
              data-lenis-prevent
            >
              {look.pieces.map((p, i) => {
                const variant = variantFor(p);
                const inBag = bag.hasProduct(p.product.id);
                const colourSizes = p.product.sizes.filter((s) => p.product.variants.some((v) => v.color === p.color && v.size === s && v.stock > 0));
                return (
                  <motion.li
                    key={p.product.id}
                    ref={(el) => void (rowRefs.current[i] = el)}
                    variants={{ hidden: { opacity: 0, x: 18 }, show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE } } }}
                    onPointerEnter={() => setHighlight(i)}
                    className={cn(
                      'group/row relative flex items-center gap-3 rounded-2xl p-2 transition-colors duration-300',
                      activePin === i || highlight === i ? 'bg-white shadow-[0_10px_30px_-18px_rgba(0,0,0,.35)]' : 'hover:bg-white/70',
                    )}
                  >
                    <span className="relative">
                      <ProductThumb
                        src={pickImage(p.product.images, p.color)}
                        art={p.product.art}
                        hex={p.hex}
                        alt=""
                        sizes="64px"
                        className="h-16 w-14 rounded-xl transition-transform duration-500 group-hover/row:scale-105"
                      />
                      <span className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-semibold text-paper">{i + 1}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="eyebrow truncate !text-[9px] text-stone">
                        {categoryName(t, p.product.category.slug, p.product.category.name)} · {p.color}
                      </p>
                      <Link href={`/product/${p.product.slug}?color=${encodeURIComponent(p.color)}`} className="block truncate text-[14px] font-medium hover:underline">
                        {p.product.name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-[12px]">
                        <span className="tabular-nums">{formatPrice(p.product.priceCents, { compact: true })}</span>
                        {colourSizes.length > 1 ? (
                          <select
                            aria-label={t('looks.sizeFor', { name: p.product.name })}
                            // Chrome on iPhone adds __gcruniqueid to fields before React hydrates.
                            suppressHydrationWarning
                            value={variant?.size ?? ''}
                            onChange={(e) => setSizes((s) => ({ ...s, [`${look.id}:${p.product.id}`]: e.target.value }))}
                            className="h-6 rounded-full bg-paper-deep px-2 text-[11px] outline-none transition hover:bg-sand"
                          >
                            {colourSizes.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-stone">{colourSizes[0] ?? t('soldOut')}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => addPiece(i)}
                      disabled={!variant || bag.pending.has(variant.id)}
                      aria-label={t('looks.addPiece', { name: p.product.name })}
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition duration-300 disabled:opacity-40',
                        inBag ? 'bg-sage text-white' : 'bg-paper-deep text-ink hover:rotate-90 hover:bg-ink hover:text-paper',
                      )}
                    >
                      {inBag ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    </button>
                  </motion.li>
                );
              })}
            </motion.ul>
          </AnimatePresence>
          <div className="mt-3 border-t border-ink/8 pt-3">
            <div className="flex items-baseline justify-between text-[13px]">
              <span className="text-stone">{t('looks.completeLook')}</span>
              <span className="text-[17px] font-semibold tabular-nums">{formatPrice(total, { compact: true })}</span>
            </div>
            <Button onClick={addAll} loading={addingAll} className="group/all mt-3 w-full">
              {t('looks.addAll')} <ArrowRight className="h-4 w-4 transition-transform group-hover/all:translate-x-1" />
            </Button>
            {!open && (
              <button type="button" onClick={() => setOpen(true)} className="mt-2 flex w-full items-center justify-center gap-1 text-[12px] text-stone transition hover:text-ink">
                {t('looks.stepIn')} <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
