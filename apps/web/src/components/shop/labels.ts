import { messages, type Translate, type TranslationKey } from '@/lib/i18n';

/**
 * Translated labels for catalogue values that come from code or the API in English (sort options, price
 * ranges, colour families, size groups, built-in category taglines). Works in server and client components.
 */

const SORTS: Record<string, TranslationKey> = {
  featured: 'shop.sort.featured',
  newest: 'shop.sort.newest',
  'price-asc': 'shop.sort.priceAsc',
  'price-desc': 'shop.sort.priceDesc',
  rating: 'shop.sort.rating',
};

const PRICES: Record<string, TranslationKey> = {
  '0-75': 'shop.price.under75',
  '75-150': 'shop.price.75to150',
  '150-300': 'shop.price.150to300',
  '300-': 'shop.price.over300',
};

const FAMILIES: Record<string, TranslationKey> = {
  black: 'shop.family.black',
  grey: 'shop.family.grey',
  white: 'shop.family.white',
  beige: 'shop.family.beige',
  brown: 'shop.family.brown',
  red: 'shop.family.red',
  pink: 'shop.family.pink',
  orange: 'shop.family.orange',
  yellow: 'shop.family.yellow',
  green: 'shop.family.green',
  blue: 'shop.family.blue',
  purple: 'shop.family.purple',
  metallic: 'shop.family.metallic',
};

const SIZE_GROUPS: Record<string, TranslationKey> = {
  Clothing: 'shop.sizeGroup.clothing',
  Waist: 'shop.sizeGroup.waist',
  'Shoes (EU)': 'shop.sizeGroup.shoes',
  'One size': 'shop.sizeGroup.oneSize',
};

const TAGLINES: Record<string, TranslationKey> = {
  tops: 'shop.tagline.tops',
  bottoms: 'shop.tagline.bottoms',
  outerwear: 'shop.tagline.outerwear',
  shoes: 'shop.tagline.shoes',
  bags: 'shop.tagline.bags',
  watches: 'shop.tagline.watches',
  accessories: 'shop.tagline.accessories',
};

const pick = (t: Translate, map: Record<string, TranslationKey>, key: string, fallback: string) => (map[key] ? t(map[key]) : fallback);

export const sortLabel = (t: Translate, key: string, fallback: string) => pick(t, SORTS, key, fallback);
export const priceLabel = (t: Translate, key: string, fallback: string) => pick(t, PRICES, key, fallback);
export const familyLabel = (t: Translate, key: string, fallback: string) => pick(t, FAMILIES, key, fallback);
export const sizeGroupLabel = (t: Translate, label: string) => pick(t, SIZE_GROUPS, label, label);

/** Sizes are catalogue data ("M", "42"), except the "One Size" sentinel, which reads naturally in each language. */
export const sizeLabel = (t: Translate, size: string) => (/^one size$/i.test(size.trim()) ? t('shop.oneSize') : size);

/** The seeded tagline of a built-in category in the visitor's language; a tagline an admin has rewritten is shown as written. */
export function categoryTagline(t: Translate, slug: string, tagline: string | null | undefined) {
  if (!tagline) return tagline ?? null;
  const key = TAGLINES[slug];
  return key && messages.en[key] === tagline ? t(key) : tagline;
}

/** English needs a singular form; Khmer has none, so both keys hold the same Khmer text. */
export const countLabel = (t: Translate, count: number, one: TranslationKey, other: TranslationKey) => (count === 1 ? t(one) : t(other, { count }));
