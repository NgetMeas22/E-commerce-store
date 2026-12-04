import { Router } from 'express';
import { z } from 'zod';
import { prisma, type Prisma } from '../../lib/prisma.js';
import { body, id, idParam } from '../../lib/validate.js';
import { badRequest, HttpError, notFound } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { requirePermission } from '../../middleware/auth.js';
import { productListInclude, serializeListProduct } from '../catalog/serialize.js';
import { LOOK_SLOTS, lookOrder, slotFromApi, slotToApi, type ApiSlot } from '../looks/routes.js';
import { assertSlugFree, freeSlug, slugCandidates } from './catalog-tools.js';
import { assertDistinctVariants, auditProductCreated, createProduct, productSchema, type CreatedProduct } from './product-create.js';

/**
 * Outfits (ឈុត) for "Try the look". The builder saves an outfit and the products it introduces in one request:
 * each piece is an existing product or a new one (same fields and checks as POST /admin/products), so the
 * owner uploads one photo of the whole outfit and saves once. Prices and stock always come from the owner.
 */
export const adminLooksRouter = Router();

const canRead = requirePermission('products:read');
const canWrite = requirePermission('products:write');

/** Creating many products can take a moment on a slow database; don't let the default 5 s cut it off. */
const TX = { timeout: 30_000, maxWait: 10_000 };

/** A new product in an outfit: exactly the product editor's fields, except the URL, which is picked for you when left out. */
const newProductSchema = productSchema.extend({ slug: productSchema.shape.slug.optional() });
type NewProduct = z.infer<typeof newProductSchema>;

const pieceSchema = z
  .object({
    productId: id.optional(),
    newProduct: newProductSchema.optional(),
    /** Colourway worn in the outfit; defaults to the product's first colour. */
    color: z.string().trim().min(1, 'Pick a colour').max(40).optional(),
    slot: z.enum(LOOK_SLOTS, { error: 'Pick where this piece goes on the figure' }),
  })
  .superRefine((p, ctx) => {
    if (!!p.productId === !!p.newProduct) ctx.addIssue({ code: 'custom', path: ['productId'], message: 'Pick a product from the catalogue or add a new one' });
  });
type PieceInput = z.infer<typeof pieceSchema>;

const piecesSchema = z
  .array(pieceSchema)
  .min(2, 'An outfit needs at least 2 pieces')
  .max(LOOK_SLOTS.length, `An outfit can have up to ${LOOK_SLOTS.length} pieces, one for each place on the figure`);

const name = z.string().trim().min(2, 'Give the outfit a name').max(80);
const mood = z.string().trim().max(160);

const createSchema = z.object({ name, mood: mood.default(''), active: z.boolean().default(true), pieces: piecesSchema });
const updateSchema = z.object({ name: name.optional(), mood: mood.optional(), active: z.boolean().optional(), pieces: piecesSchema.optional() });

const SLOT_WORD: Record<ApiSlot, string> = {
  head: 'hat', eyes: 'glasses', neck: 'scarf', top: 'top', outer: 'jacket', wrist: 'watch', waist: 'belt', bottom: 'bottom', socks: 'socks', shoes: 'shoes', carry: 'bag',
};

/* ---------- Serializing ---------- */

const adminLookInclude = {
  items: { orderBy: { position: 'asc' }, include: { product: { include: productListInclude } } },
} satisfies Prisma.LookInclude;
type AdminLookRow = Prisma.LookGetPayload<{ include: typeof adminLookInclude }>;

/** Every piece, archived products included (flagged), plus whether the store shows the outfit right now. */
function serializeLook(l: AdminLookRow) {
  const pieces = l.items.map((i) => ({ id: i.id, slot: slotToApi(i.slot), color: i.color, product: { ...serializeListProduct(i.product), active: i.product.active } }));
  return {
    id: l.id,
    name: l.name,
    mood: l.mood,
    active: l.active,
    position: l.position,
    /** Shown on the home page: active, with at least two pieces whose products are in the store. */
    live: l.active && pieces.filter((p) => p.product.active).length >= 2,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
    pieces,
  };
}

const loadLook = async (lookId: string) => serializeLook(await prisma.look.findUniqueOrThrow({ where: { id: lookId }, include: adminLookInclude }));

/* ---------- Pieces ---------- */

const pieceError = (i: number, field: string, message: string) => badRequest(message, { fields: { [`pieces.${i}.${field}`]: message } });

/** Re-key a field error under one piece ("slug" → "pieces.2.newProduct.slug") so the builder shows it on that card. */
function underPiece(e: unknown, prefix: string) {
  if (!(e instanceof HttpError)) return e;
  const details = (e.details ?? {}) as { fields?: Record<string, string> };
  const fields = Object.fromEntries(Object.entries(details.fields ?? { _: e.message }).map(([k, v]) => [k === '_' ? prefix : `${prefix}.${k}`, v]));
  return new HttpError(e.status, e.message, e.code, { ...details, fields });
}

/** The product's own spelling of the wanted colour (case-insensitive), or its first colour when none was given. */
function colourOf(i: number, productName: string, own: string[], wanted?: string) {
  if (!own.length) throw pieceError(i, 'productId', `${productName} has no colours or sizes yet. Add them in Products first.`);
  if (!wanted) return own[0]!;
  const hit = own.find((c) => c.toLowerCase() === wanted.toLowerCase());
  if (!hit) throw pieceError(i, 'color', `${productName} doesn’t come in ${wanted}. Pick one of: ${own.join(', ')}.`);
  return hit;
}

/**
 * Everything that can be checked before writing: one piece per place on the figure, products that exist and appear once,
 * colours they come in, and new products that would save (variants, category, URL). Returns each piece's colour.
 */
async function checkPieces(pieces: PieceInput[]) {
  const bySlot = new Map<ApiSlot, number>();
  pieces.forEach((p, i) => {
    const first = bySlot.get(p.slot);
    if (first !== undefined) throw pieceError(i, 'slot', `Pieces ${first + 1} and ${i + 1} are both the ${SLOT_WORD[p.slot]}. Pick another place for one of them.`);
    bySlot.set(p.slot, i);
  });

  const productIds = pieces.flatMap((p) => (p.productId ? [p.productId] : []));
  const categoryIds = pieces.flatMap((p) => (p.newProduct ? [p.newProduct.categoryId] : []));
  const [products, categories] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, variants: { select: { color: true } } } }),
    prisma.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true } }),
  ]);
  const productById = new Map(products.map((p) => [p.id, p]));
  const knownCategories = new Set(categories.map((c) => c.id));

  const used = new Set<string>();
  const slugs = new Map<string, number>();
  const colours: string[] = [];
  for (const [i, p] of pieces.entries()) {
    if (p.productId) {
      const product = productById.get(p.productId);
      if (!product) throw pieceError(i, 'productId', 'This product no longer exists. Pick another one.');
      if (used.has(product.id)) throw pieceError(i, 'productId', `${product.name} is already in this outfit`);
      used.add(product.id);
      colours.push(colourOf(i, product.name, [...new Set(product.variants.map((v) => v.color))], p.color));
      continue;
    }
    const np = p.newProduct!;
    const prefix = `pieces.${i}.newProduct`;
    try {
      assertDistinctVariants(np.variants);
    } catch (e) {
      throw underPiece(e, prefix);
    }
    if (!knownCategories.has(np.categoryId)) throw pieceError(i, 'newProduct.categoryId', 'Pick a category');
    if (np.slug) {
      const twin = slugs.get(np.slug);
      if (twin !== undefined) throw pieceError(i, 'newProduct.slug', `Pieces ${twin + 1} and ${i + 1} would get the same URL`);
      slugs.set(np.slug, i);
      try {
        await assertSlugFree(np.slug);
      } catch (e) {
        throw underPiece(e, prefix);
      }
    }
    colours.push(colourOf(i, np.name, [...new Set(np.variants.map((v) => v.color))], p.color));
  }
  return colours;
}

/**
 * Inside the transaction: create the new products (each gets a free URL from its name and colour when none was given),
 * then replace the outfit's pieces. Any failure rolls back every product and the outfit together.
 */
async function writePieces(tx: Prisma.TransactionClient, lookId: string, pieces: PieceInput[], colours: string[]) {
  const created: CreatedProduct[] = [];
  const rows: Prisma.LookItemCreateManyInput[] = [];
  for (const [i, p] of pieces.entries()) {
    let productId = p.productId;
    if (p.newProduct) {
      const { slug, ...rest }: NewProduct = p.newProduct;
      try {
        const product = await createProduct(tx, { ...rest, slug: slug ?? (await freeSlug(slugCandidates(rest.name, colours[i]), undefined, tx)) });
        created.push(product);
        productId = product.id;
      } catch (e) {
        throw underPiece(e, `pieces.${i}.newProduct`);
      }
    }
    rows.push({ lookId, productId: productId!, color: colours[i]!, slot: slotFromApi(p.slot), position: i });
  }
  await tx.lookItem.deleteMany({ where: { lookId } });
  await tx.lookItem.createMany({ data: rows });
  return created;
}

const piecesNote = (pieces: number, created: CreatedProduct[]) => `${pieces} piece${pieces === 1 ? '' : 's'}${created.length ? `, ${created.length} new product${created.length === 1 ? '' : 's'}` : ''}`;

/* ---------- Routes ---------- */

adminLooksRouter.get('/', canRead, async (_req, res) => {
  const looks = await prisma.look.findMany({ orderBy: lookOrder, include: adminLookInclude });
  res.json({ looks: looks.map(serializeLook) });
});

adminLooksRouter.get('/:id', canRead, async (req, res) => {
  const look = await prisma.look.findUnique({ where: { id: idParam(req.params.id) }, include: adminLookInclude });
  if (!look) throw notFound('Outfit');
  res.json({ look: serializeLook(look) });
});

/** Save an outfit and its new products in one go. New outfits go first on the home page. */
adminLooksRouter.post('/', canWrite, async (req, res) => {
  const data = body(req, createSchema);
  const colours = await checkPieces(data.pieces);
  const { look, created } = await prisma.$transaction(async (tx) => {
    await tx.look.updateMany({ data: { position: { increment: 1 } } });
    const look = await tx.look.create({ data: { name: data.name, mood: data.mood, active: data.active, position: 0 } });
    return { look, created: await writePieces(tx, look.id, data.pieces, colours) };
  }, TX);
  for (const p of created) await auditProductCreated(req, p, ` for the outfit ${look.name}`);
  await audit(req, {
    action: 'look.created',
    summary: `Created outfit ${look.name} (${piecesNote(data.pieces.length, created)})`,
    entityType: 'Look',
    entityId: look.id,
    metadata: { pieces: data.pieces.length, newProducts: created.map((p) => p.id) },
  });
  res.status(201).json({ look: await loadLook(look.id), created: created.map((p) => ({ id: p.id, name: p.name, slug: p.slug })) });
});

/** Rename, change the line under it, show/hide, or replace the pieces (which may again include new products). */
adminLooksRouter.patch('/:id', canWrite, async (req, res) => {
  const lookId = idParam(req.params.id);
  const data = body(req, updateSchema);
  const before = await prisma.look.findUnique({ where: { id: lookId } });
  if (!before) throw notFound('Outfit');
  const colours = data.pieces ? await checkPieces(data.pieces) : null;
  const created = await prisma.$transaction(async (tx) => {
    await tx.look.update({ where: { id: lookId }, data: { name: data.name, mood: data.mood, active: data.active, updatedAt: new Date() } });
    return data.pieces ? writePieces(tx, lookId, data.pieces, colours!) : [];
  }, TX);
  const look = await loadLook(lookId);
  for (const p of created) await auditProductCreated(req, p, ` for the outfit ${look.name}`);
  const changed = [
    data.name !== undefined && data.name !== before.name && 'name',
    data.mood !== undefined && data.mood !== before.mood && 'description',
    data.active !== undefined && data.active !== before.active && (data.active ? 'shown' : 'hidden'),
    data.pieces && `pieces (${piecesNote(data.pieces.length, created)})`,
  ].filter((x): x is string => !!x);
  if (changed.length) {
    await audit(req, {
      action: 'look.updated',
      summary: `${before.name}${look.name !== before.name ? ` → ${look.name}` : ''}: ${changed.join(', ')}`,
      entityType: 'Look',
      entityId: lookId,
      metadata: { changed, newProducts: created.map((p) => p.id) },
    });
  }
  res.json({ look, created: created.map((p) => ({ id: p.id, name: p.name, slug: p.slug })) });
});

/** New home-page order: the listed outfits first, in that order; any not listed keep their order after them. */
adminLooksRouter.post('/reorder', canWrite, async (req, res) => {
  const { ids } = body(req, z.object({ ids: z.array(id).min(1, 'Send the outfits in their new order').max(500) }));
  if (new Set(ids).size !== ids.length) throw badRequest('An outfit is listed twice');
  const all = await prisma.look.findMany({ orderBy: lookOrder, select: { id: true } });
  const known = new Set(all.map((l) => l.id));
  if (ids.some((x) => !known.has(x))) throw notFound('Outfit');
  const order = [...ids, ...all.map((l) => l.id).filter((x) => !ids.includes(x))];
  await prisma.$transaction(async (tx) => {
    for (const [position, lookId] of order.entries()) await tx.look.update({ where: { id: lookId }, data: { position } });
  }, TX);
  await audit(req, { action: 'look.reordered', summary: `Reordered ${order.length} outfit${order.length === 1 ? '' : 's'}`, entityType: 'Look', metadata: { ids: order } });
  res.json({ ids: order });
});

/** Removes the outfit only; its products stay in the store. */
adminLooksRouter.delete('/:id', canWrite, async (req, res) => {
  const lookId = idParam(req.params.id);
  const look = await prisma.look.findUnique({ where: { id: lookId } });
  if (!look) throw notFound('Outfit');
  await prisma.look.delete({ where: { id: lookId } });
  await audit(req, { action: 'look.deleted', summary: `Deleted outfit ${look.name}`, entityType: 'Look', entityId: lookId });
  res.json({ deleted: true });
});
