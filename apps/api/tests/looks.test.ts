import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { loginAs, signedIn, type Agent } from './helpers.js';
import { setLookNamerForTests, type LookNameInput } from '../src/modules/ai/look-name.js';

const app = createApp();

let admin: Agent;
let staff: Agent;
let customer: Agent;
const category: Record<'tops' | 'bottoms' | 'bags', string> = { tops: '', bottoms: '', bags: '' };

type Piece = { slot: string; color: string; product: { id: string; slug: string; active?: boolean } & Record<string, unknown> };
type LookBody = { id: string; name: string; mood: string; active: boolean; live: boolean; position: number; pieces: Piece[] };

const png = (background: string) => sharp({ create: { width: 60, height: 75, channels: 3, background } }).png().toBuffer();

async function upload(background: string) {
  const res = await admin.post('/api/admin/uploads').attach('files', await png(background), { filename: 'piece.png', contentType: 'image/png' });
  expect(res.status).toBe(201);
  return res.body.assets[0] as { id: string; url: string };
}

/** A new product exactly as the product editor would send it (the URL is left for the server to pick). */
const newProduct = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  description: `${name}, made for the outfit tests.`,
  priceCents: 4500,
  categoryId: category.tops,
  art: 'tee',
  variants: [
    { color: 'Cobalt', colorHex: '#2F5BD3', size: 'S', stock: 3 },
    { color: 'Cobalt', colorHex: '#2F5BD3', size: 'M', stock: 3 },
  ],
  ...extra,
});

const productId = async (slug: string) => (await prisma.product.findUniqueOrThrow({ where: { slug } })).id;
const publicLooks = async () => (await request(app).get('/api/looks')).body.looks as LookBody[];

beforeAll(async () => {
  admin = (await loginAs(app, 'admin@krama.shop', 'Admin123!')).agent;
  staff = (await loginAs(app, 'staff@krama.shop', 'Staff1234!')).agent;
  customer = await signedIn(app);
  for (const slug of ['tops', 'bottoms', 'bags'] as const) category[slug] = (await prisma.category.findUniqueOrThrow({ where: { slug } })).id;
});

afterAll(async () => {
  await prisma.look.deleteMany({ where: { name: { startsWith: 'Test Look' } } });
  await prisma.product.deleteMany({ where: { name: { startsWith: 'Test Look' } } });
  await prisma.$disconnect();
});

describe('public outfits', () => {
  it('lists the seeded outfits in order, with products shaped like catalogue list items', async () => {
    const res = await request(app).get('/api/looks');
    expect(res.status).toBe(200);
    const looks = res.body.looks as LookBody[];
    expect(looks.slice(0, 6).map((l) => l.name)).toEqual(['Studio Day', 'Gallery Opening', 'Weekend Market', 'City Commute', 'Rainy Season', 'Late Dinner']);
    expect(Object.keys(looks[0]!).sort()).toEqual(['id', 'mood', 'name', 'pieces']);

    const market = looks.find((l) => l.name === 'Weekend Market')!;
    expect(market.mood).toBe('Linen on linen for the hottest mornings.');
    expect(market.pieces.map((p) => [p.slot, p.product.slug, p.color])).toEqual([
      ['head', 'wool-cap', 'Sand'],
      ['top', 'linen-shirt', 'Sky'],
      ['bottom', 'linen-short', 'Sand'],
      ['shoes', 'canvas-low', 'Ecru'],
      ['carry', 'crossbody-sling', 'Tan'],
    ]);

    const catalogue = (await request(app).get('/api/products?limit=60')).body.products as Record<string, unknown>[];
    const shirt = catalogue.find((p) => p.slug === 'linen-shirt')!;
    const piece = market.pieces[1]!.product;
    expect(Object.keys(piece).sort()).toEqual(Object.keys(shirt).sort());
    expect(piece).toMatchObject({ id: shirt.id, name: shirt.name, priceCents: shirt.priceCents, sizes: shirt.sizes, category: shirt.category });
  });

  it('leaves out hidden outfits, archived pieces and outfits left with one piece', async () => {
    const created = await admin.post('/api/admin/looks').send({
      name: 'Test Look Archive',
      pieces: [
        { newProduct: newProduct('Test Look Archive Tee'), color: 'Cobalt', slot: 'top' },
        { productId: await productId('wool-cap'), color: 'Navy', slot: 'head' },
      ],
    });
    expect(created.status).toBe(201);
    const lookId = created.body.look.id as string;
    const teeId = created.body.created[0].id as string;
    const names = async () => (await publicLooks()).map((l) => l.name);
    expect(await names()).toContain('Test Look Archive');

    // Archiving a piece's product drops it; one piece left is not an outfit.
    await prisma.product.update({ where: { id: teeId }, data: { active: false } });
    expect(await names()).not.toContain('Test Look Archive');
    const adminView = (await admin.get(`/api/admin/looks/${lookId}`)).body.look as LookBody;
    expect(adminView).toMatchObject({ active: true, live: false });
    expect(adminView.pieces.find((p) => p.slot === 'top')!.product.active).toBe(false);

    // Hidden outfits are not served even when every piece is live.
    await prisma.product.update({ where: { id: teeId }, data: { active: true } });
    expect(await names()).toContain('Test Look Archive');
    expect((await admin.patch(`/api/admin/looks/${lookId}`).send({ active: false })).status).toBe(200);
    expect(await names()).not.toContain('Test Look Archive');

    // Deleting a product removes it from the outfit without breaking the outfit.
    await prisma.product.delete({ where: { id: teeId } });
    const after = await admin.get(`/api/admin/looks/${lookId}`);
    expect(after.status).toBe(200);
    expect((after.body.look as LookBody).pieces.map((p) => p.slot)).toEqual(['head']);
  });
});

describe('outfit permissions', () => {
  it('lets staff look but not change outfits; customers and guests get nothing', async () => {
    const look = await prisma.look.findFirstOrThrow({ where: { name: 'Studio Day' } });
    const cap = await productId('wool-cap');
    const pieces = [
      { productId: cap, slot: 'head' },
      { newProduct: newProduct('Test Look Staff Tee'), color: 'Cobalt', slot: 'top' },
    ];

    expect((await request(app).get('/api/admin/looks')).status).toBe(401);
    expect((await customer.get('/api/admin/looks')).status).toBe(403);
    expect((await customer.post('/api/admin/looks').send({ name: 'Test Look Customer', pieces })).status).toBe(403);

    const list = await staff.get('/api/admin/looks');
    expect(list.status).toBe(200);
    expect((list.body.looks as LookBody[]).length).toBeGreaterThanOrEqual(6);
    expect((await staff.get(`/api/admin/looks/${look.id}`)).status).toBe(200);

    expect((await staff.post('/api/admin/looks').send({ name: 'Test Look Staff', pieces })).status).toBe(403);
    expect((await staff.patch(`/api/admin/looks/${look.id}`).send({ active: false })).status).toBe(403);
    expect((await staff.post('/api/admin/looks/reorder').send({ ids: [look.id] })).status).toBe(403);
    expect((await staff.delete(`/api/admin/looks/${look.id}`)).status).toBe(403);

    expect(await prisma.look.count({ where: { name: { in: ['Test Look Staff', 'Test Look Customer'] } } })).toBe(0);
    expect(await prisma.product.count({ where: { name: 'Test Look Staff Tee' } })).toBe(0);
    expect((await prisma.look.findUniqueOrThrow({ where: { id: look.id } })).active).toBe(true);
  });
});

describe('building an outfit in one save', () => {
  it('creates the outfit and its new products together, putting it first on the home page', async () => {
    const photo = await upload('#2F5BD3');
    const res = await admin.post('/api/admin/looks').send({
      name: 'Test Look Weekend',
      mood: 'Two new pieces and a cap from the shop.',
      pieces: [
        { productId: await productId('wool-cap'), color: 'sand', slot: 'head' },
        { newProduct: newProduct('Test Look Tee', { images: [{ assetId: photo.id, color: 'Cobalt' }] }), color: 'Cobalt', slot: 'top' },
        {
          newProduct: newProduct('Test Look Short', { categoryId: category.bottoms, art: 'shorts', priceCents: 3900, variants: [{ color: 'Sand', colorHex: '#D9C7A7', size: '30', stock: 4 }] }),
          slot: 'bottom',
        },
      ],
    });
    expect(res.status).toBe(201);
    const look = res.body.look as LookBody;
    expect(look).toMatchObject({ name: 'Test Look Weekend', mood: 'Two new pieces and a cap from the shop.', active: true, live: true, position: 0 });
    // Colours use the product's own spelling; a piece without a colour wears the product's first one.
    expect(look.pieces.map((p) => [p.slot, p.color])).toEqual([['head', 'Sand'], ['top', 'Cobalt'], ['bottom', 'Sand']]);
    expect((res.body.created as { slug: string }[]).map((p) => p.slug)).toEqual(['test-look-tee', 'test-look-short']);

    const tee = await prisma.product.findUniqueOrThrow({ where: { slug: 'test-look-tee' }, include: { variants: { orderBy: { size: 'asc' } }, images: true } });
    expect(tee).toMatchObject({ priceCents: 4500, active: true, categoryId: category.tops });
    expect(tee.variants.map((v) => [v.size, v.stock])).toEqual([['M', 3], ['S', 3]]);
    expect(tee.images).toHaveLength(1);
    expect(tee.images[0]).toMatchObject({ assetId: photo.id, url: photo.url, color: 'Cobalt' });

    const first = (await publicLooks())[0]!;
    expect(first.name).toBe('Test Look Weekend');
    expect(first.pieces[1]!.product.slug).toBe('test-look-tee');

    const logs = await prisma.auditLog.findMany({ where: { entityId: { in: [look.id, ...(res.body.created as { id: string }[]).map((p) => p.id)] } } });
    expect(logs.map((l) => l.action).sort()).toEqual(['look.created', 'product.created', 'product.created']);
    expect(logs.find((l) => l.action === 'look.created')!.summary).toContain('3 pieces, 2 new products');
  });

  it('rolls back every new product when one piece fails', async () => {
    const positions = async () => prisma.look.findMany({ orderBy: { id: 'asc' }, select: { id: true, position: true } });
    const before = await positions();
    const products = await prisma.product.count();
    const res = await admin.post('/api/admin/looks').send({
      name: 'Test Look Rollback',
      pieces: [
        { newProduct: newProduct('Test Look Rollback Tee'), color: 'Cobalt', slot: 'top' },
        { newProduct: newProduct('Test Look Rollback Short', { categoryId: category.bottoms, art: 'shorts', images: [{ assetId: 'missing-asset' }] }), color: 'Cobalt', slot: 'bottom' },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields['pieces.1.newProduct.images']).toBeDefined();
    // The first product was created inside the transaction before the second failed: it's gone too.
    expect(await prisma.product.count()).toBe(products);
    expect(await prisma.product.count({ where: { name: { startsWith: 'Test Look Rollback' } } })).toBe(0);
    expect(await prisma.look.count({ where: { name: 'Test Look Rollback' } })).toBe(0);
    expect(await positions()).toEqual(before);
  });

  it('points each problem at the piece and field that needs fixing', async () => {
    const cap = await productId('wool-cap');
    const post = (pieces: unknown[], name = 'Test Look Invalid') => admin.post('/api/admin/looks').send({ name, pieces });
    const fields = (res: { body: { error: { details: { fields: Record<string, string> } } } }) => res.body.error.details.fields;

    const twoTops = await post([{ newProduct: newProduct('Test Look A'), color: 'Cobalt', slot: 'top' }, { productId: cap, slot: 'top' }]);
    expect(twoTops.status).toBe(400);
    expect(fields(twoTops)['pieces.1.slot']).toContain('both the top');

    const { priceCents: _price, ...noPrice } = newProduct('Test Look B');
    const missingPrice = await post([{ newProduct: noPrice, color: 'Cobalt', slot: 'top' }, { productId: cap, slot: 'head' }]);
    expect(missingPrice.status).toBe(400);
    expect(fields(missingPrice)['pieces.0.newProduct.priceCents']).toBe('Set a price');

    const unknown = await post([{ productId: 'nope', slot: 'top' }, { productId: cap, slot: 'head' }]);
    expect(unknown.status).toBe(400);
    expect(fields(unknown)['pieces.0.productId']).toContain('no longer exists');

    const wrongColour = await post([{ productId: cap, color: 'Purple', slot: 'head' }, { newProduct: newProduct('Test Look C'), color: 'Cobalt', slot: 'top' }]);
    expect(wrongColour.status).toBe(400);
    expect(fields(wrongColour)['pieces.0.color']).toContain('Navy');

    const both = await post([{ productId: cap, newProduct: newProduct('Test Look D'), slot: 'head' }, { productId: await productId('linen-shirt'), slot: 'top' }]);
    expect(both.status).toBe(400);
    expect(fields(both)['pieces.0.productId']).toBeDefined();

    const onePiece = await post([{ productId: cap, slot: 'head' }]);
    expect(onePiece.status).toBe(400);
    expect(fields(onePiece).pieces).toContain('at least 2');

    const noName = await post([{ productId: cap, slot: 'head' }, { productId: await productId('linen-shirt'), slot: 'top' }], ' ');
    expect(fields(noName).name).toBe('Give the outfit a name');

    const takenSlug = await post([{ newProduct: newProduct('Test Look E', { slug: 'oxford-shirt' }), color: 'Cobalt', slot: 'top' }, { productId: cap, slot: 'head' }]);
    expect(takenSlug.status).toBe(409);
    expect(fields(takenSlug)['pieces.0.newProduct.slug']).toBeDefined();
    expect(takenSlug.body.error.details.suggestion).toMatch(/^oxford-shirt-\d+$/);

    expect(await prisma.product.count({ where: { name: { in: ['Test Look A', 'Test Look B', 'Test Look C', 'Test Look D', 'Test Look E'] } } })).toBe(0);
    expect(await prisma.look.count({ where: { name: 'Test Look Invalid' } })).toBe(0);
  });
});

describe('editing outfits', () => {
  it('renames, swaps pieces, hides, reorders and deletes', async () => {
    const look = await prisma.look.findFirstOrThrow({ where: { name: 'Test Look Weekend' } });
    const [tee, jean, cap] = await Promise.all([productId('test-look-tee'), productId('straight-jean'), productId('wool-cap')]);

    const renamed = await admin.patch(`/api/admin/looks/${look.id}`).send({ name: 'Test Look Weekend Edit', mood: 'Now with jeans.' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.look).toMatchObject({ name: 'Test Look Weekend Edit', mood: 'Now with jeans.' });
    expect((renamed.body.look as LookBody).pieces).toHaveLength(3);

    const swapped = await admin.patch(`/api/admin/looks/${look.id}`).send({
      pieces: [
        { productId: tee, color: 'Cobalt', slot: 'top' },
        { productId: jean, color: 'Black', slot: 'bottom' },
        { productId: cap, color: 'Black', slot: 'head' },
        {
          newProduct: newProduct('Test Look Bag', { art: 'tote', categoryId: category.bags, variants: [{ color: 'Natural', colorHex: '#E6DCC6', size: 'One Size', stock: 2 }] }),
          color: 'Natural',
          slot: 'carry',
        },
      ],
    });
    expect(swapped.status).toBe(200);
    expect((swapped.body.look as LookBody).pieces.map((p) => [p.slot, p.product.slug, p.color])).toEqual([
      ['top', 'test-look-tee', 'Cobalt'],
      ['bottom', 'straight-jean', 'Black'],
      ['head', 'wool-cap', 'Black'],
      ['carry', 'test-look-bag', 'Natural'],
    ]);
    expect(swapped.body.created).toHaveLength(1);
    // The short left the outfit but stays in the shop.
    expect(await prisma.product.findUnique({ where: { slug: 'test-look-short' } })).not.toBeNull();

    const hidden = await admin.patch(`/api/admin/looks/${look.id}`).send({ active: false });
    expect(hidden.body.look).toMatchObject({ active: false, live: false });
    expect((await publicLooks()).map((l) => l.id)).not.toContain(look.id);
    expect((await admin.patch(`/api/admin/looks/${look.id}`).send({ active: true })).body.look.live).toBe(true);

    // Move it to the end of the home page.
    const ids = ((await admin.get('/api/admin/looks')).body.looks as LookBody[]).map((l) => l.id);
    const order = [...ids.filter((x) => x !== look.id), look.id];
    const reordered = await admin.post('/api/admin/looks/reorder').send({ ids: order });
    expect(reordered.status).toBe(200);
    expect(((await admin.get('/api/admin/looks')).body.looks as LookBody[]).map((l) => l.id)).toEqual(order);
    expect((await publicLooks()).at(-1)!.id).toBe(look.id);
    expect((await admin.post('/api/admin/looks/reorder').send({ ids: ['nope'] })).status).toBe(404);
    expect((await admin.post('/api/admin/looks/reorder').send({ ids: [look.id, look.id] })).status).toBe(400);

    // Deleting the outfit keeps its products.
    expect((await admin.delete(`/api/admin/looks/${look.id}`)).status).toBe(200);
    expect((await admin.get(`/api/admin/looks/${look.id}`)).status).toBe(404);
    expect((await admin.patch(`/api/admin/looks/${look.id}`).send({ active: true })).status).toBe(404);
    expect((await admin.delete(`/api/admin/looks/${look.id}`)).status).toBe(404);
    expect(await prisma.product.count({ where: { slug: { in: ['test-look-tee', 'test-look-short', 'test-look-bag'] } } })).toBe(3);

    const actions = (await prisma.auditLog.findMany({ where: { entityType: 'Look' }, select: { action: true } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['look.created', 'look.updated', 'look.reordered', 'look.deleted']));
  });

  it('has a place for a jacket over the top, socks and the other small pieces', async () => {
    const res = await admin.post('/api/admin/looks').send({
      name: 'Test Look Layers',
      pieces: [
        { productId: await productId('linen-shirt'), slot: 'top' },
        { productId: await productId('trench-coat'), slot: 'outer' },
        { newProduct: newProduct('Test Look Socks', { art: 'sneaker' }), color: 'Cobalt', slot: 'socks' },
      ],
    });
    expect(res.status).toBe(201);
    expect((res.body.look as LookBody).pieces.map((p) => p.slot)).toEqual(['top', 'outer', 'socks']);
    const dup = await admin.post('/api/admin/looks').send({
      name: 'Test Look Two Jackets',
      pieces: [
        { productId: await productId('trench-coat'), slot: 'outer' },
        { productId: await productId('wool-overcoat'), slot: 'outer' },
      ],
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error.details.fields['pieces.1.slot']).toContain('both the jacket');
  });
});

describe('AI outfit names', () => {
  afterEach(() => setLookNamerForTests(null));
  const pieces = [
    { name: 'Linen Shirt', color: 'Sky', slot: 'top' },
    { name: 'Crew Socks', color: 'White', slot: 'socks' },
  ];

  it('is off without an AI key, and only for people who edit the catalogue', async () => {
    const off = await admin.post('/api/admin/ai/look-name').send({ pieces });
    expect(off.status).toBe(503);
    expect(off.body.error.code).toBe('AI_DISABLED');
    setLookNamerForTests(async () => ({ suggestions: [] }));
    expect((await customer.post('/api/admin/ai/look-name').send({ pieces })).status).toBe(403);
  });

  it('suggests up to three new names, in the language asked for', async () => {
    let received: LookNameInput | null = null;
    setLookNamerForTests(async (input) => {
      received = input;
      return {
        suggestions: [
          { name: '"Studio Day"', mood: 'Already used by a seeded outfit.' },
          { name: 'Morning Ferry', mood: 'Linen shirt and white socks for the river breeze.' },
          { name: 'morning ferry', mood: 'The same idea again.' },
          { name: 'Temple Walk.', mood: '“Light layers for a long, slow walk.”' },
          { name: 'Night Market', mood: 'Easy pieces for warm evenings out.' },
          { name: 'One Too Many', mood: 'Only three are kept.' },
        ],
      };
    });
    const res = await admin.post('/api/admin/ai/look-name').send({ pieces, language: 'km', current: ' ferry ' });
    expect(res.status).toBe(200);
    expect(res.body.suggestions).toEqual([
      { name: 'Morning Ferry', mood: 'Linen shirt and white socks for the river breeze.' },
      { name: 'Temple Walk', mood: 'Light layers for a long, slow walk.' },
      { name: 'Night Market', mood: 'Easy pieces for warm evenings out.' },
    ]);
    expect(received!).toMatchObject({ language: 'km', current: 'ferry' });
    expect(received!.taken).toContain('Studio Day');
    expect(received!.pieces[1]).toMatchObject({ name: 'Crew Socks', slot: 'socks' });

    const bad = await admin.post('/api/admin/ai/look-name').send({ pieces: [{ name: 'Mystery', slot: 'tail' }] });
    expect(bad.status).toBe(400);
    expect((await admin.post('/api/admin/ai/look-name').send({ pieces: [] })).status).toBe(400);
  });
});
