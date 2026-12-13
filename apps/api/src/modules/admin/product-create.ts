import type { Request } from 'express';
import { z } from 'zod';
import type { Prisma } from '../../lib/prisma.js';
import { id } from '../../lib/validate.js';
import { badRequest, HttpError } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { productListInclude } from '../catalog/serialize.js';
import { assertSlugFree, uniqueSkus } from './catalog-tools.js';

/*
 * Creating a product: the input schema and the steps behind POST /admin/products, shared with the outfit
 * builder (POST /admin/looks), which creates several products and their outfit in one transaction.
 */

export const variantSchema = z.object({
  color: z.string().trim().min(1).max(40),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1A1A1A'),
  size: z.string().trim().min(1).max(12),
  stock: z.number().int().min(0).max(100000),
});

export const imageInput = z.object({
  assetId: id,
  color: z.string().trim().max(40).nullable().optional(),
  alt: z.string().trim().max(200).nullable().optional(),
});

/**
 * A variant row in a product edit. `stockWas` is the stock the editor showed when it loaded: the stock is written only
 * when it differs from that, and only while the database still holds that number, so units sold or reserved while the
 * page was open are never overwritten. Without `stockWas` the stock is set as given.
 */
export const variantUpdateSchema = variantSchema.extend({ stockWas: z.number().int().min(0).max(100000).optional() });

/** 409 when stock moved after the editor or the inventory page loaded it. Nothing is saved. */
export const stockChanged = (v: { color: string; size: string }, now: number) =>
  new HttpError(409, `Stock for ${v.color} / ${v.size} changed to ${now} while you were editing. Nothing was saved; check the new number and try again.`, 'STOCK_CHANGED', {
    color: v.color,
    size: v.size,
    stock: now,
  });

export const productSchema = z.object({
  name: z.string().trim().min(2, 'Give the product a name').max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes').max(120),
  description: z.string().trim().min(10, 'Write a short description (at least 10 characters)').max(4000),
  priceCents: z.number({ error: 'Set a price' }).int().min(0, 'Price can’t be negative'),
  compareAtCents: z.number().int().min(0).nullable().optional(),
  categoryId: z.string().min(1, 'Pick a category'),
  art: z.string().min(1).max(40),
  material: z.string().max(200).nullable().optional(),
  details: z.array(z.string().max(200)).max(20).default([]),
  featured: z.boolean().default(false),
  isNew: z.boolean().default(false),
  active: z.boolean().default(true),
  variants: z.array(variantSchema).min(1, 'Add at least one variant').max(200),
  /** Ordered photos (first = main photo). Omit to leave photos unchanged. */
  images: z.array(imageInput).max(12).optional(),
});

export type ProductInput = z.infer<typeof productSchema>;

/** 400 when two variant rows are the same colour and size (they'd collide on save). */
export function assertDistinctVariants(variants: { color: string; size: string }[]) {
  const seen = new Set<string>();
  for (const v of variants) {
    const key = `${v.color.toLowerCase()}|${v.size.toLowerCase()}`;
    if (seen.has(key)) throw badRequest(`${v.color} / ${v.size} is listed twice. Each colour and size can only appear once.`, { fields: { variants: `${v.color} / ${v.size} is listed twice` } });
    seen.add(key);
  }
}

/** Replace a product's photos with the given uploads, copying the processed image data. */
export async function replaceImages(tx: Prisma.TransactionClient, productId: string, images: z.infer<typeof imageInput>[], productName: string) {
  const assets = await tx.mediaAsset.findMany({ where: { id: { in: images.map((i) => i.assetId) } } });
  const byId = new Map(assets.map((a) => [a.id, a]));
  if (images.some((i) => !byId.has(i.assetId))) throw badRequest('One of the photos no longer exists. Upload it again.', { fields: { images: 'Upload missing photos again' } });
  await tx.productImage.deleteMany({ where: { productId } });
  await tx.productImage.createMany({
    data: images.map((img, i) => {
      const a = byId.get(img.assetId)!;
      return {
        productId,
        assetId: a.id,
        url: a.url,
        width: a.width,
        height: a.height,
        blurDataUrl: a.blurDataUrl,
        transparent: a.transparent,
        color: img.color || null,
        alt: img.alt || `${productName}${img.color ? ` in ${img.color}` : ''}`,
        sortOrder: i,
      };
    }),
  });
}

/** Checks made before the transaction: each colour + size once, and a URL no other product uses (409 with a free one). */
export async function checkNewProduct(input: Pick<ProductInput, 'slug' | 'variants'>) {
  assertDistinctVariants(input.variants);
  await assertSlugFree(input.slug);
}

/** Create a product with its variants (unique SKUs) and photos, inside the caller's transaction. */
export async function createProduct(tx: Prisma.TransactionClient, input: ProductInput) {
  const { variants, images, ...data } = input;
  const skus = await uniqueSkus(tx, data.slug, variants);
  const created = await tx.product.create({
    data: { ...data, variants: { create: variants.map((v, i) => ({ ...v, sku: skus[i]! })) } },
  });
  if (images?.length) await replaceImages(tx, created.id, images, data.name);
  return tx.product.findUniqueOrThrow({ where: { id: created.id }, include: productListInclude });
}

export type CreatedProduct = Awaited<ReturnType<typeof createProduct>>;

/** Audit entry for a new product (`note` adds context, e.g. the outfit it was created for). */
export function auditProductCreated(req: Request, p: CreatedProduct, note = '') {
  return audit(req, {
    action: 'product.created',
    summary: `Created ${p.name} at ${(p.priceCents / 100).toFixed(2)}${note}`,
    entityType: 'Product',
    entityId: p.id,
    metadata: { priceCents: p.priceCents, variants: p.variants.length, photos: p.images.length },
  });
}
