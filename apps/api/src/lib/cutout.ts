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
 * A salient-object segmentation model (IS-Net / U²-Net, Apache-2.0, the models rembg ships) runs locally
 * through onnxruntime: no API key, no per-photo cost, and the product's own pixels are never redrawn.
 */

type ModelName = typeof config.cutout.model;
/** Input size and normalisation per model (as rembg uses them), plus the published file size and MD5. */
const MODELS: Record<ModelName, { size: number; mean: [number, number, number]; std: [number, number, number]; bytes: number; md5: string }> = {
  'isnet-general-use': { size: 1024, mean: [0.485, 0.456, 0.406], std: [1, 1, 1], bytes: 178_648_008, md5: 'fc16ebd8b0c10d971d3513d564d01e29' },
  u2netp: { size: 320, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], bytes: 4_574_861, md5: '8e83ca70e441ab06c318d82300c84806' },
};

async function md5Of(file: string) {
  const hash = createHash('md5');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}
const modelUrl = (m: ModelName) => `https://github.com/danielgatis/rembg/releases/download/v0.0.0/${m}.onnx`;
export const modelPath = (m: ModelName = config.cutout.model) => path.join(config.cutout.dir, `${m}.onnx`);

/** Returns a soft mask (0-255, one byte per pixel) for an RGB image of the given size. */
export type Segmenter = (rgb: Buffer, width: number, height: number) => Promise<Uint8Array>;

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

/** The best model on disk right now: the preferred one, else the small one. */
async function modelInUse(): Promise<ModelName | null> {
  if (await hasModel(config.cutout.model)) return config.cutout.model;
  if (await hasModel(FALLBACK)) return FALLBACK;
  return null;
}

export const cutoutAvailable = () => Boolean(testSegmenter) || config.cutout.enabled;
export async function cutoutStatus() {
  if (testSegmenter) return { ready: true, model: 'test' };
  if (!config.cutout.enabled) return { ready: false, model: null };
  const m = await modelInUse();
  return { ready: !!m, model: m, upgrading: m !== config.cutout.model };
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

const onnxSegmenter: Segmenter = async (rgb, width, height) => {
  // Use the preferred model once it's on disk; until then the small one (fetched in seconds) does the job.
  const m = (await modelInUse()) ?? (await ensureModel(FALLBACK), FALLBACK);
  if (m !== config.cutout.model) void ensureModel(config.cutout.model).catch(() => undefined);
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
/** Mask levels: below LO is background, above HI is solid product; in between stays soft (hair, fluff, edges). */
const LO = 18;
const HI = 228;

/**
 * Remove the background from a photo. Returns a PNG with transparency, cropped to the product with even padding.
 * Throws 422 when no product stands out from the background.
 */
export async function removeBackground(input: Buffer): Promise<Buffer> {
  const { data: rgb, info } = await sharp(input, { failOn: 'error' })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const segment = testSegmenter ?? onnxSegmenter;
  const run = queue.then(() => segment(rgb, w, h));
  queue = run.catch(() => undefined);
  const raw = await run;

  // Alpha from the mask, with soft edges kept.
  const n = w * h;
  const alpha = new Uint8Array(n);
  let solid = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, Math.min(1, (raw[i]! - LO) / (HI - LO)));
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

/** At startup: fetch the small model (seconds), then the preferred one in the background. */
export function prepareCutout() {
  if (!config.cutout.enabled || config.isTest) return;
  void (async () => {
    if (config.cutout.model !== FALLBACK) await ensureModel(FALLBACK).catch(() => undefined);
    await ensureModel(config.cutout.model);
  })().catch((e) => logger.warn({ err: (e as Error).message }, 'Background-removal model not downloaded yet; it will retry on first use'));
}
