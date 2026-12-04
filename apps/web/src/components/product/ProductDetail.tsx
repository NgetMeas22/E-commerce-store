'use client';

import Link from 'next/link';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { ChevronDown, ChevronRight, Ruler, RotateCcw, ShoppingBag, Truck } from 'lucide-react';
import type { ProductDetail as Product, ProductImage, ProductListItem } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { imagesForColor } from '@/lib/media';
import { useBag } from '@/components/providers/BagProvider';
import { ProductMedia, ProductThumb } from './ProductMedia';
import { ColorChange } from '@/components/ui/ColorChange';
import { WishlistButton } from './WishlistButton';
import { ProductCard } from './ProductCard';
import { Button } from '@/components/ui/Button';
import { Badge, Price, Rating, SplitText } from '@/components/ui/Misc';
import { QuantityStepper, SizePills, Swatches } from '@/components/ui/Selectors';
import { Modal } from '@/components/ui/Overlay';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryName } from '@/lib/i18n';
import { sizeLabel } from '@/components/shop/labels';

export function ProductDetail({ product, related }: { product: Product; related: ProductListItem[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const bag = useBag();
  const t = useT();
  const initialColor =
    product.colors.find((c) => c.name === params.get('color'))?.name ?? product.colors.find((c) => c.inStock)?.name ?? product.colors[0]!.name;
  const [color, setColor] = useState(initialColor);
  const [size, setSize] = useState<string | undefined>(product.sizes.length === 1 ? product.sizes[0] : undefined);
  const [qty, setQty] = useState(1);
  const [sizeError, setSizeError] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const buyRef = useRef<HTMLDivElement>(null);
  const buyInView = useInView(buyRef, { margin: '0px 0px -40px 0px' });

  const hex = product.colors.find((c) => c.name === color)?.hex ?? '#ccc';
  const variant = product.variants.find((v) => v.color === color && v.size === size);
  const stockFor = (s: string) => product.variants.find((v) => v.color === color && v.size === s)?.stock ?? 0;
  const inBag = bag.items.find((i) => i.variant.id === variant?.id);
  const gallery = imagesForColor(product.images, color);
  const photo = gallery[photoIndex] ?? gallery[0] ?? null;

  // Keep ?color= in sync so links are shareable (no history entry spam).
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('color', color);
    window.history.replaceState(null, '', url.toString());
    setPhotoIndex(0);
    if (size && stockFor(size) === 0) setSize(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color]);

  const add = async () => {
    if (!variant) {
      setSizeError(true);
      return;
    }
    await bag.add(variant.id, qty, { from: stageRef.current, art: product.art, color: hex, image: photo?.url, productName: product.name });
  };

  const category = categoryName(t, product.category.slug, product.category.name);
  const label = t('shop.nameInColor', { name: product.name, color });

  const stockNote = variant
    ? variant.stock === 0
      ? { tone: 'text-danger', text: t('sizeSoldOut') }
      : variant.stock <= 3
        ? { tone: 'text-danger', text: t('shop.lowStock', { count: variant.stock }) }
        : { tone: 'text-success', text: t('shop.inStockShips') }
    : null;

  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-24 sm:px-8 md:pt-28">
      <nav aria-label={t('shop.breadcrumb')} className="mb-5 flex min-w-0 items-center gap-1.5 text-[12px] text-stone">
        <Link href="/shop" className="shrink-0 py-1 hover:text-ink">
          {t('shop')}
        </Link>
        <ChevronRight className="h-3 w-3 shrink-0" />
        <Link href={`/category/${product.category.slug}`} className="shrink-0 py-1 hover:text-ink">
          {category}
        </Link>
        <ChevronRight className="h-3 w-3 shrink-0" />
        <span className="min-w-0 truncate text-ink">{product.name}</span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-14">
        {/* Gallery */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <ZoomStage ref={stageRef} product={product} color={color} hex={hex} image={photo} label={label}>
            <div className="pointer-events-none absolute left-4 top-4 z-10 flex gap-1.5">
              {product.isNew && <Badge>{t('new')}</Badge>}
              {product.compareAtCents && <Badge tone="sale">{t('shop.saveAmount', { amount: formatPrice(product.compareAtCents - product.priceCents, { compact: true }) })}</Badge>}
            </div>
          </ZoomStage>
          {gallery.length > 1 ? (
            /* Photos of the selected colour. Padding keeps the selection ring from being clipped by the scroller. */
            <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto p-1">
              {gallery.map((img, i) => (
                <button
                  key={img.id}
                  onClick={() => setPhotoIndex(i)}
                  aria-label={t('shop.showPhoto', { index: i + 1, total: gallery.length })}
                  aria-pressed={img.id === photo?.id}
                  className={cn('shrink-0 rounded-2xl transition', img.id === photo?.id ? 'ring-2 ring-ink ring-offset-2 ring-offset-paper' : 'opacity-70 hover:opacity-100')}
                >
                  <ProductThumb src={img} art={product.art} hex={hex} alt="" className="h-24 w-20 rounded-2xl" />
                </button>
              ))}
            </div>
          ) : (
          /* Colourway thumbnails */
          <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto p-1">
            {product.colors.map((c) => (
              <button
                key={c.name}
                onClick={() => setColor(c.name)}
                aria-label={t('shop.showColour', { color: c.name })}
                aria-pressed={c.name === color}
                className={cn(
                  'relative h-24 w-20 shrink-0 overflow-hidden rounded-2xl bg-paper-deep transition',
                  product.images.length ? 'p-0' : 'p-2',
                  c.name === color ? 'ring-2 ring-ink ring-offset-2 ring-offset-paper' : 'opacity-70 hover:opacity-100',
                )}
              >
                <ProductMedia product={product} color={c.name} hex={c.hex} sizes="80px" />
              </button>
            ))}
          </div>
          )}
        </div>

        {/* Buy panel */}
        <div className="pb-10">
          <p className="eyebrow text-stone">{category}</p>
          <h1 className="mt-2 text-[clamp(34px,4.2vw,56px)] font-semibold leading-[0.98] tracking-[-0.045em]">
            <SplitText text={product.name} />
          </h1>
          <div className="mt-4 flex items-center gap-4">
            <Price cents={product.priceCents} compareAt={product.compareAtCents} className="text-2xl font-medium" />
            <Rating value={product.rating} count={product.ratingCount} />
          </div>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-ink-soft">{product.description}</p>

          <div className="mt-8">
            <p className="mb-3 text-[13px]">
              {t('colour')} · <span className="font-semibold">{color}</span>
            </p>
            <Swatches colors={product.colors} value={color} onChange={setColor} layoutId="pdp-swatch" />
          </div>

          <div className="mt-7">
            <div className="mb-3 flex items-center justify-between">
              <p className={cn('text-[13px] transition-colors', sizeError && !size && 'text-danger')}>
                {sizeError && !size ? t('shop.pleaseChooseSize') : t('size')}
              </p>
              {product.sizes.length > 1 && (
                <button onClick={() => setGuideOpen(true)} className="-my-1.5 flex items-center gap-1.5 py-1.5 text-[12px] text-stone underline-offset-2 hover:text-ink hover:underline">
                  <Ruler className="h-3.5 w-3.5" /> {t('shop.sizeGuide')}
                </button>
              )}
            </div>
            <motion.div animate={sizeError && !size ? { x: [0, -8, 8, -5, 5, 0] } : { x: 0 }} transition={{ duration: 0.4 }}>
              <SizePills
                sizes={product.sizes}
                value={size}
                onChange={(s) => {
                  setSize(s);
                  setSizeError(false);
                  setQty(1);
                }}
                layoutId="pdp-size"
                isAvailable={(s) => stockFor(s) > 0}
              />
            </motion.div>
            <AnimatePresence mode="wait">
              {stockNote && (
                <motion.p key={stockNote.text} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cn('mt-3 text-[13px]', stockNote.tone)}>
                  ● {stockNote.text}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          {/* Phones: quantity and heart share the first row, the add button takes the full width below. */}
          <div ref={buyRef} className="mt-8 flex flex-wrap items-center gap-2">
            <QuantityStepper value={qty} onChange={setQty} max={Math.max(1, Math.min(10, variant?.stock ?? 10))} />
            <Button
              size="lg"
              className="order-last grow basis-full sm:order-none sm:basis-0 sm:min-w-[200px]"
              onClick={add}
              loading={variant ? bag.pending.has(variant.id) : false}
              disabled={!!variant && variant.stock === 0}
            >
              <ShoppingBag className="h-4 w-4" /> {t('shop.addToBagPrice', { price: formatPrice(product.priceCents * qty, { compact: true }) })}
            </Button>
            <WishlistButton product={product} size="lg" className="ml-auto sm:ml-0" />
          </div>
          <AnimatePresence>
            {inBag && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <p className="mt-3 flex items-center justify-between rounded-2xl bg-sage/15 px-4 py-3 text-[13px]">
                  <span>{t('shop.inYourBag', { count: inBag.quantity })}</span>
                  <button onClick={() => router.push('/checkout')} className="shrink-0 font-semibold underline-offset-2 hover:underline">
                    {t('shop.checkout')}
                  </button>
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="mt-8 grid grid-cols-2 gap-2">
            <div className="flex items-start gap-3 rounded-2xl bg-white/60 p-4 text-[13px]">
              <Truck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong className="block font-semibold">{t('shop.freeShipping')}</strong>
                <span className="text-stone">{t('shop.freeShippingNote')}</span>
              </span>
            </div>
            <div className="flex items-start gap-3 rounded-2xl bg-white/60 p-4 text-[13px]">
              <RotateCcw className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong className="block font-semibold">{t('shop.returns')}</strong>
                <span className="text-stone">{t('shop.returnsNote')}</span>
              </span>
            </div>
          </div>

          <div className="mt-8 border-t border-ink/10">
            <Accordion title={t('shop.details')} defaultOpen>
              <ul className="list-disc space-y-1.5 pl-5">
                {product.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </Accordion>
            <Accordion title={t('shop.materialCare')}>
              <p>{product.material}.</p>
              <p className="mt-2">{t('shop.careText')}</p>
            </Accordion>
            <Accordion title={t('shop.shippingReturns')}>
              <p>{t('shop.shippingReturnsText')}</p>
            </Accordion>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-16 md:mt-24">
          <h2 className="text-[clamp(28px,3.6vw,44px)] font-semibold tracking-[-0.04em]">
            <SplitText text={t('shop.completeLook')} />
          </h2>
          <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-10 md:gap-x-5 lg:grid-cols-4">
            {related.slice(0, 4).map((p, i) => (
              <ProductCard key={p.id} product={p} index={i} />
            ))}
          </div>
        </section>
      )}

      {/* Sticky mobile buy bar, appears once the main button scrolls away */}
      <AnimatePresence>
        {!buyInView && (
          <motion.div
            initial={{ y: 120 }}
            animate={{ y: 0 }}
            exit={{ y: 120 }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="glass fixed inset-x-3 bottom-[84px] z-40 flex items-center gap-3 rounded-full p-2 pl-3 md:bottom-4 md:left-auto md:right-4 md:w-[420px]"
          >
            <ProductThumb src={photo} art={product.art} hex={hex} alt="" sizes="44px" className="h-11 w-11 rounded-full bg-white/70" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{product.name}</span>
              <span className="text-[12px] text-stone">
                {color}
                {size ? ` · ${sizeLabel(t, size)}` : ''}
              </span>
            </span>
            <Button size="sm" onClick={add} loading={variant ? bag.pending.has(variant.id) : false}>
              {variant ? t('shop.addToBag') : t('shop.chooseSize')}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <SizeGuide open={guideOpen} onClose={() => setGuideOpen(false)} sizes={product.sizes} />
    </div>
  );
}


/** Product stage with cursor-following zoom (hover on desktop, tap to toggle on touch). */
type StageProps = { product: Product; color: string; hex: string; image: ProductImage | null; label: string; children?: React.ReactNode };
const ZoomStage = forwardRef<HTMLDivElement, StageProps>(function ZoomStage({ product, color, hex, image, label, children }, ref) {
  const t = useT();
  const framed = !!image && !image.transparent;
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState('50% 50%');
  return (
    <div
      ref={ref}
      className={cn('relative aspect-[4/4.2] overflow-hidden rounded-[var(--radius-panel)] bg-[radial-gradient(ellipse_at_50%_35%,#f8f5ef_0%,#e9e3d8_70%)]', zoom ? 'cursor-zoom-out' : 'cursor-zoom-in')}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
      }}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setZoom(true)}
      onPointerLeave={() => setZoom(false)}
      onClick={(e) => (e.nativeEvent as PointerEvent).pointerType !== 'mouse' && setZoom((z) => !z)}
    >
      {children}
      <motion.div
        className={cn('absolute', framed ? 'inset-0' : 'inset-[8%]')}
        style={{ transformOrigin: origin }}
        animate={{ scale: zoom ? (framed ? 2.2 : 1.9) : 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 28 }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={image?.id ?? product.art} className="h-full w-full" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
            <ColorChange value={color} hex={hex} ripple={!framed} className="h-full w-full">
              <ProductMedia product={product} color={color} hex={hex} image={image} fit={framed ? 'cover' : 'contain'} sizes="(min-width: 1024px) 55vw, 100vw" priority title={label} />
            </ColorChange>
          </motion.div>
        </AnimatePresence>
      </motion.div>
      <span className="glass pointer-events-none absolute bottom-4 right-4 rounded-full px-3 py-1.5 text-[11px] font-medium">{zoom ? t('shop.zoomExplore') : <><span className="pointer-coarse:hidden">{t('shop.zoomHover')}</span><span className="hidden pointer-coarse:inline">{t('shop.zoomTap')}</span></>}</span>
    </div>
  );
});

function Accordion({ title, children, defaultOpen }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div className="border-b border-ink/10">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between py-4 text-left text-[15px] font-medium">
        {title}
        <ChevronDown className={cn('h-4 w-4 transition-transform duration-300', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }} className="overflow-hidden">
            <div className="pb-5 text-[14px] leading-relaxed text-ink-soft">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SizeGuide({ open, onClose, sizes }: { open: boolean; onClose: () => void; sizes: string[] }) {
  const t = useT();
  const apparel: Record<string, [string, string]> = { XS: ['86–91', '71–76'], S: ['91–97', '76–81'], M: ['97–102', '81–86'], L: ['102–109', '86–94'], XL: ['109–117', '94–102'] };
  const numeric = sizes.every((s) => /^\d+$/.test(s));
  return (
    <Modal open={open} onClose={onClose} label={t('shop.sizeGuide')} className="max-w-lg p-6 sm:p-7">
      <h3 className="pr-12 text-2xl font-semibold tracking-tight">{t('shop.sizeGuide')}</h3>
      <p className="mt-1 text-[14px] text-stone">{t('shop.sizeGuideIntro')}</p>
      <table className="mt-6 w-full text-left text-[14px]">
        <thead className="text-stone">
          <tr className="border-b border-ink/10">
            <th className="py-2 font-medium">{t('size')}</th>
            <th className="py-2 font-medium">{numeric ? (Number(sizes[0]) > 36 ? t('shop.sizeGuide.eu') : t('shop.sizeGuide.waistIn')) : t('shop.sizeGuide.chest')}</th>
            <th className="py-2 font-medium">{numeric ? (Number(sizes[0]) > 36 ? t('shop.sizeGuide.footLength') : t('shop.sizeGuide.waistCm')) : t('shop.sizeGuide.waist')}</th>
          </tr>
        </thead>
        <tbody>
          {sizes.map((s) => (
            <tr key={s} className="border-b border-ink/5">
              <td className="py-2.5 font-medium">{sizeLabel(t, s)}</td>
              <td className="py-2.5">{numeric ? s : apparel[s]?.[0] ?? '—'}</td>
              <td className="py-2.5">{numeric ? (Number(s) > 36 ? `${(Number(s) * 0.667 - 1.5).toFixed(1)} cm` : `${Math.round(Number(s) * 2.54)}`) : apparel[s]?.[1] ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
