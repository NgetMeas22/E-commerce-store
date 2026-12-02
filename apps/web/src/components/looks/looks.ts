import type { ProductListItem } from '@/lib/types';

/** Where a piece sits on the standing outfit. */
export type Slot = 'head' | 'eyes' | 'top' | 'bottom' | 'shoes' | 'carry';

type LookSpec = { name: string; mood: string; pieces: { slug: string; color: string; slot: Slot }[] };

/**
 * Curated outfits, styled head to toe from the catalogue. Pieces whose product or colour is gone
 * are skipped, and a look needs at least a top and one more piece to be shown.
 */
const LOOKS: LookSpec[] = [
  {
    name: 'Studio Day',
    mood: 'Clean basics for long days at the bench.',
    pieces: [
      { slug: 'basic-t-shirt', color: 'White', slot: 'top' },
      { slug: 'straight-jean', color: 'Indigo', slot: 'bottom' },
      { slug: 'court-sneaker', color: 'White', slot: 'shoes' },
      { slug: 'canvas-tote', color: 'Natural', slot: 'carry' },
    ],
  },
  {
    name: 'Gallery Opening',
    mood: 'Soft merino, sharp trouser, quiet boot.',
    pieces: [
      { slug: 'merino-crew', color: 'Camel', slot: 'top' },
      { slug: 'pleated-trouser', color: 'Black', slot: 'bottom' },
      { slug: 'chelsea-boot', color: 'Black', slot: 'shoes' },
    ],
  },
  {
    name: 'Weekend Market',
    mood: 'Linen on linen for the hottest mornings.',
    pieces: [
      { slug: 'wool-cap', color: 'Sand', slot: 'head' },
      { slug: 'linen-shirt', color: 'Sky', slot: 'top' },
      { slug: 'linen-short', color: 'Sand', slot: 'bottom' },
      { slug: 'canvas-low', color: 'Ecru', slot: 'shoes' },
      { slug: 'crossbody-sling', color: 'Tan', slot: 'carry' },
    ],
  },
  {
    name: 'City Commute',
    mood: 'A trench that handles the rain on the way in.',
    pieces: [
      { slug: 'trench-coat', color: 'Camel', slot: 'top' },
      { slug: 'straight-jean', color: 'Black', slot: 'bottom' },
      { slug: 'desert-boot', color: 'Brown', slot: 'shoes' },
      { slug: 'leather-tote', color: 'Black', slot: 'carry' },
    ],
  },
  {
    name: 'Rainy Season',
    mood: 'Fleece, a beanie and shoes that can get wet.',
    pieces: [
      { slug: 'ribbed-beanie', color: 'Charcoal', slot: 'head' },
      { slug: 'grey-hoodie', color: 'Heather Grey', slot: 'top' },
      { slug: 'relaxed-sweatpant', color: 'Black', slot: 'bottom' },
      { slug: 'trail-runner', color: 'Grey', slot: 'shoes' },
      { slug: 'daypack', color: 'Black', slot: 'carry' },
    ],
  },
  {
    name: 'Late Dinner',
    mood: 'Overcoat, oxford and a boot that has seen a few streets.',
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
const LIST_ORDER: Slot[] = ['top', 'bottom', 'shoes', 'carry', 'head', 'eyes'];

export function resolveLooks(products: ProductListItem[]): Look[] {
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const looks: Look[] = [];
  LOOKS.forEach((spec, i) => {
    const pieces: LookPiece[] = [];
    for (const s of spec.pieces) {
      const product = bySlug.get(s.slug);
      if (!product) continue;
      // Fall back to the first in-stock colour if the styled one is gone.
      const c = product.colors.find((x) => x.name === s.color) ?? product.colors.find((x) => x.inStock) ?? product.colors[0];
      if (c) pieces.push({ slot: s.slot, product, color: c.name, hex: c.hex });
    }
    if (pieces.some((p) => p.slot === 'top') && pieces.length >= 2) {
      pieces.sort((a, b) => LIST_ORDER.indexOf(a.slot) - LIST_ORDER.indexOf(b.slot));
      looks.push({ id: `look-${i + 1}`, name: spec.name, mood: spec.mood, pieces });
    }
  });
  return looks;
}
