'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useVelocity,
  type MotionValue,
} from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { pickVariant } from '@/lib/variants';
import { useBag } from '@/components/providers/BagProvider';
import { Hanger } from '@/components/product/ProductArt';
import { ProductMedia } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { Modal } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { SizePills, Swatches } from '@/components/ui/Selectors';
import { Price, Rating } from '@/components/ui/Misc';
import { WishlistButton } from '@/components/product/WishlistButton';

export type RackEntry = { key: string; product: ProductListItem; color: string; hex: string };

/** Turn products into rack entries; optionally hang each colourway separately for a colourful rail. */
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

/**
 * THE RAIL — garments hanging on a chrome rail.
 * Hover to sway · Click to view · Double-click to add · Drag (or scroll sideways) to slide.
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
  const [viewing, setViewing] = useState<RackEntry | null>(null);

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
      <div className="pointer-events-none absolute inset-x-0 top-[18px] z-0 h-[5px] rounded-full bg-gradient-to-b from-[#f2f3f5] via-[#9a9ea6] to-[#4a4d53] shadow-[0_6px_18px_rgba(0,0,0,.6)]" />
      <div ref={viewport} className="relative overflow-hidden" data-lenis-prevent-wheel>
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
            <RackItem key={e.key} entry={e} index={i} lean={lean} dragging={dragging} onView={() => setViewing(e)} />
          ))}
        </motion.div>
      </div>

      {showHint && (
        <div className="mt-2 flex items-center justify-between gap-4 px-[6vw]">
          <p className="text-[12px] tracking-wide text-white/45">
            <span className="hidden md:inline">Hover to sway · Click to view · Double-click to add to bag · Drag to slide the rail</span>
            <span className="md:hidden">Tap to view · Double-tap to add · Swipe the rail</span>
          </p>
          <div className="flex gap-2">
            <button onClick={() => slideBy(520)} aria-label="Slide rail left" className="glass-dark flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button onClick={() => slideBy(-520)} aria-label="Slide rail right" className="glass-dark flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <RackView entry={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function RackItem({
  entry,
  index,
  lean,
  dragging,
  onView,
}: {
  entry: RackEntry;
  index: number;
  lean: MotionValue<number>;
  dragging: React.RefObject<boolean>;
  onView: () => void;
}) {
  const bag = useBag();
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
  const isBottom = ['trousers', 'jeans', 'shorts'].includes(product.art);
  const isBag = ['tote', 'backpack', 'crossbody'].includes(product.art);
  const photo = pickImage(product.images, color);
  const framed = !!photo && !photo.transparent;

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
      style={{ width: `clamp(${ITEM_W.base}px, 22vw, ${ITEM_W.md}px)` }}
      initial={{ opacity: 0, y: -40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: Math.min(index, 8) * 0.06, type: 'spring', stiffness: 180, damping: 16 }}
    >
      <motion.div className="relative origin-[50%_14px]" style={{ rotate }}>
        <Hanger className={cn('relative z-10 mx-auto h-auto w-[58%]', isBottom && 'w-[48%]')} />
        <motion.button
          type="button"
          onPointerEnter={(e) => {
            lastPointer.current = null;
            if (e.pointerType === 'mouse') impulse((e.movementX || 1) * 40);
          }}
          onPointerMove={onPointerMove}
          onClick={onClick}
          onKeyDown={(e) => {
            if (e.key.toLowerCase() === 'a') {
              e.preventDefault();
              add();
            }
          }}
          aria-label={`${product.name}, ${color}, ${formatPrice(product.priceCents, { compact: true })}. Press Enter to view, A to add to bag.`}
          className="group relative -mt-[18%] block w-full rounded-3xl outline-offset-4"
          animate={flying ? { y: [-0, -40, -30], scale: [1, 0.92, 0.9], opacity: [1, 0, 0] } : { y: 0, scale: 1, opacity: 1 }}
          transition={flying ? { duration: 0.5, times: [0, 0.6, 1] } : { type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }}
          whileHover={{ scale: 1.03 }}
        >
          <div ref={garment} className={cn('pointer-events-none mx-auto drop-shadow-[0_30px_30px_rgba(0,0,0,.55)]', isBag && !framed ? 'mt-[-6%] w-[78%]' : 'w-full')}>
            {/* A real photo hangs as a clipped photo card; cut-outs and SVG art hang as the garment itself. */}
            <motion.div
              layoutId={`rack-art-${entry.key}`}
              className={cn(
                framed && 'relative mx-auto mt-[12%] aspect-[4/5] w-[84%] overflow-hidden rounded-[18px] bg-stage-2 ring-1 ring-white/15',
                photo?.transparent && 'relative aspect-[10/11]',
              )}
            >
              <ProductMedia product={product} color={color} hex={hex} image={photo} fit={framed ? 'cover' : 'contain'} sizes="(min-width: 768px) 260px, 210px" />
              {framed && <span className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/35 to-transparent" />}
            </motion.div>
          </div>
          {/* Paper price tag */}
          <motion.div
            className="pointer-events-none absolute left-[56%] top-[24%] w-[64px] origin-top rounded-[4px] bg-tag px-1.5 pb-2 pt-3 text-center text-ink shadow-[0_8px_16px_rgba(0,0,0,.35)] md:w-[72px]"
            style={{ rotate: tagRotate }}
          >
            <span className="absolute left-1/2 top-1 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-stage/80" />
            <span className="block font-serif text-[10px] uppercase leading-none tracking-wider">Krama</span>
            <span className="mt-0.5 block truncate text-[7px] text-stone">{product.name}</span>
            <span className="mx-auto mt-1 block h-px w-6 bg-ink/40" />
            <span className="mt-1 block font-serif text-[19px] leading-none md:text-[21px]">{formatPrice(product.priceCents, { compact: true })}</span>
          </motion.div>
        </motion.button>
      </motion.div>
    </motion.div>
  );
}

/** Click-to-view: the garment glides forward (shared layout) into a focused quick view. */
function RackView({ entry, onClose }: { entry: RackEntry | null; onClose: () => void }) {
  const bag = useBag();
  const [color, setColor] = useState(entry?.color ?? '');
  const [size, setSize] = useState<string | undefined>();
  const artRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (entry) {
      setColor(entry.color);
      setSize(pickVariant(entry.product, entry.color)?.size);
    }
  }, [entry]);

  const product = entry?.product;
  const hex = product?.colors.find((c) => c.name === color)?.hex ?? entry?.hex ?? '#ccc';
  const variant = product?.variants.find((v) => v.color === color && v.size === size);

  const photo = product ? pickImage(product.images, color) : null;
  const framed = !!photo && !photo.transparent;

  const add = async () => {
    if (!product || !variant) return;
    const ok = await bag.add(variant.id, 1, { from: artRef.current, art: product.art, color: hex, image: photo?.url, productName: product.name });
    if (ok) onClose();
  };

  return (
    <Modal open={!!entry} onClose={onClose} label={product?.name ?? 'Product'} className="max-w-4xl !bg-stage-2 text-white">
      {product && entry && (
        <div className="grid md:grid-cols-[1.1fr_1fr]">
          <div className="relative flex items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_20%,#2a2b2f_0%,#111113_65%)] p-10">
            <motion.div
              ref={artRef}
              layoutId={`rack-art-${entry.key}`}
              className={cn(
                'w-full max-w-[380px] drop-shadow-[0_40px_40px_rgba(0,0,0,.6)]',
                framed && 'relative aspect-[4/5] overflow-hidden rounded-[22px] ring-1 ring-white/10',
                photo?.transparent && 'relative aspect-[10/11]',
              )}
            >
              <ProductMedia product={product} color={color} hex={hex} image={photo} fit={framed ? 'cover' : 'contain'} sizes="(min-width: 768px) 380px, 80vw" />
            </motion.div>
          </div>
          <motion.div className="flex flex-col p-7 md:p-9" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.12 }}>
            <p className="eyebrow text-white/50">{product.category.name}</p>
            <h3 className="mt-2 text-3xl font-semibold tracking-[-0.03em]">{product.name}</h3>
            <div className="mt-3 flex items-center gap-4">
              <Price cents={product.priceCents} compareAt={product.compareAtCents} className="text-xl" dark />
              <Rating value={product.rating} count={product.ratingCount} className="text-white/60 [&_span]:text-white [&_svg]:fill-white [&_svg]:text-white" />
            </div>
            <div className="mt-7">
              <p className="mb-3 text-[13px] text-white/60">
                Colour · <span className="text-white">{color}</span>
              </p>
              <Swatches colors={product.colors} value={color} onChange={(c) => { setColor(c); setSize(pickVariant(product, c)?.size); }} layoutId="rackview-sw" dark />
            </div>
            <div className="mt-6 [&_button[aria-checked=false]]:bg-white/10 [&_button[aria-checked=false]]:text-white">
              <p className="mb-3 text-[13px] text-white/60">Size</p>
              <SizePills
                sizes={product.sizes}
                value={size}
                onChange={setSize}
                layoutId="rackview-size"
                isAvailable={(s) => !!product.variants.find((v) => v.color === color && v.size === s && v.stock > 0)}
              />
            </div>
            <div className="mt-auto flex gap-2 pt-8">
              <Button size="lg" variant="light" className="flex-1" onClick={add} disabled={!variant} loading={variant ? bag.pending.has(variant.id) : false}>
                {variant ? `Add to bag · ${formatPrice(product.priceCents, { compact: true })}` : 'Select a size'}
              </Button>
              <WishlistButton product={product} size="lg" className="!border-white/15 !bg-white/10 !text-white" />
            </div>
            <Link href={`/product/${product.slug}?color=${encodeURIComponent(color)}`} className="mt-4 inline-flex items-center gap-1 text-[13px] text-white/60 transition hover:text-white">
              View full details <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </motion.div>
        </div>
      )}
    </Modal>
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

