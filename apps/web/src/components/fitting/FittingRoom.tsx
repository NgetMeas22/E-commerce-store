'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';
import { ChevronLeft, ChevronRight, Eye, Heart, ShoppingBag } from 'lucide-react';
import type { ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { pickVariant } from '@/lib/variants';
import { useBag } from '@/components/providers/BagProvider';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { ProductMedia, ProductThumb } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { SizePills, Swatches } from '@/components/ui/Selectors';
import { Button } from '@/components/ui/Button';
import { ColorChange } from '@/components/ui/ColorChange';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useLocale, useT } from '@/components/providers/LocaleProvider';

type Tab = { slug: string; name: string };

/**
 * The Fitting Room — a spatial browser. The selected item stands centre-stage in front of a giant
 * category word; the rest of the category floats on frosted glass cards that shrink and blur with
 * distance. A glass dock holds everything needed to buy.
 */
export function FittingRoom({ products, tabs }: { products: ProductListItem[]; tabs: Tab[] }) {
  const bag = useBag();
  const wishlist = useWishlist();
  const t = useT();
  const [tab, setTab] = useState(tabs[0]?.slug ?? '');
  const list = useMemo(() => products.filter((p) => p.category.slug === tab), [products, tab]);
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState(1);
  const product = list[index] ?? list[0];
  const [color, setColor] = useState('');
  const [size, setSize] = useState<string | undefined>();
  const stageRef = useRef<HTMLDivElement>(null);
  const desktop = useMediaQuery('(min-width: 1024px)', true);
  const roomRef = useRef<HTMLDivElement>(null);
  const [roomW, setRoomW] = useState(1280);
  useEffect(() => {
    const el = roomRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setRoomW(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const gap = Math.max(250, Math.min(330, roomW * 0.225));
  const step = Math.max(150, Math.min(195, roomW * 0.13));

  // Reset selection when category or product changes.
  useEffect(() => setIndex(0), [tab]);
  useEffect(() => {
    if (!product) return;
    const c = product.colors.find((x) => x.inStock)?.name ?? product.colors[0]?.name ?? '';
    setColor(c);
    setSize(pickVariant(product, c)?.size);
  }, [product]);

  const go = useCallback(
    (delta: number) => {
      if (!list.length) return;
      setDir(delta > 0 ? 1 : -1);
      setIndex((i) => (i + delta + list.length) % list.length);
    },
    [list.length],
  );

  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sectionRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      const r = sectionRef.current?.getBoundingClientRect();
      if (!r || r.top > window.innerHeight * 0.5 || r.bottom < window.innerHeight * 0.5) return;
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  if (!product) return null;
  const hex = product.colors.find((c) => c.name === color)?.hex ?? product.colors[0]?.hex ?? '#ccc';
  const photo = pickImage(product.images, color);
  const framed = !!photo && !photo.transparent;
  const variant = product.variants.find((v) => v.color === color && v.size === size);
  const tabName = tabs.find((x) => x.slug === tab)?.name ?? '';
  const saved = wishlist.has(product.id);

  const add = () => {
    if (!variant) return;
    bag.add(variant.id, 1, { from: stageRef.current, art: product.art, color: hex, image: photo?.url, productName: product.name });
  };

  // Visible carousel slots on each side.
  const side = desktop ? 3 : 0;
  const slots: { d: number; p: ProductListItem; i: number }[] = [];
  const others = list.length - 1;
  const right = Math.min(side, Math.ceil(others / 2));
  const left = Math.min(side, Math.floor(others / 2));
  for (let d = -left; d <= right; d++) {
    if (d === 0) continue;
    const i = (((index + d) % list.length) + list.length) % list.length;
    slots.push({ d, p: list[i]!, i });
  }

  return (
    <section ref={sectionRef} aria-label={t('home.fittingRoom')} className="grain relative isolate overflow-hidden bg-[linear-gradient(180deg,#efe9df_0%,#f5f2ec_55%,#e9e1d3_100%)] pb-8 pt-24 md:pt-28">
      {/* Ambient light: window glow + foliage blobs */}
      <div aria-hidden className="pointer-events-none absolute -left-40 top-10 -z-10 h-[520px] w-[520px] rounded-full bg-[#9fb18c]/35 blur-[90px]" />
      <div aria-hidden className="pointer-events-none absolute -right-32 bottom-0 -z-10 h-[460px] w-[460px] rounded-full bg-[#b6c49f]/30 blur-[90px]" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[420px] w-[900px] -translate-x-1/2 rounded-full bg-white/70 blur-[80px]" />

      {/* Category pills */}
      <div className="relative z-20 flex justify-center px-4">
        <div role="tablist" aria-label={t('home.fitting.categories')} className="glass no-scrollbar flex max-w-full gap-0.5 overflow-x-auto rounded-full p-1">
          {tabs.map((x) => (
            <button
              key={x.slug}
              role="tab"
              aria-selected={x.slug === tab}
              onClick={() => setTab(x.slug)}
              className={cn('relative h-10 shrink-0 rounded-full px-4 text-[13px] font-medium transition-colors', x.slug === tab ? 'text-ink' : 'text-ink/60 hover:text-ink')}
            >
              {x.slug === tab && <motion.span layoutId="fit-tab" className="absolute inset-0 rounded-full bg-white shadow-[0_4px_14px_-4px_rgba(0,0,0,.2)]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
              <span className="relative">{x.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div ref={roomRef} className="relative mx-auto mt-4 h-[clamp(380px,56vh,560px)] max-w-[1440px]">
        {/* Giant faded wordmark */}
        <AnimatePresence mode="popLayout">
          <motion.p
            key={tab}
            aria-hidden
            initial={{ opacity: 0, y: 40, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -30, filter: 'blur(8px)' }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="display pointer-events-none absolute inset-x-0 top-[4%] select-none whitespace-nowrap text-center uppercase text-white [text-shadow:0_18px_60px_rgba(120,100,70,.18)]"
            // Scale with word length so long names (OUTERWEAR, ACCESSORIES) still fit the width.
            style={{ fontSize: `min(300px, ${Math.min(19, 92 / Math.max(4, tabName.length)).toFixed(2)}vw)` }}
          >
            {tabName}
          </motion.p>
        </AnimatePresence>

        {/* Depth carousel */}
        {slots.map(({ d, p, i }) => (
          <CarouselCard key={`${tab}-${p.id}`} product={p} offset={d} gap={gap} step={step} onSelect={() => { setDir(d > 0 ? 1 : -1); setIndex(i); }} />
        ))}

        {/* Centre stage */}
        <motion.div
          className="absolute left-1/2 top-[6%] z-10 h-[86%] w-[min(78vw,360px)] -translate-x-1/2 touch-pan-y"
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.25}
          onDragEnd={(_, info) => {
            if (info.offset.x < -60 || info.velocity.x < -400) go(1);
            else if (info.offset.x > 60 || info.velocity.x > 400) go(-1);
          }}
        >
          <AnimatePresence mode="popLayout" custom={dir} initial={false}>
            <motion.div
              key={`${product.id}`}
              ref={stageRef}
              custom={dir}
              variants={{
                enter: (d: number) => ({ opacity: 0, x: d * 120, scale: 0.9, filter: 'blur(6px)' }),
                center: { opacity: 1, x: 0, scale: 1, filter: 'blur(0px)' },
                exit: (d: number) => ({ opacity: 0, x: d * -120, scale: 0.9, filter: 'blur(6px)' }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ type: 'spring', stiffness: 220, damping: 28 }}
              className="h-full w-full drop-shadow-[0_40px_40px_rgba(70,60,40,.25)]"
            >
              <motion.div
                className={cn('h-full w-full', framed && 'overflow-hidden rounded-[30px] bg-white/40 shadow-[0_30px_60px_-20px_rgba(70,60,40,.35)] ring-1 ring-white/70')}
                animate={{ y: [0, -8, 0] }}
                transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
              >
                <ColorChange value={color} hex={hex} ripple={!framed} className="h-full w-full">
                  <ProductMedia product={product} color={color} hex={hex} image={photo} fit={framed ? 'cover' : 'contain'} sizes="360px" title={t('shop.nameInColor', { name: product.name, color })} />
                </ColorChange>
              </motion.div>
            </motion.div>
          </AnimatePresence>
        </motion.div>

        {/* Arrows */}
        <button onClick={() => go(-1)} aria-label={t('home.fitting.prev')} className="glass absolute left-3 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full transition hover:bg-white active:scale-90 md:left-6">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button onClick={() => go(1)} aria-label={t('home.fitting.next')} className="glass absolute right-3 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full transition hover:bg-white active:scale-90 md:right-6">
          <ChevronRight className="h-5 w-5" />
        </button>

        {/* Vertical glass toolbar */}
        <div className="glass absolute left-6 top-[14%] z-30 hidden flex-col gap-1 rounded-full p-1.5 xl:flex">
          <button onClick={() => wishlist.toggle(product)} aria-pressed={saved} aria-label={t(saved ? 'shop.removeFromWishlist' : 'shop.saveToWishlist')} className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-white">
            <Heart className={cn('h-[18px] w-[18px]', saved && 'fill-danger text-danger')} />
          </button>
          <Link href={`/product/${product.slug}?color=${encodeURIComponent(color)}`} aria-label={t('home.fitting.viewDetails')} className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-white">
            <Eye className="h-[18px] w-[18px]" />
          </Link>
          <button onClick={() => bag.setOpen(true)} aria-label={t('home.fitting.openBag')} className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-white">
            <ShoppingBag className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {/* Progress dots (mobile) */}
      <div className="mt-1 flex flex-wrap justify-center px-4 lg:hidden">
        {list.map((p, i) => (
          <button
            key={p.id}
            onClick={() => setIndex(i)}
            aria-label={t('home.fitting.show', { name: p.name })}
            aria-current={i === index || undefined}
            className="flex h-6 items-center px-[3px]"
          >
            <span className={cn('block h-1.5 rounded-full transition-all', i === index ? 'w-6 bg-ink' : 'w-1.5 bg-ink/20')} />
          </button>
        ))}
      </div>

      {/* Buy dock */}
      <motion.div layout className="glass relative z-30 mx-3 mt-4 flex flex-col gap-4 rounded-[26px] p-3 md:mx-auto md:w-fit md:max-w-[calc(100vw-48px)] md:flex-row md:items-center md:gap-6 md:rounded-full md:p-2 md:pr-2">
        <div className="flex items-center gap-3 md:pl-1">
          <ProductThumb src={photo} art={product.art} hex={hex} alt="" sizes="56px" className="h-14 w-14 rounded-2xl bg-white/70 md:rounded-full" />
          <div className="min-w-0 md:w-40">
            <AnimatePresence mode="wait">
              <motion.div key={product.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                <Link href={`/product/${product.slug}`} className="block truncate text-[15px] font-semibold hover:underline">
                  {product.name}
                </Link>
                <p className="text-[13px] text-stone">{formatPrice(product.priceCents, { compact: true })}</p>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[11px] text-stone md:hidden">{t('size')}</p>
          <SizePills
            compact
            sizes={product.sizes}
            value={size}
            onChange={setSize}
            layoutId="fit-size"
            isAvailable={(s) => !!product.variants.find((v) => v.color === color && v.size === s && v.stock > 0)}
          />
        </div>
        <div>
          <p className="mb-1.5 text-[11px] text-stone">
            {t('colour')} · <span className="text-ink">{color}</span>
          </p>
          <Swatches size="sm" colors={product.colors} value={color} onChange={(c) => { setColor(c); setSize(pickVariant(product, c)?.size); }} layoutId="fit-swatch" />
        </div>
        <Button onClick={add} disabled={!variant} loading={variant ? bag.pending.has(variant.id) : false} className="md:ml-2">
          <ShoppingBag className="h-4 w-4" /> {variant ? t('shop.addToBag') : t('shop.pickSize')}
        </Button>
      </motion.div>
    </section>
  );
}

function CarouselCard({ product, offset, gap, step, onSelect }: { product: ProductListItem; offset: number; gap: number; step: number; onSelect: () => void }) {
  const dist = Math.abs(offset);
  const sign = Math.sign(offset);
  const x = sign * (gap + (dist - 1) * step);
  const scale = dist === 1 ? 1 : dist === 2 ? 0.78 : 0.64;
  const cardColor = product.colors.find((c) => c.inStock)?.name ?? product.colors[0]?.name;
  const hex = product.colors.find((c) => c.inStock)?.hex ?? product.colors[0]?.hex ?? '#ccc';
  const hasPhoto = !!pickImage(product.images, cardColor);
  const [hover, setHover] = useState(false);
  const { t, locale } = useLocale();
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const bx = useSpring(mx, { stiffness: 400, damping: 30 });
  const by = useSpring(my, { stiffness: 400, damping: 30 });

  return (
    <motion.button
      type="button"
      onClick={onSelect}
      aria-label={t('home.fitting.tryOn', { name: product.name })}
      className="glass absolute left-1/2 top-1/2 z-20 flex w-[190px] cursor-none flex-col items-center overflow-hidden rounded-[22px] p-4 pb-5 text-center !bg-white/35"
      initial={{ opacity: 0, x: `calc(-50% + ${x * 1.2}px)`, y: '-50%', scale: scale * 0.9 }}
      animate={{
        opacity: dist === 3 ? 0.55 : dist === 2 ? 0.85 : 1,
        x: `calc(-50% + ${x}px)`,
        y: '-50%',
        scale,
        filter: dist >= 3 ? 'blur(2px)' : 'blur(0px)',
        zIndex: 30 - dist,
      }}
      exit={{ opacity: 0, scale: scale * 0.85 }}
      transition={{ type: 'spring', stiffness: 200, damping: 26 }}
      whileHover={{ scale: scale * 1.05, opacity: 1 }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        mx.set(e.clientX - r.left);
        my.set(e.clientY - r.top);
      }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <div className={cn('relative aspect-[4/4.4] w-full', hasPhoto && 'overflow-hidden rounded-[14px]')}>
        <ProductMedia product={product} color={cardColor} hex={hex} fit={hasPhoto ? 'cover' : 'contain'} sizes="190px" />
      </div>
      <p className="mt-2 text-[13px] font-medium text-ink/80">{product.name}</p>
      <p className="text-[17px] font-semibold">{formatPrice(product.priceCents, { compact: true })}</p>
      {/* Cursor-following TRY ON badge */}
      <AnimatePresence>
        {hover && (
          <motion.span
            className={cn(
              'pointer-events-none absolute left-0 top-0 flex h-[72px] w-[72px] items-center justify-center rounded-full bg-white text-center text-[11px] font-bold text-ink shadow-[0_10px_30px_-8px_rgba(0,0,0,.35)]',
              locale === 'km' ? 'leading-snug' : 'tracking-[0.08em]',
            )}
            style={{ x: bx, y: by, translateX: '-50%', translateY: '-50%' }}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 28 }}
          >
            {t('home.fitting.tryOnBadge')}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
