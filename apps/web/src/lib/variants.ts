import type { ProductListItem, Variant } from './types';

const PREFERRED = ['M', 'L', 'S', '42', '41', '32', 'One Size'];

/** Best in-stock variant for a colour, preferring common sizes. */
export function pickVariant(product: Pick<ProductListItem, 'variants'>, color: string): Variant | undefined {
  const options = product.variants.filter((v) => v.color === color && v.stock > 0);
  for (const s of PREFERRED) {
    const hit = options.find((v) => v.size === s);
    if (hit) return hit;
  }
  return options[0];
}
