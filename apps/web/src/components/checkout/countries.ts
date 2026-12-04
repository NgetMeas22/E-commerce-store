import type { Translate, TranslationKey } from '@/lib/i18n';

/** Countries offered at checkout. The English name is what is stored on the order/address; only the label is translated. */
export const COUNTRIES: { value: string; key: TranslationKey }[] = [
  { value: 'Cambodia', key: 'cart.countryName.KH' },
  { value: 'Thailand', key: 'cart.countryName.TH' },
  { value: 'United States', key: 'cart.countryName.US' },
  { value: 'United Kingdom', key: 'cart.countryName.GB' },
  { value: 'Canada', key: 'cart.countryName.CA' },
  { value: 'Australia', key: 'cart.countryName.AU' },
  { value: 'Germany', key: 'cart.countryName.DE' },
  { value: 'France', key: 'cart.countryName.FR' },
  { value: 'Japan', key: 'cart.countryName.JP' },
  { value: 'Singapore', key: 'cart.countryName.SG' },
  { value: 'Vietnam', key: 'cart.countryName.VN' },
  { value: 'Malaysia', key: 'cart.countryName.MY' },
  { value: 'Indonesia', key: 'cart.countryName.ID' },
  { value: 'Philippines', key: 'cart.countryName.PH' },
];

/** Translated label for a stored country name; unknown (typed-in) countries are shown as they are. */
export function countryName(t: Translate, value: string) {
  const match = COUNTRIES.find((c) => c.value.toLowerCase() === value.trim().toLowerCase());
  return match ? t(match.key) : value;
}
