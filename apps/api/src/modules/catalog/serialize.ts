import type { Prisma } from '../../lib/prisma.js';

export const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '28', '30', '32', '34', '36', '38', '39', '40', '41', '42', '43', '44', '45', '46', 'One Size'];
export const sizeRank = (s: string) => {
  const i = SIZE_ORDER.indexOf(s);
  return i === -1 ? 999 : i;
};
export const sortSizes = (sizes: string[]) => [...new Set(sizes)].sort((a, b) => sizeRank(a) - sizeRank(b));

export const imageSelect = {
  id: true,
  url: true,
  alt: true,
  color: true,
  width: true,
  height: true,
  blurDataUrl: true,
  transparent: true,
  assetId: true,
} satisfies Prisma.ProductImageSelect;

export const productListInclude = {
  category: { select: { slug: true, name: true } },
  variants: { select: { id: true, color: true, colorHex: true, size: true, stock: true } },
  images: { orderBy: { sortOrder: 'asc' }, select: imageSelect },
} satisfies Prisma.ProductInclude;

/** The photo to show for a colourway: one tagged with that colour, else an untagged one, else the first. */
export function pickImage<T extends { color: string | null }>(images: T[], color?: string | null): T | null {
  return (color ? images.find((i) => i.color === color) : undefined) ?? images.find((i) => !i.color) ?? images[0] ?? null;
}

type ListProduct = Prisma.ProductGetPayload<{ include: typeof productListInclude }>;

function colorsOf(p: ListProduct) {
  const seen = new Map<string, { name: string; hex: string; inStock: boolean }>();
  for (const v of p.variants) {
    const prev = seen.get(v.color);
    seen.set(v.color, { name: v.color, hex: v.colorHex, inStock: (prev?.inStock ?? false) || v.stock > 0 });
  }
  return [...seen.values()];
}

export function serializeListProduct(p: ListProduct) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    priceCents: p.priceCents,
    compareAtCents: p.compareAtCents,
    art: p.art,
    isNew: p.isNew,
    featured: p.featured,
    rating: p.rating,
    ratingCount: p.ratingCount,
    category: p.category,
    colors: colorsOf(p),
    sizes: sortSizes(p.variants.map((v) => v.size)),
    inStock: p.variants.some((v) => v.stock > 0),
    images: p.images,
    /** Compact variant list so cards can quick-add without another request. */
    variants: p.variants.map((v) => ({ id: v.id, color: v.color, colorHex: v.colorHex, size: v.size, stock: v.stock })),
  };
}

export function serializeDetailProduct(p: ListProduct) {
  return {
    ...serializeListProduct(p),
    description: p.description,
    material: p.material,
    details: p.details,
    active: p.active,
    variants: [...p.variants].sort((a, b) => a.color.localeCompare(b.color) || sizeRank(a.size) - sizeRank(b.size)),
  };
}

export type ListProductDTO = ReturnType<typeof serializeListProduct>;
