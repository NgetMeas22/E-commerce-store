import { PRICE_RANGES } from './shop-constants';

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Translate page search params into API query params. */
export function toApiQuery(sp: SP, category?: string) {
  const price = PRICE_RANGES.find((r) => r.key === one(sp.price));
  const show = Math.min(60, Math.max(24, Number(one(sp.show)) || 24));
  return {
    q: one(sp.q),
    category,
    sizes: one(sp.sizes),
    colors: one(sp.colors),
    sort: one(sp.sort),
    new: one(sp.new),
    sale: one(sp.sale),
    min: price ? String(price.min) : undefined,
    max: price?.max ? String(price.max) : undefined,
    limit: String(show),
  };
}
