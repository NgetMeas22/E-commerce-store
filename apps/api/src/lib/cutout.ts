import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import sharp from 'sharp';
import type * as Ort from 'onnxruntime-node';
import { config } from '../config.js';
import { HttpError } from './http.js';
import { logger } from './logger.js';

/**
 * Background removal for product photos ("cut-outs"), so a shirt shot on a white sweep floats on the
 * storefront like the drawn product art does.
 *
 * A salient-object segmentation model (BiRefNet, MIT; IS-Net / U²-Net, Apache-2.0: the models rembg ships) runs locally
 * through onnxruntime: no API key, no per-photo cost, and the product's own pixels are never redrawn.
 */

type ModelName = typeof config.cutout.model;
/** Input size and normalisation per model (as rembg uses them), plus the published file size and MD5. */
const MODELS: Record<ModelName, { file: string; size: number; mean: [number, number, number]; std: [number, number, number]; bytes: number; md5: string; sigmoid?: boolean }> = {
  'birefnet-lite': { file: 'BiRefNet-general-bb_swin_v1_tiny-epoch_232', size: 1024, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], bytes: 224_005_088, md5: '4fab47adc4ff364be1713e97b7e66334', sigmoid: true },
  'isnet-general-use': { file: 'isnet-general-use', size: 1024, mean: [0.485, 0.456, 0.406], std: [1, 1, 1], bytes: 178_648_008, md5: 'fc16ebd8b0c10d971d3513d564d01e29' },
  u2netp: { file: 'u2netp', size: 320, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], bytes: 4_574_861, md5: '8e83ca70e441ab06c318d82300c84806' },
};

async function md5Of(file: string) {
  const hash = createHash('md5');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}
const modelUrl = (m: ModelName) => `https://github.com/danielgatis/rembg/releases/download/v0.0.0/${MODELS[m].file}.onnx`;
export const modelPath = (m: ModelName = config.cutout.model) => path.join(config.cutout.dir, `${m}.onnx`);

/** Returns a soft mask (0-255, one byte per pixel) for an RGB image of the given size. `strong`: use the strongest model. */
export type Segmenter = (rgb: Buffer, width: number, height: number, opts?: { strong?: boolean }) => Promise<Uint8Array>;

let testSegmenter: Segmenter | null = null;
/** Tests swap in a fake segmenter so they never download or load the model. */
export const setSegmenterForTests = (s: Segmenter | null) => {
  testSegmenter = s;
};

/* ---------- Model files ---------- */
// Slow or flaky connections are normal here, so downloads resume where they stopped (HTTP Range), retry,
// give up on a stalled connection after 30 s, and only one process downloads a model at a time (lock file).

/** The small model is fetched first so background removal works within seconds; the preferred one follows. */
const FALLBACK: ModelName = 'u2netp';
const STALL_MS = 30_000;
const downloads = new Map<ModelName, Promise<string>>();

async function hasModel(m: ModelName) {
  const s = await stat(modelPath(m)).catch(() => null);
  return !!s && s.size === MODELS[m].bytes;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Take the download lock; a lock nobody has touched for a minute belongs to a process that died. */
async function acquireLock(lock: string) {
  for (;;) {
    try {
      return await open(lock, 'wx');
    } catch {
      const s = await stat(lock).catch(() => null);
      if (s && Date.now() - s.mtimeMs > 60_000) await rm(lock, { force: true });
      else await sleep(2000);
    }
  }
}

async function downloadModel(m: ModelName) {
  const file = modelPath(m);
  const part = `${file}.part`;
  const lock = `${file}.lock`;
  const total = MODELS[m].bytes;
  await mkdir(config.cutout.dir, { recursive: true });
  const handle = await acquireLock(lock);
  try {
    if (await hasModel(m)) return file; // another process finished it while we waited
    let lastLog = 0;
    for (let attempt = 1; attempt <= 30; attempt++) {
      let have = (await stat(part).catch(() => null))?.size ?? 0;
      if (have > total) {
        await rm(part, { force: true });
        have = 0;
      }
      if (have === total) break;
      if (attempt === 1) logger.info({ model: m, mb: Math.round(total / 1e6), resumeFromMb: Math.round(have / 1e6) }, 'Downloading background-removal model (one time)');
      const ctrl = new AbortController();
      let stall = setTimeout(() => ctrl.abort(), STALL_MS);
      try {
        const res = await fetch(modelUrl(m), { headers: have ? { Range: `bytes=${have}-` } : {}, signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        // The server ignored the range: start the file again.
        const append = have > 0 && res.status === 206;
        const out = createWriteStream(part, { flags: append ? 'a' : 'w' });
        let got = append ? have : 0;
        const body = Readable.fromWeb(res.body as unknown as WebReadableStream).on('data', (chunk: Buffer) => {
          clearTimeout(stall);
          stall = setTimeout(() => ctrl.abort(), STALL_MS);
          got += chunk.length;
          if (Date.now() - lastLog > 15_000) {
            lastLog = Date.now();
            logger.info({ model: m, percent: Math.round((got / total) * 100) }, 'Downloading background-removal model');
            void utimes(lock, new Date(), new Date()).catch(() => undefined); // keep the lock fresh
          }
        });
        await pipeline(body, out);
      } catch (e) {
        logger.warn({ model: m, attempt, err: (e as Error).message }, 'Model download interrupted, resuming');
        await sleep(Math.min(15_000, 1000 * attempt));
      } finally {
        clearTimeout(stall);
      }
    }
    const size = (await stat(part).catch(() => null))?.size ?? 0;
    if (size !== total) throw new Error(`Model download incomplete (${size} of ${total} bytes)`);
    // A resumed download must still be byte-for-byte the published file.
    if ((await md5Of(part)) !== MODELS[m].md5) {
      await rm(part, { force: true });
      throw new Error('Model download was corrupted; it will start again');
    }
    await rename(part, file);
    logger.info({ model: m }, 'Background-removal model ready');
    return file;
  } finally {
    await handle.close();
    await rm(lock, { force: true });
  }
}

/** Download a model once (shared by concurrent callers in this process); resolves to its path. */
export function ensureModel(m: ModelName = config.cutout.model): Promise<string> {
  let p = downloads.get(m);
  if (!p) {
    p = (async () => ((await hasModel(m)) ? modelPath(m) : downloadModel(m)))().catch((e) => {
      downloads.delete(m);
      throw e;
    });
    downloads.set(m, p);
  }
  return p;
}

/** The best model on disk right now: the preferred one, else the next best that's already downloaded. */
async function modelInUse(): Promise<ModelName | null> {
  for (const m of [config.cutout.model, 'isnet-general-use', FALLBACK] as ModelName[]) if (await hasModel(m)) return m;
  return null;
}

export const cutoutAvailable = () => Boolean(testSegmenter) || config.cutout.enabled;
export async function cutoutStatus() {
  if (testSegmenter) return { ready: true, model: 'test' };
  if (!config.cutout.enabled) return { ready: false, model: null };
  const m = await modelInUse();
  return { ready: !!m, model: m, upgrading: m !== config.cutout.model, strong: await hasModel(STRONG) };
}

/* ---------- Inference ---------- */

const sessions = new Map<ModelName, Promise<{ ort: typeof Ort; session: Ort.InferenceSession }>>();
/** One inference at a time: the model needs a lot of memory per run. */
let queue: Promise<unknown> = Promise.resolve();

function loadSession(m: ModelName) {
  let s = sessions.get(m);
  if (!s) {
    s = (async () => {
      const file = await ensureModel(m);
      const ort = await import('onnxruntime-node');
      const session = await ort.InferenceSession.create(file, { graphOptimizationLevel: 'all' });
      logger.info({ model: m }, 'Background-removal model loaded');
      return { ort, session };
    })().catch((e) => {
      sessions.delete(m);
      throw e;
    });
    sessions.set(m, s);
  }
  return s;
}

/** The model a redo uses: BiRefNet, strongest on busy patterns, once it's on disk. */
const STRONG: ModelName = 'birefnet-lite';

const onnxSegmenter: Segmenter = async (rgb, width, height, opts) => {
  // Use the preferred model once it's on disk; until then the small one (fetched in seconds) does the job.
  // A redo asks for the strongest model, if it has been downloaded (otherwise it starts fetching it).
  let m = (await modelInUse()) ?? (await ensureModel(FALLBACK), FALLBACK);
  if (opts?.strong) {
    if (await hasModel(STRONG)) m = STRONG;
    else void ensureModel(STRONG).catch(() => undefined);
  }
  if (m !== config.cutout.model && m !== STRONG) void ensureModel(config.cutout.model).catch(() => undefined);
  const { ort, session: s } = await loadSession(m);
  const spec = MODELS[m];
  const S = spec.size;
  const { data } = await sharp(rgb, { raw: { width, height, channels: 3 } }).resize(S, S, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  let max = 1;
  for (let i = 0; i < data.length; i++) if (data[i]! > max) max = data[i]!;
  const plane = S * S;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) input[c * plane + i] = (data[i * 3 + c]! / max - spec.mean[c]!) / spec.std[c]!;
  }
  const out = await s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, S, S]) });
  const pred = out[s.outputNames[0]!]!.data as Float32Array;
  // BiRefNet outputs logits; the others already output 0..1-ish maps.
  if (spec.sigmoid) for (let i = 0; i < plane; i++) pred[i] = 1 / (1 + Math.exp(-pred[i]!));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < plane; i++) {
    lo = Math.min(lo, pred[i]!);
    hi = Math.max(hi, pred[i]!);
  }
  const small = Buffer.alloc(plane);
  const range = hi - lo || 1;
  for (let i = 0; i < plane; i++) small[i] = Math.round(((pred[i]! - lo) / range) * 255);
  const { data: mask } = await sharp(small, { raw: { width: S, height: S, channels: 1 } })
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return mask;
};

/* ---------- Cut-out ---------- */

const MAX_EDGE = 2000;
/** Levels applied after the edge is feathered: LO pulls the edge in a touch, HI keeps the inside solid. */
const LO = 70;
const HI = 235;
/** Specks smaller than this share of the main product are dropped. */
const SPECK_RATIO = 0.02;
/** Enclosed see-through areas smaller than this share of the product are filled (labels, buttons); bigger ones stay (bag handles). */
const HOLE_RATIO = 0.015;

const PRODUCT = 1;
const FILLED = 2;
const SPECK = 3;

/**
 * Tidy a binary product mask. Returns a code per pixel (background, product, filled hole, removed speck),
 * or null when there's no product at all. Flood fills use an explicit stack (photos are up to 4 MP).
 */
export function cleanMask(mask: Uint8Array, w: number, h: number): Uint8Array | null {
  const n = w * h;
  const out = new Uint8Array(n);
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const neighbours = (p: number, visit: (q: number) => void) => {
    const x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < n - w) visit(p + w);
  };

  // Connected pieces of product; keep the big ones.
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || label[i]! >= 0) continue;
    const id = sizes.length;
    let sp = 0;
    let size = 0;
    stack[sp++] = i;
    label[i] = id;
    while (sp) {
      const p = stack[--sp]!;
      size++;
      neighbours(p, (q) => {
        if (mask[q] && label[q]! < 0) {
          label[q] = id;
          stack[sp++] = q;
        }
      });
    }
    sizes.push(size);
  }
  if (!sizes.length) return null;
  const biggest = Math.max(...sizes);
  let area = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    out[i] = sizes[label[i]!]! >= biggest * SPECK_RATIO ? PRODUCT : SPECK;
    if (out[i] === PRODUCT) area++;
  }

  // Background is whatever non-product area connects to the photo's border; the rest are holes.
  const reached = new Uint8Array(n);
  let sp = 0;
  const seed = (i: number) => {
    if (out[i] !== PRODUCT && !reached[i]) {
      reached[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed(n - w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (sp) {
    const p = stack[--sp]!;
    neighbours(p, (q) => {
      if (out[q] !== PRODUCT && !reached[q]) {
        reached[q] = 1;
        stack[sp++] = q;
      }
    });
  }
  const pixels: number[] = [];
  for (let i = 0; i < n; i++) {
    if (out[i] === PRODUCT || reached[i]) continue;
    pixels.length = 0;
    sp = 0;
    stack[sp++] = i;
    reached[i] = 1;
    while (sp) {
      const p = stack[--sp]!;
      pixels.push(p);
      neighbours(p, (q) => {
        if (out[q] !== PRODUCT && !reached[q]) {
          reached[q] = 1;
          stack[sp++] = q;
        }
      });
    }
    if (pixels.length < area * HOLE_RATIO) for (const p of pixels) out[p] = FILLED;
  }
  return out;
}

/**
 * Remove the background from a photo. Returns a PNG with transparency, cropped to the product with even padding.
 * Throws 422 when no product stands out from the background.
 */
export async function removeBackground(input: Buffer, opts: { strong?: boolean } = {}): Promise<Buffer> {
  const { data: rgb, info } = await sharp(input, { failOn: 'error' })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const segment = testSegmenter ?? onnxSegmenter;
  const run = queue.then(() => segment(rgb, w, h, opts));
  queue = run.catch(() => undefined);
  const n = w * h;
  // 0. Plain backdrop? Then whatever the backdrop colour can't reach from the border is product, which repairs
  //    patches the model tears out of busy patterns (plaid, checks, stripes). Busy backgrounds keep the model's mask.
  const raw = withBackdrop(await run, rgb, w, h);
  // 1. Clean the mask before it becomes alpha: drop stray specks, fill small enclosed holes
  //    (a white neck label or a button the model mistook for background), keep real openings like bag handles.
  const solidMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) solidMask[i] = raw[i]! >= 128 ? 1 : 0;
  const cleaned = cleanMask(solidMask, w, h);
  if (!cleaned) throw new HttpError(422, 'Couldn’t find the product in this photo. Try a photo with a plainer background.', 'CUTOUT_EMPTY');
  const soft = Buffer.alloc(n);
  for (let i = 0; i < n; i++) soft[i] = cleaned[i] === FILLED ? 255 : cleaned[i] === SPECK ? 0 : raw[i]!;

  // 2. Soften the edge by about a pixel and pull it in slightly: the model's edge is nearly binary, so edge
  //    pixels would otherwise keep a rim of the backdrop (a white outline on dark pages).
  // (sharp returns 3 channels after a blur unless told to stay greyscale.)
  const { data: feathered } = await sharp(soft, { raw: { width: w, height: h, channels: 1 } }).blur(0.9).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  const alpha = new Uint8Array(n);
  let solid = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, Math.min(1, (feathered[i]! - LO) / (HI - LO)));
    alpha[i] = Math.round(a * 255);
    if (alpha[i]! > 128) solid++;
  }
  if (solid < n * 0.01) throw new HttpError(422, 'Couldn’t find the product in this photo. Try a photo with a plainer background.', 'CUTOUT_EMPTY');

  // Backdrop colour, from border pixels the mask calls background.
  let br = 0, bg = 0, bb = 0, bn = 0;
  const sample = (x: number, y: number) => {
    const i = y * w + x;
    if (alpha[i]! > 25) return;
    br += rgb[i * 3]!;
    bg += rgb[i * 3 + 1]!;
    bb += rgb[i * 3 + 2]!;
    bn++;
  };
  for (let x = 0; x < w; x += 2) {
    sample(x, 0);
    sample(x, h - 1);
  }
  for (let y = 0; y < h; y += 2) {
    sample(0, y);
    sample(w - 1, y);
  }
  const back = bn ? [br / bn, bg / bn, bb / bn] : null;

  // Compose RGBA. Edge pixels are a blend of product and backdrop; un-mixing the backdrop removes the
  // pale halo that would otherwise show on dark pages (the Rack).
  const rgba = Buffer.alloc(n * 4);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let i = 0; i < n; i++) {
    const a = alpha[i]! / 255;
    for (let c = 0; c < 3; c++) {
      const v = rgb[i * 3 + c]!;
      rgba[i * 4 + c] = back && a > 0.04 && a < 0.97 ? Math.max(0, Math.min(255, Math.round((v - (1 - a) * back[c]!) / a))) : v;
    }
    rgba[i * 4 + 3] = alpha[i]!;
    if (alpha[i]! > 10) {
      const x = i % w;
      const y = (i - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // Crop to the product, then pad evenly so every cut-out sits the same way in a card.
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const pad = Math.round(Math.max(bw, bh) * 0.04);
  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: minX, top: minY, width: bw, height: bh })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 6 })
    .toBuffer();
}

/**
 * Split a finished cut-out into its separate, meaningful subjects. This is deliberately done after
 * segmentation: the model decides what is product; connected-component analysis then separates a shirt,
 * trousers and shoes in a single flat-lay without inventing pixels or sending the photo to a third party.
 */
export async function splitCutoutItems(input: Buffer): Promise<Buffer[]> {
  const { data, info } = await sharp(input, { failOn: 'error' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const n = w * h;
  const labels = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const parts: { pixels: number[]; minX: number; minY: number; maxX: number; maxY: number }[] = [];
  for (let start = 0; start < n; start++) {
    if (labels[start] >= 0 || data[start * 4 + 3]! < 96) continue;
    const pixels: number[] = [];
    let sp = 0;
    stack[sp++] = start;
    labels[start] = parts.length;
    let minX = w, minY = h, maxX = 0, maxY = 0;
    while (sp) {
      const p = stack[--sp]!;
      pixels.push(p);
      const x = p % w, y = (p - x) / w;
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && labels[q] < 0 && data[q * 4 + 3]! >= 96) { labels[q] = parts.length; stack[sp++] = q; }
      }
    }
    parts.push({ pixels, minX, minY, maxX, maxY });
  }
  const largest = Math.max(0, ...parts.map((p) => p.pixels.length));
  // Ignore dust and tiny disconnected parts, but retain a shoe alongside larger garments.
  const meaningful = parts.filter((p) => p.pixels.length >= Math.max(100, largest * 0.008));
  if (meaningful.length < 2) return [input];
  return Promise.all(meaningful.slice(0, 8).map(async (part) => {
    const bw = part.maxX - part.minX + 1, bh = part.maxY - part.minY + 1;
    const pad = Math.max(2, Math.round(Math.max(bw, bh) * 0.04));
    return sharp(input, { failOn: 'error' })
      .extract({ left: part.minX, top: part.minY, width: bw, height: bh })
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 6 })
      .toBuffer();
  }));
}

/* ---------- Plain-backdrop check ---------- */

/** sRGB → linear, as a lookup table (photos are up to 4 MP). */
const LINEAR = Float32Array.from({ length: 256 }, (_, c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

function toLab(rgb: Buffer, n: number) {
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  for (let i = 0; i < n; i++) {
    const r = LINEAR[rgb[i * 3]!]!;
    const g = LINEAR[rgb[i * 3 + 1]!]!;
    const b = LINEAR[rgb[i * 3 + 2]!]!;
    const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
    const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
    const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    L[i] = 116 * y - 16;
    A[i] = 500 * (x - y);
    B[i] = 200 * (y - z);
  }
  return { L, A, B };
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

/**
 * Backdrop pixels reachable from the photo's border, when the backdrop is plain (a studio sweep, a wall,
 * paper). The flood moves through pixels close to the backdrop colour and in small steps, so it stops at the
 * product's edge; soft shadows (the backdrop, only darker, and not product to the model) count as backdrop.
 * Returns null for busy backgrounds (a flat-lay with props), where only the model can tell.
 */
export function backdropMask(rgb: Buffer, w: number, h: number, model: Uint8Array): Uint8Array | null {
  const n = w * h;
  const { L, A, B } = toLab(rgb, n);
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.01));
  const border: number[] = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (x < ring || y < ring || x >= w - ring || y >= h - ring) border.push(y * w + x);
  const bl = median(border.map((i) => L[i]!));
  const ba = median(border.map((i) => A[i]!));
  const bb = median(border.map((i) => B[i]!));
  const dE = (i: number) => Math.hypot(L[i]! - bl, A[i]! - ba, B[i]! - bb);
  if (border.filter((i) => dE(i) < 12).length / border.length < 0.8) return null;

  const isBackdrop = (i: number) => {
    if (dE(i) < 14) return true;
    // A shadow: the backdrop's own hue, darker, and the model doesn't see product there.
    return model[i]! < 30 && L[i]! < bl && Math.hypot(A[i]! - ba, B[i]! - bb) < 9;
  };
  const step = (p: number, q: number) => model[q]! < 30 || Math.hypot(L[q]! - L[p]!, A[q]! - A[p]!, B[q]! - B[p]!) < 6;

  const out = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  for (const i of border) {
    if (!out[i] && isBackdrop(i)) {
      out[i] = 1;
      stack[sp++] = i;
    }
  }
  while (sp) {
    const p = stack[--sp]!;
    const x = p % w;
    const visit = (q: number) => {
      if (!out[q] && isBackdrop(q) && step(p, q)) {
        out[q] = 1;
        stack[sp++] = q;
      }
    };
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < n - w) visit(p + w);
  }
  return out;
}

/** Approximate distance (px) from every pixel to the nearest pixel the model calls product (two-pass chamfer). */
function distanceToModel(model: Uint8Array, w: number, h: number): Float32Array {
  const n = w * h;
  const d = new Float32Array(n);
  const FAR = 1e9;
  for (let i = 0; i < n; i++) d[i] = model[i]! >= 128 ? 0 : FAR;
  const D = 1.4142;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i]!;
      if (x > 0) v = Math.min(v, d[i - 1]! + 1);
      if (y > 0) {
        v = Math.min(v, d[i - w]! + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1]! + D);
        if (x < w - 1) v = Math.min(v, d[i - w + 1]! + D);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i]!;
      if (x < w - 1) v = Math.min(v, d[i + 1]! + 1);
      if (y < h - 1) {
        v = Math.min(v, d[i + w]! + 1);
        if (x < w - 1) v = Math.min(v, d[i + w + 1]! + D);
        if (x > 0) v = Math.min(v, d[i + w - 1]! + D);
      }
      d[i] = v;
    }
  }
  return d;
}

/**
 * Combine the model's mask with the backdrop flood: product is what the backdrop can't reach, plus anything the
 * model is sure of. A separate piece the model doesn't recognise as product (a logo badge or swatch inset in the
 * corner of the photo, a prop) is dropped; pieces attached to the product (torn-out patches of a plaid sleeve) stay.
 */
function withBackdrop(model: Uint8Array, rgb: Buffer, w: number, h: number): Uint8Array {
  const backdrop = backdropMask(rgb, w, h, model);
  if (!backdrop) return model;
  const n = w * h;
  const out = new Uint8Array(n);
  // Non-backdrop pixels count as product only near the model's own outline: that repairs patches torn out of a
  // plaid sleeve (inside the sleeve's outline) but not a badge or prop touching the product from outside it.
  const near = distanceToModel(model, w, h);
  const reach = Math.max(12, Math.max(w, h) * 0.03);
  // Regions the model rejected but the backdrop check calls product: a tear lies wholly within reach of the
  // model's outline, while a badge or prop that touches the product carries on beyond it, so it goes entirely.
  const doubt = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (!backdrop[i] && model[i]! < 128) doubt[i] = 1;
  const keepDoubt = new Uint8Array(n);
  {
    const seen = new Uint8Array(n);
    const stack = new Int32Array(n);
    const region: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!doubt[i] || seen[i]) continue;
      region.length = 0;
      let sp = 0;
      let inside = true;
      stack[sp++] = i;
      seen[i] = 1;
      while (sp) {
        const p = stack[--sp]!;
        region.push(p);
        if (near[p]! > reach) inside = false;
        const x = p % w;
        const visit = (q: number) => {
          if (doubt[q] && !seen[q]) {
            seen[q] = 1;
            stack[sp++] = q;
          }
        };
        if (x > 0) visit(p - 1);
        if (x < w - 1) visit(p + 1);
        if (p >= w) visit(p - w);
        if (p < n - w) visit(p + w);
      }
      if (inside) for (const p of region) keepDoubt[p] = 1;
    }
  }
  // Very confident product survives even where its colour matches the backdrop (a white shirt on white).
  for (let i = 0; i < n; i++) out[i] = backdrop[i] ? (model[i]! >= 217 ? model[i]! : 0) : model[i]! >= 128 || keepDoubt[i] ? 255 : 0;

  // Keep a connected piece only if the model agrees with a fair share of it.
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const piece: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!out[i] || seen[i]) continue;
    piece.length = 0;
    let sp = 0;
    let agree = 0;
    stack[sp++] = i;
    seen[i] = 1;
    while (sp) {
      const p = stack[--sp]!;
      piece.push(p);
      if (model[p]! >= 128) agree++;
      const x = p % w;
      const visit = (q: number) => {
        if (out[q] && !seen[q]) {
          seen[q] = 1;
          stack[sp++] = q;
        }
      };
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (p >= w) visit(p - w);
      if (p < n - w) visit(p + w);
    }
    if (agree < piece.length * 0.3) for (const p of piece) out[p] = 0;
  }
  return out;
}

/** At startup: fetch the small model (seconds), then the preferred one in the background. */
export function prepareCutout() {
  if (!config.cutout.enabled || config.isTest) return;
  void (async () => {
    if (config.cutout.model !== FALLBACK) await ensureModel(FALLBACK).catch(() => undefined);
    await ensureModel(config.cutout.model);
    // The stronger model for "Redo" comes last (large, and only needed now and then).
    if (config.cutout.model !== STRONG) await ensureModel(STRONG);
  })().catch((e) => logger.warn({ err: (e as Error).message }, 'Background-removal model not downloaded yet; it will retry on first use'));
}
