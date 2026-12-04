'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Plus } from 'lucide-react';
import type { ProductListItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { imagesForColor, pickImage } from '@/lib/media';
import { useBag } from '@/components/providers/BagProvider';
import { Badge, Price, Rating } from '@/components/ui/Misc';
import { Swatches } from '@/components/ui/Selectors';
import { ProductMedia } from './ProductMedia';
import { WishlistButton } from './WishlistButton';
import { Tilt } from '@/components/ui/Tilt';
import { ColorChange } from '@/components/ui/ColorChange';
import { useT } from '@/components/providers/LocaleProvider';
import { sizeLabel } from '@/components/shop/labels';

/**
 * Grid card. One card per product with all colour swatches (hovering a swatch previews it),
 * a whole-card hit area, an "In bag" marker, and a quick-add tray with sizes.
 */
export function ProductCard({
  product,
  index = 0,
  priority,
  preferColors = [],
}: {
  product: ProductListItem;
  index?: number;
  priority?: boolean;
  /** Show the first of these colours if the product has it (e.g. active colour filter). */
  preferColors?: string[];
}) {
  const bag = useBag();
  const t = useT();
  const firstInStock =
    product.colors.find((c) => preferColors.includes(c.name) && c.inStock) ?? product.colors.find((c) => c.inStock) ?? product.colors[0];
  const [color, setColor] = useState(firstInStock?.name ?? '');
  // Cards stay mounted while filters change, so follow the colour filter when it changes ("Blue" → show the Navy one).
  const preferKey = preferColors.join('|');
  useEffect(() => {
    const hit = product.colors.find((c) => preferColors.includes(c.name) && c.inStock);
    if (hit) setColor(hit.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferKey, product.id]);
  const [hover, setHover] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const artRef = useRef<HTMLDivElement>(null);
  const hex = product.colors.find((c) => c.name === color)?.hex ?? '#ccc';
  const inBag = bag.hasProduct(product.id);
  const variantsForColor = product.variants.filter((v) => v.color === color);
  const oneSize = product.sizes.length === 1;
  const photo = pickImage(product.images, color);
  const framed = !!photo && !photo.transparent;
  const secondPhoto = framed ? imagesForColor(product.images, color).find((i) => i.id !== photo.id && !i.transparent) : undefined;
  const sizes = '(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 50vw';

  const addSize = async (size: string) => {
    const v = variantsForColor.find((x) => x.size === size);
    if (!v || v.stock < 1) return;
    const ok = await bag.add(v.id, 1, { from: artRef.current, art: product.art, color: hex, image: photo?.url, productName: product.name });
    if (ok) setTrayOpen(false);
  };

  return (
    <motion.article
      initial={priority ? false : { opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -8% 0px' }}
      transition={{ duration: 0.8, delay: (index % 4) * 0.07, ease: [0.16, 1, 0.3, 1] }}
      className="group relative"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        setTrayOpen(false);
      }}
    >
      <Tilt max={5} className="rounded-[var(--radius-card)]">
      {/* translateZ(0) + flat: the card is one plane inside the tilt, so its layers stack by z-index (the size tray stays on top
          of the picture and gets the clicks) instead of being depth-sorted with the picture's 3D colour turn. */}
      <div className="relative aspect-[4/5] overflow-hidden rounded-[var(--radius-card)] bg-paper-deep shadow-[0_0_0_rgba(0,0,0,0)] [transform-style:flat] [transform:translateZ(0)] transition-[background-color,box-shadow] duration-500 group-hover:bg-sand group-hover:shadow-[0_30px_50px_-28px_rgba(40,30,20,.45)]">
        {/* Whole-card link (synchronised hit area) */}
        <Link href={`/product/${product.slug}?color=${encodeURIComponent(color)}`} className="absolute inset-0 z-10" aria-label={`${product.name}, ${color}`} />

        {framed ? (
          // Real photo: edge to edge, a slow zoom on hover, and the next photo of this colour cross-fades in.
          <motion.div
            ref={artRef}
            className="pointer-events-none absolute inset-0"
            animate={{ scale: hover ? 1.045 : 1 }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          >
            <ColorChange value={color} hex={hex} ripple={false} className="h-full w-full">
              <ProductMedia product={product} color={color} hex={hex} image={photo} sizes={sizes} priority={priority} />
            </ColorChange>
            {secondPhoto && (
              <motion.span className="absolute inset-0" initial={false} animate={{ opacity: hover ? 1 : 0 }} transition={{ duration: 0.45 }}>
                <ProductMedia product={product} color={color} hex={hex} image={secondPhoto} sizes={sizes} />
              </motion.span>
            )}
          </motion.div>
        ) : (
          <motion.div
            ref={artRef}
            className="pointer-events-none absolute inset-[9%] origin-top"
            animate={hover ? { y: -10, rotate: [0, -1.6, 1.2, -0.6, 0], scale: 1.04 } : { y: 0, rotate: 0, scale: 1 }}
            transition={hover ? { duration: 1.1, ease: 'easeOut' } : { type: 'spring', stiffness: 200, damping: 20 }}
          >
            <ColorChange value={color} hex={hex} className="h-full w-full">
              <ProductMedia product={product} color={color} hex={hex} fit="contain" sizes={sizes} priority={priority} title={t('shop.nameInColor', { name: product.name, color })} />
            </ColorChange>
          </motion.div>
        )}

        <div className="pointer-events-none absolute left-3 right-14 top-3 z-20 flex flex-wrap gap-1.5">
          {!product.inStock && <Badge tone="dark">{t('soldOut')}</Badge>}
          {product.compareAtCents && product.inStock && <Badge tone="sale">{t('sale')}</Badge>}
          {product.isNew && <Badge>{t('new')}</Badge>}
          <AnimatePresence>
            {inBag && (
              <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>
                <Badge tone="sage">
                  <Check className="mr-1 h-3 w-3" /> {t('shop.inBag')}
                </Badge>
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <div className="absolute right-3 top-3 z-20">
          <WishlistButton product={product} />
        </div>

        {/* Quick add */}
        {product.inStock && (
          <>
            <button
              type="button"
              onClick={() => (oneSize ? addSize(product.sizes[0]!) : setTrayOpen((v) => !v))}
              className={cn(
                'absolute bottom-3 right-3 z-20 flex h-10 items-center gap-1.5 rounded-full bg-ink pl-3 pr-4 text-[13px] font-medium text-paper shadow-lg transition-all duration-300',
                'md:translate-y-2 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:opacity-100',
                trayOpen && '!opacity-0',
              )}
              aria-label={t(oneSize ? 'shop.addNamed' : 'shop.quickAddNamed', { name: product.name })}
            >
              <Plus className="h-4 w-4 shrink-0" /> <span className="whitespace-nowrap">{t(oneSize ? 'shop.add' : 'shop.quickAdd')}</span>
            </button>
            <AnimatePresence>
              {trayOpen && (
                <motion.div
                  className="glass absolute inset-x-3 bottom-3 z-30 rounded-2xl p-3"
                  initial={{ y: '110%', opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: '110%', opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                >
                  <p className="mb-2 text-[11px] font-medium text-ink/70">{t('shop.selectSizeFor', { color })}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {product.sizes.map((s) => {
                      const v = variantsForColor.find((x) => x.size === s);
                      const available = !!v && v.stock > 0;
                      return (
                        <button
                          key={s}
                          disabled={!available || bag.pending.has(v?.id ?? '')}
                          onClick={() => addSize(s)}
                          className={cn(
                            'h-8 min-w-9 rounded-full px-2.5 text-[12px] font-medium transition',
                            available ? 'bg-white text-ink hover:bg-ink hover:text-paper' : 'bg-white/40 text-stone/60 line-through',
                          )}
                        >
                          {sizeLabel(t, s)}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
      </Tilt>

      <div className="mt-3.5 flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-medium tracking-[-0.01em]">
            <Link href={`/product/${product.slug}`} className="hover:underline">
              {product.name}
            </Link>
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <Price cents={product.priceCents} compareAt={product.compareAtCents} className="text-[14px]" />
            <Rating value={product.rating} />
          </div>
        </div>
      </div>
      <div className="mt-2.5 px-1" onMouseLeave={() => setColor(color)}>
        <Swatches size="sm" colors={product.colors} value={color} onChange={setColor} layoutId={`card-sw-${product.id}`} />
      </div>
    </motion.article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div>
      <div className="skeleton aspect-[4/5] rounded-[var(--radius-card)]" />
      <div className="skeleton mt-3.5 h-4 w-2/3 rounded-full" />
      <div className="skeleton mt-2 h-4 w-1/3 rounded-full" />
    </div>
  );
}
