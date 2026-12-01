import type { ImageLoaderProps } from 'next/image';
import type { ProductImage } from './types';

/** Widths the API writes for every upload (see apps/api/src/lib/images.ts). */
const UPLOAD_WIDTHS = [320, 640, 960, 1600];
const UPLOAD = /^(\/api\/uploads\/[a-f0-9]+)\.webp$/;

/** next/image loader: serve the closest pre-generated size instead of running Next's optimizer. */
export function uploadLoader({ src, width }: ImageLoaderProps) {
  const m = UPLOAD.exec(src);
  if (!m) return src;
  const w = UPLOAD_WIDTHS.find((x) => x >= width) ?? UPLOAD_WIDTHS.at(-1)!;
  return `${m[1]}.w${w}.webp`;
}

/** A small fixed size of an upload, for plain <img> uses (fly-to-bag clone). */
export const uploadThumb = (src: string, width = 320) => uploadLoader({ src, width });

/** The photo for a colourway: one tagged with that colour, else an untagged one, else the first. Mirrors the API. */
export function pickImage(images: ProductImage[] | undefined, color?: string | null): ProductImage | null {
  if (!images?.length) return null;
  return (color ? images.find((i) => i.color === color) : undefined) ?? images.find((i) => !i.color) ?? images[0] ?? null;
}

/** Every photo that belongs to a colourway (tagged with it, or untagged), main photo first. */
export function imagesForColor(images: ProductImage[] | undefined, color?: string | null) {
  if (!images?.length) return [];
  const own = images.filter((i) => !i.color || i.color === color);
  return own.length ? own : images;
}
