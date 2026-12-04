'use client';

import Image from 'next/image';
import type { ProductImage } from '@/lib/types';
import { pickImage, uploadLoader } from '@/lib/media';
import { cn } from '@/lib/utils';
import { ProductArt } from './ProductArt';
import { useT } from '@/components/providers/LocaleProvider';

type MediaProduct = { name: string; art: string; images?: ProductImage[] };

/**
 * A product's real photo for the chosen colour, or its SVG art when it has no photos.
 * Fills its (positioned, sized) parent. `fit="cover"` crops photos to the box; "contain" floats them.
 */
export function ProductMedia({
  product,
  color,
  hex,
  image,
  fit = 'cover',
  sizes,
  priority,
  shadow,
  title,
  className,
}: {
  product: MediaProduct;
  /** Colourway name, used to pick a colour-tagged photo. */
  color?: string;
  /** Colour for the SVG fallback. */
  hex: string;
  /** Show this specific photo instead of picking one by colour. */
  image?: ProductImage | null;
  fit?: 'cover' | 'contain';
  sizes: string;
  priority?: boolean;
  shadow?: boolean;
  title?: string;
  className?: string;
}) {
  const t = useT();
  const photo = image === undefined ? pickImage(product.images, color) : image;
  const label = title ?? (color ? t('shop.nameInColor', { name: product.name, color }) : product.name);
  if (!photo) return <ProductArt kind={product.art} color={hex} shadow={shadow} title={title} className={className} />;
  if (photo.transparent) {
    // Cut-out: floats like the drawn art, a little inset, with the same soft floor shadow.
    return (
      <span className={cn('relative block h-full w-full', className)}>
        {shadow !== false && (
          <span aria-hidden className="pointer-events-none absolute inset-x-[20%] bottom-[1%] h-[4%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(40,32,22,.2),rgba(40,32,22,0))]" />
        )}
        <span className="absolute inset-x-[4%] bottom-[5%] top-[2%] block">
          <Image
            src={photo.url}
            alt={photo.alt ?? label}
            fill
            sizes={sizes}
            loader={uploadLoader}
            preload={priority}
            placeholder={photo.blurDataUrl ? 'blur' : 'empty'}
            blurDataURL={photo.blurDataUrl ?? undefined}
            className="object-contain drop-shadow-[0_14px_14px_rgba(40,30,20,.16)]"
            draggable={false}
          />
        </span>
      </span>
    );
  }
  return (
    <span className={cn('relative block h-full w-full', className)}>
      <Image
        src={photo.url}
        alt={photo.alt ?? label}
        fill
        sizes={sizes}
        loader={uploadLoader}
        preload={priority}
        placeholder={photo.blurDataUrl ? 'blur' : 'empty'}
        blurDataURL={photo.blurDataUrl ?? undefined}
        // Cut-outs are never cropped; everything else follows `fit`.
        className={fit === 'contain' || photo.transparent ? 'object-contain' : 'object-cover'}
        draggable={false}
      />
    </span>
  );
}

/**
 * Small square-ish thumbnail (bag lines, orders, admin tables). Photos fill edge to edge;
 * SVG art gets breathing room. Size it with `className` (e.g. "h-12 w-11").
 */
export function ProductThumb({
  src,
  art,
  hex,
  alt,
  sizes = '96px',
  className,
}: {
  /** A photo URL (or image) if the product has one. */
  src?: string | ProductImage | null;
  art: string;
  hex: string;
  alt: string;
  sizes?: string;
  className?: string;
}) {
  const photo = typeof src === 'string' ? { url: src, blurDataUrl: null } : src;
  const cut = !!src && typeof src === 'object' && src.transparent;
  return (
    <span className={cn('relative block shrink-0 overflow-hidden rounded-xl bg-paper-deep', (!photo || cut) && 'p-1', className)}>
      {photo ? (
        <Image
          src={photo.url}
          alt={alt}
          fill
          sizes={sizes}
          loader={uploadLoader}
          placeholder={photo.blurDataUrl ? 'blur' : 'empty'}
          blurDataURL={photo.blurDataUrl ?? undefined}
          className={cut ? 'object-contain p-1' : 'object-cover'}
        />
      ) : (
        <ProductArt kind={art} color={hex} shadow={false} />
      )}
    </span>
  );
}

/**
 * Decorative floating product (home editorial, category tiles) in an auto-height box:
 * framed photos become a rounded photo card, cut-outs and SVG art float as the item itself.
 */
export function FloatingProduct({ product, color, hex, sizes }: { product: MediaProduct; color?: string; hex: string; sizes: string }) {
  const photo = pickImage(product.images, color);
  if (!photo) return <ProductArt kind={product.art} color={hex} />;
  return (
    <span className={cn('relative block', photo.transparent ? 'aspect-[10/11]' : 'aspect-[4/5] overflow-hidden rounded-[22px] shadow-[0_24px_50px_-18px_rgba(40,30,20,.45)]')}>
      <ProductMedia product={product} image={photo} hex={hex} sizes={sizes} />
    </span>
  );
}

/** Whether this colourway shows a framed photo (vs. SVG art or a floating cut-out). */
export const hasFramedPhoto = (product: MediaProduct, color?: string) => {
  const photo = pickImage(product.images, color);
  return !!photo && !photo.transparent;
};
