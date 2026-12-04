import type { TranslationKey, Translate } from '@/lib/i18n';
import type { ApiLook, LookSlot, ProductListItem } from '@/lib/types';

/** Where a piece sits on the standing outfit. */
export type Slot = LookSlot;

type LookSpec = { name: TranslationKey; mood: TranslationKey; pieces: { slug: string; color: string; slot: Slot }[] };

/**
 * Curated outfits, styled head to toe from the catalogue. Pieces whose product or colour is gone
 * are skipped, and a look needs at least a top and one more piece to be shown.
 * (The same six are seeded as back-office outfits in apps/api/prisma/seed.ts.)
 */
const LOOKS: LookSpec[] = [
  {
    name: 'looks.curated.studioDay',
    mood: 'looks.curated.studioDayMood',
    pieces: [
      { slug: 'basic-t-shirt', color: 'White', slot: 'top' },
      { slug: 'straight-jean', color: 'Indigo', slot: 'bottom' },
      { slug: 'court-sneaker', color: 'White', slot: 'shoes' },
      { slug: 'canvas-tote', color: 'Natural', slot: 'carry' },
    ],
  },
  {
    name: 'looks.curated.galleryOpening',
    mood: 'looks.curated.galleryOpeningMood',
    pieces: [
      { slug: 'merino-crew', color: 'Camel', slot: 'top' },
      { slug: 'pleated-trouser', color: 'Black', slot: 'bottom' },
      { slug: 'chelsea-boot', color: 'Black', slot: 'shoes' },
    ],
  },
  {
    name: 'looks.curated.weekendMarket',
    mood: 'looks.curated.weekendMarketMood',
    pieces: [
      { slug: 'wool-cap', color: 'Sand', slot: 'head' },
      { slug: 'linen-shirt', color: 'Sky', slot: 'top' },
      { slug: 'linen-short', color: 'Sand', slot: 'bottom' },
      { slug: 'canvas-low', color: 'Ecru', slot: 'shoes' },
      { slug: 'crossbody-sling', color: 'Tan', slot: 'carry' },
    ],
  },
  {
    name: 'looks.curated.cityCommute',
    mood: 'looks.curated.cityCommuteMood',
    pieces: [
      { slug: 'trench-coat', color: 'Camel', slot: 'top' },
      { slug: 'straight-jean', color: 'Black', slot: 'bottom' },
      { slug: 'desert-boot', color: 'Brown', slot: 'shoes' },
      { slug: 'leather-tote', color: 'Black', slot: 'carry' },
    ],
  },
  {
    name: 'looks.curated.rainySeason',
    mood: 'looks.curated.rainySeasonMood',
    pieces: [
      { slug: 'ribbed-beanie', color: 'Charcoal', slot: 'head' },
      { slug: 'grey-hoodie', color: 'Heather Grey', slot: 'top' },
      { slug: 'relaxed-sweatpant', color: 'Black', slot: 'bottom' },
      { slug: 'trail-runner', color: 'Grey', slot: 'shoes' },
      { slug: 'daypack', color: 'Black', slot: 'carry' },
    ],
  },
  {
    name: 'looks.curated.lateDinner',
    mood: 'looks.curated.lateDinnerMood',
    pieces: [
      { slug: 'round-sunglasses', color: 'Tortoise', slot: 'eyes' },
      { slug: 'wool-overcoat', color: 'Charcoal', slot: 'top' },
      { slug: 'pleated-trouser', color: 'Stone', slot: 'bottom' },
      { slug: 'chelsea-boot', color: 'Tan', slot: 'shoes' },
    ],
  },
];

export type LookPiece = { slot: Slot; product: ProductListItem; color: string; hex: string };
export type Look = { id: string; name: string; mood: string; pieces: LookPiece[] };

/** Order pieces are listed in ("In this look") and numbered on the figure. */
export const SLOT_ORDER: Slot[] = ['top', 'outer', 'bottom', 'shoes', 'carry', 'head', 'eyes', 'neck', 'wrist', 'waist', 'socks'];

export const sortPieces = <T extends { slot: Slot }>(pieces: T[]) => [...pieces].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));

/** The styled colour, else the first in-stock colour, else the first colour. */
function colourFor(product: ProductListItem, wanted: string) {
  return product.colors.find((x) => x.name === wanted) ?? product.colors.find((x) => x.inStock) ?? product.colors[0];
}

export function resolveLooks(products: ProductListItem[], t: Translate): Look[] {
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const looks: Look[] = [];
  LOOKS.forEach((spec, i) => {
    const pieces: LookPiece[] = [];
    for (const s of spec.pieces) {
      const product = bySlug.get(s.slug);
      if (!product) continue;
      // Fall back to the first in-stock colour if the styled one is gone.
      const c = colourFor(product, s.color);
      if (c) pieces.push({ slot: s.slot, product, color: c.name, hex: c.hex });
    }
    if (pieces.some((p) => p.slot === 'top') && pieces.length >= 2) {
      looks.push({ id: `look-${i + 1}`, name: t(spec.name), mood: t(spec.mood), pieces: sortPieces(pieces) });
    }
  });
  return looks;
}

/** API pieces (slot, colour, product) as figure pieces, in list order; a colour that's gone falls back like the curated ones. */
export function piecesFrom(pieces: { slot: Slot; color: string; product: ProductListItem }[]): LookPiece[] {
  const out: LookPiece[] = [];
  for (const piece of pieces) {
    const c = colourFor(piece.product, piece.color);
    if (c) out.push({ slot: piece.slot, product: piece.product, color: c.name, hex: c.hex });
  }
  return sortPieces(out);
}

/** Outfits from the back office, in the same shape. */
export function fromApi(built: ApiLook[]): Look[] {
  return built.map((l) => ({ id: l.id, name: l.name, mood: l.mood, pieces: piecesFrom(l.pieces) })).filter((l) => l.pieces.length >= 2);
}

/* ------------------------------ Slots for the outfit builder ------------------------------ */

/** Where a garment goes on the figure, from its illustration kind (null: it has no place, e.g. a watch). */
export function slotForArt(art: string): Slot | null {
  if (['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie'].includes(art)) return 'top';
  if (['jacket', 'coat'].includes(art)) return 'outer';
  if (['trousers', 'jeans', 'shorts'].includes(art)) return 'bottom';
  if (['sneaker', 'runner', 'boot'].includes(art)) return 'shoes';
  if (['tote', 'backpack', 'crossbody'].includes(art)) return 'carry';
  if (['cap', 'beanie'].includes(art)) return 'head';
  if (art === 'sunglasses') return 'eyes';
  if (art === 'scarf') return 'neck';
  if (art === 'watch') return 'wrist';
  if (art === 'belt') return 'waist';
  if (art === 'socks') return 'socks';
  return null;
}

/** Where a garment goes, from its category when the illustration doesn't say (tops and outerwear → top…). */
export function slotForCategory(slug: string | null | undefined): Slot | null {
  if (slug === 'tops') return 'top';
  if (slug === 'outerwear') return 'outer';
  if (slug === 'bottoms') return 'bottom';
  if (slug === 'shoes') return 'shoes';
  if (slug === 'bags') return 'carry';
  if (slug === 'watches') return 'wrist';
  return null;
}

const APPAREL = ['XS', 'S', 'M', 'L', 'XL'];
const SHOES = ['39', '40', '41', '42', '43', '44', '45'];
const ONE = ['One Size'];

/** Sensible starting values for a new piece in each place, used until (or without) an AI draft. */
export const SLOT_DEFAULTS: Record<Slot, { art: string; category: string; sizes: string[] }> = {
  top: { art: 'tee', category: 'tops', sizes: APPAREL },
  bottom: { art: 'trousers', category: 'bottoms', sizes: ['S', 'M', 'L', 'XL'] },
  shoes: { art: 'sneaker', category: 'shoes', sizes: SHOES },
  carry: { art: 'tote', category: 'bags', sizes: ONE },
  head: { art: 'cap', category: 'accessories', sizes: ONE },
  eyes: { art: 'sunglasses', category: 'accessories', sizes: ONE },
  outer: { art: 'jacket', category: 'outerwear', sizes: APPAREL },
  neck: { art: 'scarf', category: 'accessories', sizes: ONE },
  wrist: { art: 'watch', category: 'watches', sizes: ONE },
  waist: { art: 'belt', category: 'accessories', sizes: ['S', 'M', 'L'] },
  socks: { art: 'socks', category: 'accessories', sizes: ONE },
};

/** Size chips offered for each kind of piece (the owner can add others). */
export const SIZE_CHOICES: Record<Slot, string[]> = {
  top: ['XXS', ...APPAREL, 'XXL'],
  bottom: ['XS', 'S', 'M', 'L', 'XL', '28', '30', '32', '34', '36'],
  shoes: ['36', '37', '38', ...SHOES, '46'],
  carry: ONE,
  head: [...ONE, 'S', 'M', 'L'],
  eyes: ONE,
  outer: ['XXS', ...APPAREL, 'XXL'],
  neck: ONE,
  wrist: [...ONE, 'S', 'M', 'L'],
  waist: [...ONE, 'S', 'M', 'L', 'XL', '30', '32', '34', '36'],
  socks: [...ONE, 'S', 'M', 'L', '35–38', '39–42', '43–46'],
};
