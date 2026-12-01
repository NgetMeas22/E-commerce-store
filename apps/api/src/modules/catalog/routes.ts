import { Router } from 'express';
import { z } from 'zod';
import { prisma, type Prisma } from '../../lib/prisma.js';
import { csv, query } from '../../lib/validate.js';
import { notFound } from '../../lib/http.js';
import { productListInclude, serializeDetailProduct, serializeListProduct, sortSizes } from './serialize.js';

export const catalogRouter = Router();

const SORTS = {
  featured: [{ featured: 'desc' }, { createdAt: 'desc' }],
  newest: [{ createdAt: 'desc' }],
  'price-asc': [{ priceCents: 'asc' }],
  'price-desc': [{ priceCents: 'desc' }],
  rating: [{ rating: 'desc' }, { ratingCount: 'desc' }],
} satisfies Record<string, Prisma.ProductOrderByWithRelationInput[]>;

const listQuery = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  min: z.coerce.number().int().min(0).optional(),
  max: z.coerce.number().int().min(0).optional(),
  sizes: csv,
  colors: csv,
  sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS, ...(keyof typeof SORTS)[]]).default('featured'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  featured: z.enum(['true', 'false']).optional(),
  new: z.enum(['true', 'false']).optional(),
  sale: z.enum(['true', 'false']).optional(),
});

function buildWhere(q: Omit<z.infer<typeof listQuery>, 'sizes' | 'colors'> & { sizes?: string[]; colors?: string[] }) {
  const where: Prisma.ProductWhereInput = { active: true };
  const and: Prisma.ProductWhereInput[] = [];
  if (q.q) {
    const words = q.q.split(/\s+/).filter(Boolean).slice(0, 5);
    for (const w of words) {
      and.push({
        OR: [
          { name: { contains: w, mode: 'insensitive' } },
          { description: { contains: w, mode: 'insensitive' } },
          { material: { contains: w, mode: 'insensitive' } },
          { category: { name: { contains: w, mode: 'insensitive' } } },
          { variants: { some: { color: { contains: w, mode: 'insensitive' } } } },
        ],
      });
    }
  }
  if (q.category) where.category = { slug: q.category };
  if (q.min !== undefined || q.max !== undefined) where.priceCents = { gte: q.min, lte: q.max };
  if (q.sizes?.length || q.colors?.length) {
    where.variants = {
      some: {
        ...(q.sizes?.length ? { size: { in: q.sizes } } : {}),
        ...(q.colors?.length ? { color: { in: q.colors } } : {}),
        stock: { gt: 0 },
      },
    };
  }
  if (q.featured === 'true') where.featured = true;
  if (q.new === 'true') where.isNew = true;
  if (q.sale === 'true') where.compareAtCents = { not: null };
  if (and.length) where.AND = and;
  return where;
}

catalogRouter.get('/categories', async (_req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: { sortOrder: 'asc' },
    include: { _count: { select: { products: { where: { active: true } } } } },
  });
  res.json({
    categories: categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, productCount: c._count.products })),
  });
});

catalogRouter.get('/products', async (req, res) => {
  const q = query(req, listQuery);
  const where = buildWhere(q);
  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      include: productListInclude,
      orderBy: SORTS[q.sort],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
  ]);
  res.json({
    products: products.map(serializeListProduct),
    pagination: { page: q.page, limit: q.limit, total, pages: Math.max(1, Math.ceil(total / q.limit)) },
  });
});

/** Facets for the filter panel, scoped to a category / search but not to other filters. */
catalogRouter.get('/products/facets', async (req, res) => {
  const q = query(req, z.object({ category: z.string().optional(), q: z.string().optional() }));
  const where = buildWhere({ ...q, sort: 'featured', page: 1, limit: 1 });
  const [variants, price] = await Promise.all([
    prisma.productVariant.findMany({ where: { product: where }, select: { color: true, colorHex: true, size: true } }),
    prisma.product.aggregate({ where, _min: { priceCents: true }, _max: { priceCents: true } }),
  ]);
  const colors = new Map<string, string>();
  for (const v of variants) colors.set(v.color, v.colorHex);
  res.json({
    colors: [...colors.entries()].map(([name, hex]) => ({ name, hex })).sort((a, b) => a.name.localeCompare(b.name)),
    sizes: sortSizes(variants.map((v) => v.size)),
    price: { min: price._min.priceCents ?? 0, max: price._max.priceCents ?? 0 },
  });
});

catalogRouter.get('/products/:slug', async (req, res) => {
  const product = await prisma.product.findUnique({ where: { slug: String(req.params.slug) }, include: productListInclude });
  if (!product || !product.active) throw notFound('Product');
  const related = await prisma.product.findMany({
    where: { categoryId: product.categoryId, active: true, id: { not: product.id } },
    include: productListInclude,
    orderBy: [{ featured: 'desc' }, { rating: 'desc' }],
    take: 8,
  });
  res.json({ product: serializeDetailProduct(product), related: related.map(serializeListProduct) });
});

catalogRouter.get('/search/suggest', async (req, res) => {
  const { q } = query(req, z.object({ q: z.string().trim().max(80).default('') }));
  if (q.length < 1) return res.json({ products: [], categories: [] });
  const where = buildWhere({ q, sort: 'featured', page: 1, limit: 6 });
  const [products, categories] = await Promise.all([
    prisma.product.findMany({ where, include: productListInclude, orderBy: [{ featured: 'desc' }, { rating: 'desc' }], take: 6 }),
    prisma.category.findMany({ where: { name: { contains: q, mode: 'insensitive' } }, take: 3 }),
  ]);
  res.json({
    products: products.map(serializeListProduct),
    categories: categories.map((c) => ({ slug: c.slug, name: c.name })),
  });
});
