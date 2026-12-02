import { Prisma, prisma } from '../../lib/prisma.js';
import { HttpError } from '../../lib/http.js';
import { imageSelect, pickImage } from '../catalog/serialize.js';

/* ---------- Slugs and SKUs ---------- */

const SLUG_MAX = 100;

export const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');

/**
 * The first candidate slug no other product uses, else the first one with -2, -3… appended.
 * Archived products still own their slug, so they count as taken.
 */
export async function freeSlug(candidates: string[], excludeProductId?: string, db: Prisma.TransactionClient = prisma) {
  const bases = [...new Set(candidates.map(slugify).filter(Boolean))];
  if (!bases.length) bases.push('product');
  const rows = await db.product.findMany({
    where: { OR: bases.map((b) => ({ slug: { startsWith: b } })), ...(excludeProductId ? { id: { not: excludeProductId } } : {}) },
    select: { slug: true },
  });
  const taken = new Set(rows.map((r) => r.slug));
  for (const b of bases) if (!taken.has(b)) return b;
  const root = bases[0]!;
  for (let n = 2; ; n++) if (!taken.has(`${root}-${n}`)) return `${root}-${n}`;
}

/** Slug candidates for a new product: its name, then name + colour (unless the name already says the colour). */
export function slugCandidates(name: string, color?: string | null) {
  const out = [name];
  if (color && !name.toLowerCase().includes(color.toLowerCase())) out.push(`${name} ${color}`);
  return out;
}

/** 409 with a field error and a free slug to use instead, when another product already has this slug. */
export async function assertSlugFree(slug: string, excludeProductId?: string) {
  const clash = await prisma.product.findFirst({
    where: { slug, ...(excludeProductId ? { id: { not: excludeProductId } } : {}) },
    select: { id: true, name: true },
  });
  if (!clash) return;
  const suggestion = await freeSlug([slug], excludeProductId);
  throw new HttpError(409, `“${clash.name}” already uses this URL. Pick another one.`, 'SLUG_TAKEN', {
    fields: { slug: 'Another product already uses this URL' },
    suggestion,
    conflict: { id: clash.id, name: clash.name },
  });
}

const skuBase = (slug: string, color: string, size: string) =>
  `${slug}-${color}-${size}`.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 76);

/**
 * SKUs for new variants that are unique across the store. A renamed product keeps its old SKUs,
 * so a new product reusing that slug would otherwise collide; those get -2, -3… appended.
 */
export async function uniqueSkus(db: Prisma.TransactionClient, slug: string, variants: { color: string; size: string }[]) {
  const wanted = variants.map((v) => skuBase(slug, v.color, v.size));
  const existing = await db.productVariant.findMany({ where: { OR: [...new Set(wanted)].map((w) => ({ sku: { startsWith: w } })) }, select: { sku: true } });
  const taken = new Set(existing.map((e) => e.sku));
  return wanted.map((w) => {
    let sku = w;
    for (let n = 2; taken.has(sku); n++) sku = `${w}-${n}`;
    taken.add(sku);
    return sku;
  });
}

/* ---------- Similar products (duplicate detection) ---------- */

const STOP = new Set(['the', 'a', 'an', 'and', 'with', 'in', 'of', 'for', 'by', 'mens', 'womens', 'unisex']);
const COLOR_WORDS = new Set([
  'black', 'white', 'grey', 'gray', 'heather', 'charcoal', 'navy', 'blue', 'sky', 'cobalt', 'indigo', 'red', 'tomato', 'burgundy', 'pink',
  'green', 'olive', 'sage', 'forest', 'mint', 'yellow', 'butter', 'orange', 'brown', 'tan', 'camel', 'sand', 'stone', 'cream', 'ecru', 'oat',
  'beige', 'khaki', 'natural', 'gold', 'silver', 'slate',
]);

const tokens = (s: string, extraColors: string[] = []) => {
  const colorish = new Set([...COLOR_WORDS, ...extraColors.flatMap((c) => c.toLowerCase().split(/[^a-z0-9]+/))]);
  return new Set(
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/t-shirt/g, 'tshirt')
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1 && !STOP.has(t) && !colorish.has(t)),
  );
};

/** 0..1: how likely two product names describe the same product (colour words ignored). */
export function nameSimilarity(a: string, b: string, aColors: string[] = [], bColors: string[] = []) {
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (na && na === nb) return 1;
  const sa = slugify(a);
  const sb = slugify(b);
  if (sa && (sa === sb || sb.startsWith(`${sa}-`) || sa.startsWith(`${sb}-`))) return 0.9;
  const ta = tokens(a, aColors);
  const tb = tokens(b, bColors);
  if (!ta.size || !tb.size) return 0;
  const shared = [...ta].filter((t) => tb.has(t)).length;
  if (!shared) return 0;
  const union = new Set([...ta, ...tb]).size;
  // One shared generic word ("Jacket") isn't enough on its own unless it's the whole name on both sides.
  const jaccard = (shared / union) * (shared === 1 && union > 1 ? 0.8 : 1);
  // Every word of the shorter name appears in the longer one ("Oxford Shirt" vs "Slim Oxford Shirt").
  const contained = shared === Math.min(ta.size, tb.size) && Math.min(ta.size, tb.size) >= 2 ? 0.8 : 0;
  return Math.max(jaccard, contained);
}

/** Above half: "Oxford Shirt" ~ "Slim Oxford Shirt" (0.8), but not "Relaxed Linen Shirt" ~ "Relaxed Linen Short" (0.5). */
export const SIMILAR_THRESHOLD = 0.55;

export type SimilarProduct = {
  id: string;
  name: string;
  slug: string;
  art: string;
  active: boolean;
  category: { id: string; name: string };
  sameCategory: boolean;
  colors: { name: string; hex: string }[];
  /** Drafted colours this product doesn't have yet (case-insensitive). */
  newColors: { name: string; hex: string }[];
  sizes: string[];
  image: Prisma.ProductImageGetPayload<{ select: typeof imageSelect }> | null;
  score: number;
};

/** Up to `limit` existing products that look like the drafted one; same category first, then by score. */
export async function findSimilarProducts(
  draft: { name: string; categoryId: string | null; colors: { name: string; hex: string }[] },
  limit = 3,
): Promise<SimilarProduct[]> {
  const products = await prisma.product.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      art: true,
      active: true,
      category: { select: { id: true, name: true } },
      variants: { select: { color: true, colorHex: true, size: true } },
      images: { orderBy: { sortOrder: 'asc' }, select: imageSelect },
    },
    orderBy: { updatedAt: 'desc' },
    take: 5000,
  });
  const draftColors = draft.colors.map((c) => c.name);
  const scored: SimilarProduct[] = [];
  for (const p of products) {
    const colors = [...new Map(p.variants.map((v) => [v.color, { name: v.color, hex: v.colorHex }])).values()];
    const score = nameSimilarity(draft.name, p.name, draftColors, colors.map((c) => c.name));
    if (score < SIMILAR_THRESHOLD) continue;
    const have = new Set(colors.map((c) => c.name.toLowerCase()));
    scored.push({
      id: p.id,
      name: p.name,
      slug: p.slug,
      art: p.art,
      active: p.active,
      category: p.category,
      sameCategory: !!draft.categoryId && p.category.id === draft.categoryId,
      colors,
      newColors: draft.colors.filter((c) => !have.has(c.name.toLowerCase())),
      sizes: [...new Set(p.variants.map((v) => v.size))],
      image: pickImage(p.images, colors[0]?.name),
      score: Math.round(score * 100) / 100,
    });
  }
  return scored.sort((a, b) => Number(b.sameCategory) - Number(a.sameCategory) || b.score - a.score || Number(b.active) - Number(a.active)).slice(0, limit);
}

/** Existing product names for the AI prompt, grouped by category, capped so the prompt stays small. */
export async function catalogNamesForPrompt(max = 80) {
  const rows = await prisma.product.findMany({
    where: { active: true },
    select: { name: true, category: { select: { slug: true } } },
    orderBy: { updatedAt: 'desc' },
    take: max,
  });
  return rows.map((r) => ({ name: r.name, categorySlug: r.category.slug }));
}

/**
 * A few of the store's own saved listings, used as style examples for AI drafts. Recently saved products come
 * first, so the owner's edits to earlier drafts teach the next ones. One per category, short ones only.
 */
export async function styleExamples(max = 4) {
  const rows = await prisma.product.findMany({
    where: { active: true },
    select: { name: true, description: true, material: true, details: true, category: { select: { slug: true } } },
    orderBy: { updatedAt: 'desc' },
    take: 60,
  });
  const seen = new Set<string>();
  const picked: { name: string; categorySlug: string; description: string; material: string | null; details: string[] }[] = [];
  for (const r of rows) {
    if (seen.has(r.category.slug) || r.description.length > 200 || r.description.length < 20 || r.details.length < 2) continue;
    seen.add(r.category.slug);
    picked.push({ name: r.name, categorySlug: r.category.slug, description: r.description, material: r.material, details: r.details });
    if (picked.length >= max) break;
  }
  return picked;
}

/** Colour names the store already uses (most used first), so drafts reuse them. */
export async function storePalette(max = 48) {
  const rows = await prisma.productVariant.groupBy({
    by: ['color', 'colorHex'],
    where: { product: { active: true } },
    _count: { _all: true },
    orderBy: { _count: { color: 'desc' } },
    take: 400,
  });
  const byName = new Map<string, { name: string; hex: string }>();
  for (const r of rows) if (!byName.has(r.color.toLowerCase())) byName.set(r.color.toLowerCase(), { name: r.color, hex: r.colorHex });
  return [...byName.values()].slice(0, max);
}

/* ---------- Price guide ---------- */

export type PriceGuide = { categoryId: string; categoryName: string; minCents: number; maxCents: number; medianCents: number; count: number };

/** Price range of active products in a category, so the owner can price consistently. Never set automatically. */
export async function priceGuideFor(categoryId: string | null): Promise<PriceGuide | null> {
  if (!categoryId) return null;
  const [category, rows] = await Promise.all([
    prisma.category.findUnique({ where: { id: categoryId }, select: { name: true } }),
    prisma.product.findMany({ where: { categoryId, active: true }, select: { priceCents: true }, orderBy: { priceCents: 'asc' } }),
  ]);
  if (!category || !rows.length) return null;
  const prices = rows.map((r) => r.priceCents);
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid]! : Math.round((prices[mid - 1]! + prices[mid]!) / 2);
  return { categoryId, categoryName: category.name, minCents: prices[0]!, maxCents: prices.at(-1)!, medianCents: median, count: prices.length };
}
