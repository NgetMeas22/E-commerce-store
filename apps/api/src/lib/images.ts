import crypto from 'node:crypto';
import sharp from 'sharp';
import { badRequest } from './http.js';
import { storage } from './storage.js';

/** Responsive widths written next to the full-size file. The web app's image loader picks from these. */
export const IMAGE_WIDTHS = [320, 640, 960, 1600] as const;
// Keep enough source detail for product zoom and for the segmentation pass.  The previous 2000px/84
// WebP conversion made small details (stitching, labels) noticeably soft after a cut-out was enlarged.
const MAX_EDGE = 2400;
const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'gif', 'heif', 'tiff']);

export type ProcessedImage = {
  key: string;
  url: string;
  mime: 'image/webp';
  bytes: number;
  width: number;
  height: number;
  blurDataUrl: string;
  dominantHex: string;
  transparent: boolean;
};

const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/**
 * Decode an upload (which also proves it is an image), auto-rotate from EXIF, strip all metadata (GPS etc.),
 * and write WebP versions at several widths plus a tiny blur placeholder.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const meta = await sharp(input, { failOn: 'error' })
    .metadata()
    .catch(() => {
      throw badRequest('That file is not an image we can read. Use JPG, PNG, WebP or AVIF.');
    });
  if (!meta.format || !ACCEPTED.has(meta.format)) throw badRequest('Use JPG, PNG, WebP or AVIF images.');

  const { data: full, info } = await sharp(input, { failOn: 'error' })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: false })
    .toBuffer({ resolveWithObject: true })
    .catch(() => {
      // e.g. iPhone HEIC photos: the header reads fine but the codec isn't available.
      throw badRequest('We could not decode that image. Export it as JPG or PNG and try again.');
    });

  const stats = await sharp(full).stats();
  const transparent = info.channels === 4 && !stats.isOpaque;
  const { r, g, b } = (await productColor(full, transparent)) ?? stats.dominant;
  const blur = await sharp(full).resize(16, 16, { fit: 'inside' }).webp({ quality: 40 }).toBuffer();

  const key = crypto.randomBytes(12).toString('hex');
  await storage.put(`${key}.webp`, full);
  await Promise.all(
    IMAGE_WIDTHS.map(async (w) => {
      const sized = w >= info.width ? full : await sharp(full).resize({ width: w, kernel: 'lanczos3' }).webp({ quality: 86, alphaQuality: 100, smartSubsample: false }).toBuffer();
      await storage.put(`${key}.w${w}.webp`, sized);
    }),
  );

  return {
    key,
    url: storage.publicUrl(`${key}.webp`),
    mime: 'image/webp',
    bytes: full.length,
    width: info.width,
    height: info.height,
    blurDataUrl: `data:image/webp;base64,${blur.toString('base64')}`,
    dominantHex: `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase(),
    transparent,
  };
}

/**
 * The product's own colour, ignoring the backdrop. Product photos are mostly background, so the plain
 * "dominant colour" is usually white. Cut-outs use their opaque pixels; other photos drop pixels close to
 * the border colour. The most common colour bucket among what's left wins (averaging would mix
 * a two-tone item into mud). Returns null when no clear subject stands out (e.g. a flat swatch photo).
 */
async function productColor(img: Buffer, transparent: boolean) {
  const { data, info } = await sharp(img).resize(64, 64, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const px = (i: number) => [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!] as const;

  let isSubject: (r: number, g: number, b: number, a: number) => boolean;
  if (transparent) {
    isSubject = (_r, _g, _b, a) => a >= 200;
  } else {
    let br = 0, bg = 0, bb = 0, n = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x > 1 && x < w - 2 && y > 1 && y < h - 2) continue;
        const [r, g, b] = px((y * w + x) * 4);
        br += r;
        bg += g;
        bb += b;
        n++;
      }
    }
    const [r0, g0, b0] = [br / n, bg / n, bb / n];
    isSubject = (r, g, b) => (r - r0) ** 2 + (g - g0) ** 2 + (b - b0) ** 2 > 48 ** 2;
  }

  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  let subject = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = px(i);
    if (!isSubject(r, g, b, a)) continue;
    subject++;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.n++;
    buckets.set(key, bucket);
  }
  if (subject < w * h * 0.04) return null;
  const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0]!;
  return { r: top.r / top.n, g: top.g / top.n, b: top.b / top.n };
}

export const storageNamesFor = (key: string) => [`${key}.webp`, ...IMAGE_WIDTHS.map((w) => `${key}.w${w}.webp`)];

/** A mid-size copy for sending to the AI model (keeps requests small and fast). */
export async function readForAnalysis(key: string) {
  return storage.get(`${key}.w960.webp`);
}
