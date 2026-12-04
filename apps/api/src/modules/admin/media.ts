import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { body, id, idParam } from '../../lib/validate.js';
import { badRequest, HttpError, notFound } from '../../lib/http.js';
import { processImage, readForAnalysis, storageNamesFor } from '../../lib/images.js';
import { nearestColorName } from '../../lib/colors.js';
import { storage } from '../../lib/storage.js';
import { requirePermission, userId } from '../../middleware/auth.js';
import { config } from '../../config.js';
import { aiAvailable, generateDraft, SIZE_SYSTEMS } from '../ai/draft.js';
import { lookNamesAvailable, suggestLookNames } from '../ai/look-name.js';
import { LOOK_SLOTS } from '../looks/routes.js';
import { cutoutAvailable, cutoutStatus, removeBackground, splitCutoutItems } from '../../lib/cutout.js';
import { catalogNamesForPrompt, findSimilarProducts, freeSlug, priceGuideFor, slugCandidates, storePalette, styleExamples } from './catalog-tools.js';
import { clip, shortDescription, shortDetails, snapColourName, stripLeadingColour } from '../ai/tidy.js';

export const mediaRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxFileBytes, files: config.uploads.maxFiles },
});

export function serializeAsset(a: { id: string; url: string; width: number; height: number; blurDataUrl: string; dominantHex: string; transparent: boolean; originalName: string | null; sourceId?: string | null }) {
  return {
    id: a.id,
    /** For a cut-out: the upload it was made from. */
    sourceId: a.sourceId ?? null,
    url: a.url,
    width: a.width,
    height: a.height,
    blurDataUrl: a.blurDataUrl,
    transparent: a.transparent,
    originalName: a.originalName,
    /** Colour guess from the pixels, used to pre-fill a swatch when AI is off. */
    suggestedColor: { name: nearestColorName(a.dominantHex), hex: a.dominantHex },
  };
}

/** Upload product photos (multipart field "files"). Each is decoded, stripped of metadata and stored as WebP sizes. */
// Mounted without a path inside the admin router, so each route states its own permission.
const canEditProducts = requirePermission('products:write');

mediaRouter.post('/uploads', canEditProducts, upload.array('files', config.uploads.maxFiles), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('Choose at least one image to upload');
  const assets = [];
  for (const f of files) {
    const img = await processImage(f.buffer);
    assets.push(
      await prisma.mediaAsset.create({
        data: { ...img, originalName: f.originalname.slice(0, 200), uploadedById: userId(req) },
      }),
    );
  }
  res.status(201).json({ assets: assets.map(serializeAsset) });
});

/**
 * Remove an upload that was never attached to a product (e.g. removed from the editor before saving).
 * Kept when a product uses it, or when it's the original of a cut-out a product uses (so the cut-out can be redone).
 */
mediaRouter.delete('/uploads/:id', canEditProducts, async (req, res) => {
  const asset = await prisma.mediaAsset.findUnique({
    where: { id: idParam(req.params.id) },
    include: { _count: { select: { images: true } }, cutouts: { select: { _count: { select: { images: true } } } } },
  });
  if (!asset) throw notFound('Upload');
  if (asset._count.images > 0 || asset.cutouts.some((c) => c._count.images > 0)) return res.json({ kept: true });
  await prisma.mediaAsset.delete({ where: { id: asset.id } });
  await storage.remove(storageNamesFor(asset.key));
  res.json({ deleted: true });
});

/* ---------- Background removal ---------- */

const cutoutLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.isTest ? 1000 : 200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many background removals this hour. Try again later.' } },
});

/**
 * Make a cut-out of an upload: a new transparent asset linked to its original, so the original stays available
 * ("Original") and the cut-out can be redone later with a better model. Posting a cut-out's id with
 * { redo: true } makes a fresh cut-out from its original; other transparent photos come back unchanged.
 */
mediaRouter.post('/uploads/:id/cutout', canEditProducts, cutoutLimiter, async (req, res) => {
  if (!cutoutAvailable()) throw new HttpError(503, 'Background removal is turned off (BG_REMOVAL=off in apps/api/.env).', 'CUTOUT_DISABLED');
  const { redo } = body(req, z.object({ redo: z.boolean().optional() }).default({}));
  const picked = await prisma.mediaAsset.findUnique({ where: { id: idParam(req.params.id) }, include: { source: true } });
  if (!picked) throw notFound('Upload');
  let source = picked;
  if (picked.transparent) {
    if (!redo) return res.json({ asset: serializeAsset(picked), sourceId: picked.sourceId, unchanged: true });
    if (!picked.source) throw new HttpError(409, 'This cut-out was made before originals were kept. Add the photo again to redo it.', 'NO_ORIGINAL');
    source = { ...picked.source, source: null };
  }

  let png: Buffer;
  try {
    // A redo gets a second opinion from the strongest model.
    png = await removeBackground(await storage.get(`${source.key}.webp`), { strong: !!redo });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    req.log.error({ err: e }, 'Background removal failed');
    throw new HttpError(503, 'Background removal isn’t ready yet (the model may still be downloading). Try again in a minute.', 'CUTOUT_UNAVAILABLE');
  }
  const img = await processImage(png);
  const name = source.originalName?.replace(/\.[a-z0-9]+$/i, '') ?? 'photo';
  const asset = await prisma.mediaAsset.create({ data: { ...img, originalName: `${name.replace(/-cutout$/, '')}-cutout.png`.slice(0, 200), uploadedById: userId(req), sourceId: source.id } });
  res.status(201).json({ asset: serializeAsset(asset), sourceId: source.id });
});

/** Turn one multi-product flat-lay into separate cut-outs, ready to be used as separate product photos. */
mediaRouter.post('/uploads/:id/split-items', canEditProducts, cutoutLimiter, async (req, res) => {
  if (!cutoutAvailable()) throw new HttpError(503, 'Background removal is turned off.', 'CUTOUT_DISABLED');
  const source = await prisma.mediaAsset.findUnique({ where: { id: idParam(req.params.id) } });
  if (!source) throw notFound('Upload');
  try {
    const cutout = source.transparent ? await storage.get(`${source.key}.webp`) : await removeBackground(await storage.get(`${source.key}.webp`));
    const items = await splitCutoutItems(cutout);
    if (items.length < 2) throw new HttpError(422, 'We found one item only. Try a photo where the products do not touch.', 'ITEMS_NOT_SEPARATE');
    const base = source.originalName?.replace(/\.[a-z0-9]+$/i, '') ?? 'photo';
    const assets = await Promise.all(items.map(async (item, index) => {
      const img = await processImage(item);
      return prisma.mediaAsset.create({ data: { ...img, originalName: `${base}-item-${index + 1}.png`.slice(0, 200), uploadedById: userId(req), sourceId: source.id } });
    }));
    res.status(201).json({ assets: assets.map(serializeAsset), sourceId: source.id });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    req.log.error({ err: e }, 'Splitting product items failed');
    throw new HttpError(503, 'Item detection is not ready yet. Try again in a minute.', 'CUTOUT_UNAVAILABLE');
  }
});

/* ---------- AI product drafts ---------- */

const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.isTest ? 1000 : 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many AI drafts this hour. Try again later.' } },
});

mediaRouter.get('/ai/status', canEditProducts, async (_req, res) => {
  res.json({
    enabled: aiAvailable(),
    provider: config.ai.provider,
    model: config.ai.model,
    /** Background removal: `ready` is false while the model is still downloading (first run only). */
    cutout: { enabled: cutoutAvailable(), ...(await cutoutStatus()) },
  });
});

const HEX = /^#?([0-9a-f]{6})$/i;

mediaRouter.post('/ai/product-draft', canEditProducts, aiLimiter, async (req, res) => {
  if (!aiAvailable()) {
    throw new HttpError(503, 'AI auto-fill is off. Add GEMINI_API_KEY (or ANTHROPIC_API_KEY) to apps/api/.env and restart the API.', 'AI_DISABLED');
  }
  const data = body(req, z.object({ assetIds: z.array(id).min(1, 'Upload at least one photo').max(4), hint: z.string().trim().max(300).optional() }));
  const assets = await prisma.mediaAsset.findMany({ where: { id: { in: data.assetIds } } });
  const ordered = data.assetIds.map((aid) => assets.find((a) => a.id === aid)).filter((a) => !!a);
  if (ordered.length !== data.assetIds.length) throw badRequest('One of the photos no longer exists. Upload it again.');
  const [categories, existingProducts, examples, palette] = await Promise.all([
    prisma.category.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, slug: true, name: true } }),
    catalogNamesForPrompt(),
    styleExamples(),
    storePalette(),
  ]);

  const raw = await generateDraft({
    images: await Promise.all(ordered.map(async (a) => ({ data: await readForAnalysis(a.key), mediaType: 'image/webp' as const }))),
    categories,
    hint: data.hint,
    existingProducts,
    examples,
    palette,
  });

  // Normalise: valid hexes, the store's spelling of known colours, unique names, image tags that point at a known colour.
  const colors: { name: string; hex: string }[] = [];
  const finalName = new Map<string, string>();
  for (const c of raw.colors.slice(0, 8)) {
    const name = snapColourName(c.name.slice(0, 40), palette) || nearestColorName(ordered[0]!.dominantHex);
    const m = HEX.exec(c.hex.trim());
    const hex = m ? `#${m[1]!.toUpperCase()}` : ordered[0]!.dominantHex;
    finalName.set(c.name.trim().toLowerCase(), name);
    if (!colors.some((x) => x.name.toLowerCase() === name.toLowerCase())) colors.push({ name, hex });
  }
  if (!colors.length) colors.push({ name: nearestColorName(ordered[0]!.dominantHex), hex: ordered[0]!.dominantHex });
  const colorNamed = (n: string) => {
    const mapped = finalName.get(n.trim().toLowerCase()) ?? n.trim();
    return colors.find((c) => c.name.toLowerCase() === mapped.toLowerCase())?.name ?? null;
  };

  // Short, scannable text whatever the model returned.
  const name = clip(stripLeadingColour(raw.name, [...colors.map((c) => c.name), ...raw.colors.map((c) => c.name)]), 60) || 'New product';
  const categoryId = categories.find((c) => c.slug === raw.categorySlug)?.id ?? categories[0]?.id ?? null;
  // A slug no product uses yet (so "Create product" can't collide), plus look-alikes and the category's price range.
  const [slug, similar, priceGuide] = await Promise.all([
    freeSlug(slugCandidates(name, colors[0]?.name)),
    findSimilarProducts({ name, categoryId, colors }),
    priceGuideFor(categoryId),
  ]);

  res.json({
    draft: {
      name,
      slug,
      description: shortDescription(raw.description),
      categoryId,
      art: raw.art,
      material: clip(raw.material, 40),
      details: shortDetails(raw.details),
      colors,
      sizes: [...SIZE_SYSTEMS[raw.sizeSystem]],
      /** Where it goes on the outfit figure, for the outfit builder. */
      slot: raw.slot,
      images: ordered.map((a, i) => {
        const tag = raw.images.find((x) => x.index === i);
        return { assetId: a.id, color: tag ? colorNamed(tag.color) : null, alt: tag ? clip(tag.alt, 120) || null : null };
      }),
      notes: clip(raw.notes, 200),
      /** Existing products that look like this one (same category first). */
      similar: similar.map(({ score: _score, ...s }) => s),
      /** Price range of similar items in the store. A guide only: the owner always sets the price. */
      priceGuide,
    },
  });
});

/* ---------- AI outfit names ---------- */

/** Three name ideas (with a one-line mood each) for an outfit, from its pieces. The owner picks one or types their own. */
mediaRouter.post('/ai/look-name', canEditProducts, aiLimiter, async (req, res) => {
  if (!lookNamesAvailable()) {
    throw new HttpError(503, 'AI suggestions are off. Add GEMINI_API_KEY (or ANTHROPIC_API_KEY) to apps/api/.env and restart the API.', 'AI_DISABLED');
  }
  const data = body(
    req,
    z.object({
      pieces: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(80),
            color: z.string().trim().max(40).default(''),
            slot: z.enum(LOOK_SLOTS),
            category: z.string().trim().max(60).optional(),
          }),
        )
        .min(1, 'Add a piece first')
        .max(LOOK_SLOTS.length),
      language: z.enum(['en', 'km']).default('en'),
      current: z.string().trim().max(80).optional(),
      /** The outfit being edited: its own name doesn't count as taken. */
      lookId: id.optional(),
    }),
  );
  const others = await prisma.look.findMany({ where: data.lookId ? { id: { not: data.lookId } } : {}, select: { name: true }, take: 200 });
  // The owner's saved outfits teach the AI the shop's voice (their edits to past ideas count too).
  const saved = await prisma.look.findMany({ where: { mood: { not: '' } }, orderBy: { updatedAt: 'desc' }, take: 6, select: { name: true, mood: true, items: { select: { product: { select: { name: true } } }, take: 6 } } });
  const examples = saved.map((l) => ({ name: l.name, mood: l.mood, pieces: l.items.map((i) => i.product.name) }));
  const suggestions = await suggestLookNames({ pieces: data.pieces, language: data.language, current: data.current || undefined, taken: others.map((l) => l.name), examples });
  if (!suggestions.length) throw new HttpError(502, 'The AI had no new ideas this time. Try again.', 'AI_FAILED');
  res.json({ suggestions });
});
