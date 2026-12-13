import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { setDraftGeneratorForTests, type DraftInput } from '../src/modules/ai/draft.js';
import { setSegmenterForTests } from '../src/lib/cutout.js';
import { browser, STRONG_PASSWORD, placeOrder } from './helpers.js';

const app = createApp();
const shipping = { fullName: 'Photo Buyer', line1: '1 Test Street', city: 'Bangkok', postalCode: '10110', country: 'Thailand' };

let admin: ReturnType<typeof request.agent>;
let customer: ReturnType<typeof request.agent>;

const png = (background: string, width = 60, height = 75) =>
  sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();

/** A blue square on a transparent canvas, like a cut-out product photo. */
const cutout = async () => {
  const square = await sharp({ create: { width: 30, height: 30, channels: 4, background: '#2F5BD3' } }).png().toBuffer();
  return sharp({ create: { width: 80, height: 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: square, left: 25, top: 25 }])
    .png()
    .toBuffer();
};

async function uploadOne(buffer: Buffer, filename = 'photo.png') {
  const res = await admin.post('/api/admin/uploads').attach('files', buffer, { filename, contentType: 'image/png' });
  expect(res.status).toBe(201);
  return res.body.assets[0] as { id: string; url: string; width: number; height: number; blurDataUrl: string; transparent: boolean; suggestedColor: { name: string; hex: string } };
}

async function createPhotoProduct(slug: string, images: { assetId: string; color?: string }[]) {
  const cat = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
  const res = await admin.post('/api/admin/products').send({
    name: 'Test Photo Tee', slug, description: 'A product with real photos for the test suite.', priceCents: 4200, categoryId: cat.id, art: 'tee',
    variants: [{ color: 'Cobalt', colorHex: '#2F5BD3', size: 'M', stock: 6 }, { color: 'White', colorHex: '#FFFFFF', size: 'M', stock: 0 }],
    images,
  });
  expect(res.status).toBe(201);
  return res.body.product;
}

beforeAll(async () => {
  admin = browser(app);
  await admin.post('/api/auth/login').send({ email: 'admin@krama.shop', password: 'Admin123!' });
  customer = browser(app);
  await customer.post('/api/auth/register').send({ name: 'Photo Customer', email: `photo${Date.now()}@test.dev`, password: STRONG_PASSWORD });
});

afterAll(async () => {
  setDraftGeneratorForTests(null);
  await prisma.product.deleteMany({ where: { slug: { startsWith: 'test-photo' } } });
  await prisma.$disconnect();
});

describe('admin permissions', () => {
  it('rejects guests and customers on every new admin endpoint', async () => {
    const endpoints = ['/api/admin/products', '/api/admin/orders', '/api/admin/customers', '/api/admin/inventory', '/api/admin/ai/status'];
    for (const url of endpoints) {
      expect((await request(app).get(url)).status).toBe(401);
      expect((await customer.get(url)).status).toBe(403);
    }
    const upload = await customer.post('/api/admin/uploads').attach('files', await png('#000000'), 'x.png');
    expect(upload.status).toBe(403);
  });
});

describe('background removal', () => {
  /** Fake model: everything cobalt-ish is product, the rest is backdrop (soft 50% edge ring for the blend maths). */
  const fakeSegmenter = async (rgb: Buffer, w: number, h: number) => {
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) mask[i] = rgb[i * 3 + 2]! > 150 && rgb[i * 3]! < 120 ? 255 : 0;
    return mask;
  };
  afterAll(() => setSegmenterForTests(null));

  it('turns a photo on a white backdrop into a cropped, transparent cut-out', async () => {
    setSegmenterForTests(fakeSegmenter);
    const garment = await sharp({ create: { width: 40, height: 50, channels: 3, background: '#2F5BD3' } }).png().toBuffer();
    const photo = await sharp({ create: { width: 200, height: 160, channels: 3, background: '#FFFFFF' } })
      .composite([{ input: garment, left: 80, top: 55 }])
      .png()
      .toBuffer();
    const source = await uploadOne(photo, 'shirt.png');
    expect(source.transparent).toBe(false);

    const res = await admin.post(`/api/admin/uploads/${source.id}/cutout`);
    expect(res.status).toBe(201);
    expect(res.body.sourceId).toBe(source.id);
    const { asset } = res.body;
    expect(asset.id).not.toBe(source.id);
    expect(asset.transparent).toBe(true);
    // Cropped to the garment (40×50) plus 4% padding on each side.
    expect(asset).toMatchObject({ width: 44, height: 54 });
    expect(asset.suggestedColor.name).toBe('Cobalt');
    // The original is kept, so the editor can switch back.
    expect(await prisma.mediaAsset.findUnique({ where: { id: source.id } })).not.toBeNull();

    // Already transparent: returned as it is.
    const again = await admin.post(`/api/admin/uploads/${asset.id}/cutout`);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ unchanged: true, asset: { id: asset.id } });
  });

  it('fills small holes the model leaves (a white neck label) and keeps the original for redo', async () => {
    setSegmenterForTests(fakeSegmenter);
    // A cobalt garment with a small white "label" inside it: the fake model calls the label background.
    const label = await sharp({ create: { width: 6, height: 4, channels: 3, background: '#FFFFFF' } }).png().toBuffer();
    const garment = await sharp({ create: { width: 60, height: 70, channels: 3, background: '#2F5BD3' } })
      .composite([{ input: label, left: 27, top: 8 }])
      .png()
      .toBuffer();
    const photo = await sharp({ create: { width: 160, height: 160, channels: 3, background: '#FFFFFF' } })
      .composite([{ input: garment, left: 50, top: 45 }])
      .png()
      .toBuffer();
    const source = await uploadOne(photo, 'jacket.png');
    const res = await admin.post(`/api/admin/uploads/${source.id}/cutout`);
    expect(res.status).toBe(201);
    const cut = res.body.asset;
    expect(cut.sourceId).toBe(source.id);

    // The label area is solid in the cut-out, not see-through.
    const stored = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: cut.id } });
    const file = await request(app).get(`/api/uploads/${stored.key}.webp`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    const { data, info } = await sharp(file.body as Buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pad = Math.round(70 * 0.04);
    const at = (x: number, y: number) => data[((pad + y) * info.width + pad + x) * 4 + 3]!;
    expect(at(30, 10)).toBe(255);

    // Redo makes a fresh cut-out from the same original.
    const redo = await admin.post(`/api/admin/uploads/${cut.id}/cutout`).send({ redo: true });
    expect(redo.status).toBe(201);
    expect(redo.body.asset.id).not.toBe(cut.id);
    expect(redo.body.asset.sourceId).toBe(source.id);

    // While a product uses the cut-out, its original isn't deleted (so it can be redone later).
    const product = await createPhotoProduct('test-photo-cutout-source', [{ assetId: cut.id }]);
    expect(product.images).toHaveLength(1);
    expect((await admin.delete(`/api/admin/uploads/${source.id}`)).body).toEqual({ kept: true });
  });

  it('separates a flat-lay with multiple products into one transparent asset per item', async () => {
    setSegmenterForTests(fakeSegmenter);
    const shirt = await sharp({ create: { width: 42, height: 48, channels: 3, background: '#2F5BD3' } }).png().toBuffer();
    const trousers = await sharp({ create: { width: 38, height: 62, channels: 3, background: '#2F5BD3' } }).png().toBuffer();
    const shoes = await sharp({ create: { width: 34, height: 18, channels: 3, background: '#2F5BD3' } }).png().toBuffer();
    const photo = await sharp({ create: { width: 180, height: 220, channels: 3, background: '#FFFFFF' } })
      .composite([{ input: shirt, left: 30, top: 12 }, { input: trousers, left: 90, top: 82 }, { input: shoes, left: 42, top: 178 }])
      .png().toBuffer();
    const source = await uploadOne(photo, 'flat-lay.png');
    const res = await admin.post(`/api/admin/uploads/${source.id}/split-items`);
    expect(res.status).toBe(201);
    expect(res.body.assets).toHaveLength(3);
    expect(res.body.assets.every((asset: { transparent: boolean; sourceId: string }) => asset.transparent && asset.sourceId === source.id)).toBe(true);
  });

  it('repairs patches the model tears out of a garment on a plain backdrop, but leaves props out', async () => {
    // A cobalt garment on white, plus a red "badge" in the far corner. The fake model misses a patch at the
    // garment's left edge (as a real model can on plaid) and, correctly, ignores the badge.
    const garment = await sharp({ create: { width: 60, height: 70, channels: 3, background: '#2F5BD3' } }).png().toBuffer();
    const badge = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#B83A30' } }).png().toBuffer();
    const photo = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#FFFFFF' } })
      .composite([{ input: garment, left: 60, top: 60 }, { input: badge, left: 180, top: 2 }])
      .png()
      .toBuffer();
    setSegmenterForTests(async (rgb, w, h) => {
      const mask = await fakeSegmenter(rgb, w, h);
      // Tear: an 8×14 bite out of the garment's left edge.
      for (let y = 90; y < 104; y++) for (let x = 60; x < 68; x++) mask[y * w + x] = 0;
      return mask;
    });
    const source = await uploadOne(photo, 'torn.png');
    const res = await admin.post(`/api/admin/uploads/${source.id}/cutout`);
    expect(res.status).toBe(201);
    // Cropped to the garment only (the badge is gone): 60×70 plus 4% padding.
    expect(res.body.asset).toMatchObject({ width: 66, height: 76 });
    const stored = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: res.body.asset.id } });
    const file = await request(app).get(`/api/uploads/${stored.key}.webp`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    const { data, info } = await sharp(file.body as Buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    // The torn patch (garment x 2-5, y 32-42) is solid again.
    const pad = 3;
    expect(data[((pad + 36) * info.width + pad + 4) * 4 + 3]).toBe(255);
  });

  it('says so when it cannot find a product', async () => {
    setSegmenterForTests(async (_rgb, w, h) => new Uint8Array(w * h));
    const source = await uploadOne(await png('#FFFFFF', 120, 120));
    const res = await admin.post(`/api/admin/uploads/${source.id}/cutout`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CUTOUT_EMPTY');
  });

  it('is only for people who can edit products', async () => {
    setSegmenterForTests(fakeSegmenter);
    const source = await uploadOne(await png('#2F5BD3'));
    expect((await customer.post(`/api/admin/uploads/${source.id}/cutout`)).status).toBe(403);
    expect((await request(app).post(`/api/admin/uploads/${source.id}/cutout`)).status).toBe(401);
    expect((await admin.get('/api/admin/ai/status')).body.cutout).toMatchObject({ enabled: true, ready: true });
  });
});

describe('photo uploads', () => {
  it('converts uploads to WebP sizes with a blur placeholder and colour guess', async () => {
    const asset = await uploadOne(await png('#2F5BD3'));
    expect(asset.url).toMatch(/^\/api\/uploads\/[a-f0-9]{24}\.webp$/);
    expect(asset).toMatchObject({ width: 60, height: 75, transparent: false });
    expect(asset.blurDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(asset.suggestedColor.name).toBe('Cobalt');

    const file = await request(app).get(asset.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/webp');
    expect(file.headers['cache-control']).toContain('immutable');
    expect((await request(app).get(asset.url.replace('.webp', '.w320.webp'))).status).toBe(200);
  });

  it('reads the colour of the product, not the white backdrop around it', async () => {
    const garment = await sharp({ create: { width: 36, height: 48, channels: 3, background: '#2F5BD3' } }).png().toBuffer();
    const photo = await sharp({ create: { width: 80, height: 100, channels: 3, background: '#FFFFFF' } })
      .composite([{ input: garment, left: 22, top: 26 }])
      .png()
      .toBuffer();
    const asset = await uploadOne(photo);
    expect(asset.suggestedColor.name).toBe('Cobalt');
  });

  it('detects cut-out photos with transparent backgrounds', async () => {
    const asset = await uploadOne(await cutout());
    expect(asset.transparent).toBe(true);
    expect(asset.suggestedColor.name).toBe('Cobalt');
  });

  it('rejects files that are not images', async () => {
    const res = await admin.post('/api/admin/uploads').attach('files', Buffer.from('<svg onload="alert(1)"/>'), { filename: 'x.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    const none = await admin.post('/api/admin/uploads');
    expect(none.status).toBe(400);
  });

  it('deletes unused uploads but keeps ones a product uses', async () => {
    const unused = await uploadOne(await png('#B83A30'));
    expect((await admin.delete(`/api/admin/uploads/${unused.id}`)).body.deleted).toBe(true);
    expect((await request(app).get(unused.url)).status).toBe(404);

    const used = await uploadOne(await png('#243A5E'));
    await createPhotoProduct('test-photo-kept', [{ assetId: used.id }]);
    expect((await admin.delete(`/api/admin/uploads/${used.id}`)).body.kept).toBe(true);
  });
});

describe('products with photos', () => {
  it('saves ordered, colour-tagged photos and shows them in the store', async () => {
    const blue = await uploadOne(await png('#2F5BD3'));
    const white = await uploadOne(await png('#F4F2EE'));
    const product = await createPhotoProduct('test-photo-tee', [{ assetId: blue.id, color: 'Cobalt' }, { assetId: white.id, color: 'White' }]);
    expect(product.images.map((i: { color: string }) => i.color)).toEqual(['Cobalt', 'White']);
    expect(product.images[0]).toMatchObject({ url: blue.url, width: 60, height: 75, transparent: false });
    expect(product.images[0].alt).toBe('Test Photo Tee in Cobalt');

    const pub = await request(app).get('/api/products/test-photo-tee');
    expect(pub.body.product.images).toHaveLength(2);

    // Reorder, then remove all photos.
    const reordered = await admin.patch(`/api/admin/products/${product.id}`).send({ images: [{ assetId: white.id }, { assetId: blue.id, color: 'Cobalt' }] });
    expect(reordered.body.product.images.map((i: { url: string }) => i.url)).toEqual([white.url, blue.url]);
    const cleared = await admin.patch(`/api/admin/products/${product.id}`).send({ images: [] });
    expect(cleared.body.product.images).toHaveLength(0);
  });

  it('rejects photos that do not exist', async () => {
    const product = await prisma.product.findUniqueOrThrow({ where: { slug: 'test-photo-tee' } });
    const res = await admin.patch(`/api/admin/products/${product.id}`).send({ images: [{ assetId: 'missing-asset' }] });
    expect(res.status).toBe(400);
  });

  it('snapshots the photo of the purchased colour on the order', async () => {
    const blue = await uploadOne(await png('#2F5BD3'));
    const product = await createPhotoProduct('test-photo-order', [{ assetId: blue.id, color: 'Cobalt' }]);
    const variant = product.variants.find((v: { color: string }) => v.color === 'Cobalt');
    const { order } = await placeOrder(request(app), { email: 'photo@test.dev', shipping, items: [{ variantId: variant.id, quantity: 1 }] });
    expect(order.items[0].imageUrl).toBe(blue.url);
  });
});

describe('AI product drafts', () => {
  it('reports when AI is off and refuses drafts', async () => {
    expect((await admin.get('/api/admin/ai/status')).body.enabled).toBe(false);
    const asset = await uploadOne(await png('#2F5BD3'));
    const res = await admin.post('/api/admin/ai/product-draft').send({ assetIds: [asset.id] });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AI_DISABLED');
  });

  it('turns the model output into an editable draft', async () => {
    let received: DraftInput | null = null;
    setDraftGeneratorForTests(async (input) => {
      received = input;
      return {
        name: 'Cobalt Overshirt', description: 'A boxy overshirt in brushed cotton.', categorySlug: 'outerwear', art: 'jacket', material: 'Brushed cotton',
        details: ['Boxy fit', 'Two chest pockets'], sizeSystem: 'apparel', slot: 'outer',
        colors: [{ name: 'Cobalt', hex: '2f5bd3' }, { name: 'cobalt', hex: '#000000' }, { name: 'Ecru', hex: 'not-a-hex' }],
        images: [{ index: 0, color: 'Cobalt', alt: 'Front view' }, { index: 1, color: 'Unknown colour', alt: 'Back view' }],
        notes: 'Material is a guess.',
      };
    });
    const a = await uploadOne(await png('#2F5BD3'));
    const b = await uploadOne(await png('#E8DFCB'));
    const res = await admin.post('/api/admin/ai/product-draft').send({ assetIds: [a.id, b.id], hint: 'autumn drop' });
    expect(res.status).toBe(200);
    expect(received!.images).toHaveLength(2);
    expect(received!.hint).toBe('autumn drop');
    expect(received!.categories.map((c) => c.slug)).toContain('outerwear');
    // The model learns the store's voice and colour names from its own saved listings.
    expect(received!.examples!.length).toBeGreaterThan(0);
    expect(received!.examples!.every((e) => e.description.length <= 200)).toBe(true);
    expect(received!.palette!.map((c) => c.name)).toContain('Navy');

    const outerwear = await prisma.category.findFirstOrThrow({ where: { slug: 'outerwear' } });
    const { draft } = res.body;
    // Names say what the item is; the colour lives in the colours list.
    expect(draft).toMatchObject({ name: 'Overshirt', slug: 'overshirt', categoryId: outerwear.id, art: 'jacket', slot: 'outer', sizes: ['XS', 'S', 'M', 'L', 'XL'] });
    // Duplicate names are dropped, hexes are normalised, unknown image colours become untagged.
    expect(draft.colors).toEqual([{ name: 'Cobalt', hex: '#2F5BD3' }, { name: 'Ecru', hex: expect.stringMatching(/^#[0-9A-F]{6}$/) }]);
    expect(draft.images).toEqual([{ assetId: a.id, color: 'Cobalt', alt: 'Front view' }, { assetId: b.id, color: null, alt: 'Back view' }]);
    expect(draft).not.toHaveProperty('priceCents');
    expect((await admin.get('/api/admin/ai/status')).body.enabled).toBe(true);
  });

  it('keeps drafts short and reuses the store colour names', async () => {
    setDraftGeneratorForTests(async () => ({
      name: 'Navy blue Oxford Shirt',
      description:
        'This is a wonderfully versatile button-down shirt crafted from durable cotton oxford cloth with a classic button-down collar and a single chest pocket that works for the office and the weekend alike. It is a wardrobe staple. You will love it.',
      categorySlug: 'tops', art: 'shirt', material: '  Cotton   oxford  ',
      details: ['Button-down collar.', '- Single chest pocket', 'Button-down collar', 'Curved hem', 'Box pleat at the back', 'Locker loop'],
      sizeSystem: 'apparel',
      slot: 'top',
      colors: [{ name: 'navy blue', hex: '#1F2A44' }],
      images: [{ index: 0, color: 'navy blue', alt: 'Front view of the shirt' }],
      notes: '',
    }));
    const a = await uploadOne(await png('#1F2A44'));
    const res = await admin.post('/api/admin/ai/product-draft').send({ assetIds: [a.id] });
    expect(res.status).toBe(200);
    const { draft } = res.body;
    expect(draft.name).toBe('Oxford Shirt');
    expect(draft.colors).toEqual([{ name: 'Navy', hex: '#1F2A44' }]);
    expect(draft.images[0].color).toBe('Navy');
    expect(draft.description.length).toBeLessThanOrEqual(180);
    expect(draft.description).toMatch(/^This is a wonderfully versatile button-down shirt/);
    expect(draft.description).not.toMatch(/You will love it/);
    expect(draft.material).toBe('Cotton oxford');
    expect(draft.details).toEqual(['Button-down collar', 'Single chest pocket', 'Curved hem', 'Box pleat at the back']);
  });

  it('explains missing product fields in plain words', async () => {
    const tops = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    const res = await admin.post('/api/admin/products').send({
      name: 'test', slug: 'test-plain-errors', description: 'short', priceCents: 1000, categoryId: tops.id, art: 'tee',
      variants: [{ color: 'Navy', colorHex: '#243A5E', size: '', stock: 1 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).not.toMatch(/Too small|expected string/);
    expect(res.body.error.details.fields.description).toBe('Write a short description (at least 10 characters)');
    expect(res.body.error.details.fields['variants.0.size']).toBe('Size is required (row 1)');
  });

  it('validates the photo list', async () => {
    expect((await admin.post('/api/admin/ai/product-draft').send({ assetIds: [] })).status).toBe(400);
    expect((await admin.post('/api/admin/ai/product-draft').send({ assetIds: ['nope'] })).status).toBe(400);
  });

  const fakeDraft = (name: string, categorySlug: string, colors: { name: string; hex: string }[]) => ({
    name, description: 'A drafted product for the duplicate checks.', categorySlug, art: 'shirt' as const, material: '', details: ['Button-down collar'],
    sizeSystem: 'apparel' as const, slot: 'top' as const, colors, images: [{ index: 0, color: colors[0]!.name, alt: 'Front' }], notes: '',
  });

  it('gives the draft a free slug, spots the existing product and adds a price guide', async () => {
    let received: DraftInput | null = null;
    setDraftGeneratorForTests(async (input) => {
      received = input;
      return fakeDraft('Oxford Shirt', 'tops', [{ name: 'Navy', hex: '#1F2A44' }]);
    });
    const photo = await uploadOne(await png('#1F2A44'));
    const res = await admin.post('/api/admin/ai/product-draft').send({ assetIds: [photo.id] });
    expect(res.status).toBe(200);
    const { draft } = res.body;

    // "oxford-shirt" is taken by the seeded product, so the colour is added to the slug.
    expect(draft.slug).toBe('oxford-shirt-navy');
    expect(received!.existingProducts).toContainEqual({ name: 'Oxford Shirt', categorySlug: 'tops' });

    expect(draft.similar[0]).toMatchObject({ name: 'Oxford Shirt', slug: 'oxford-shirt', sameCategory: true, newColors: [{ name: 'Navy', hex: '#1F2A44' }] });
    expect(draft.similar[0].colors.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining(['Sky Blue', 'White', 'Pink']));
    expect(draft.similar[0]).not.toHaveProperty('score');
    // Other shirts aren't flagged just for sharing the word "shirt".
    expect(draft.similar.map((s: { name: string }) => s.name)).not.toContain('Linen Shirt');

    const tops = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    const prices = (await prisma.product.findMany({ where: { categoryId: tops.id, active: true }, select: { priceCents: true } })).map((p) => p.priceCents);
    expect(draft.priceGuide).toMatchObject({ categoryId: tops.id, categoryName: tops.name, count: prices.length, minCents: Math.min(...prices), maxCents: Math.max(...prices) });
    expect(draft.priceGuide.medianCents).toBeGreaterThanOrEqual(Math.min(...prices));
    expect(draft.priceGuide.medianCents).toBeLessThanOrEqual(Math.max(...prices));
    expect(draft).not.toHaveProperty('priceCents');
  });

  it('numbers the slug when the name and name + colour are both taken', async () => {
    const tops = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    for (const slug of ['test-photo-dup', 'test-photo-dup-navy']) {
      const res = await admin.post('/api/admin/products').send({
        name: 'Test Photo Dup', slug, description: 'A product that blocks a slug.', priceCents: 3000, categoryId: tops.id, art: 'shirt',
        variants: [{ color: 'White', colorHex: '#FFFFFF', size: 'M', stock: 1 }],
      });
      expect(res.status).toBe(201);
    }
    setDraftGeneratorForTests(async () => fakeDraft('Test Photo Dup', 'tops', [{ name: 'Navy', hex: '#1F2A44' }]));
    const photo = await uploadOne(await png('#1F2A44'));
    const { draft } = (await admin.post('/api/admin/ai/product-draft').send({ assetIds: [photo.id] })).body;
    expect(draft.slug).toBe('test-photo-dup-2');
    expect(draft.similar.map((s: { slug: string }) => s.slug)).toEqual(expect.arrayContaining(['test-photo-dup', 'test-photo-dup-navy']));
  });
});

describe('duplicate-safe product saves', () => {
  it('refuses a slug another product uses and suggests a free one', async () => {
    const tops = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    const product = {
      name: 'Oxford Shirt', slug: 'oxford-shirt', description: 'Same name as the seeded shirt.', priceCents: 6800, categoryId: tops.id, art: 'shirt',
      variants: [{ color: 'Navy', colorHex: '#1F2A44', size: 'M', stock: 3 }],
    };
    const res = await admin.post('/api/admin/products').send(product);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLUG_TAKEN');
    expect(res.body.error.message).toContain('Oxford Shirt');
    expect(res.body.error.details.fields.slug).toBe('Another product already uses this URL');
    expect(res.body.error.details.suggestion).toBe('oxford-shirt-2');
    expect(await prisma.product.count({ where: { slug: 'oxford-shirt' } })).toBe(1);

    // Renaming onto a taken slug is refused too; keeping your own slug is fine.
    const dup = await prisma.product.findUniqueOrThrow({ where: { slug: 'test-photo-dup' } });
    const patch = await admin.patch(`/api/admin/products/${dup.id}`).send({ slug: 'oxford-shirt' });
    expect(patch.status).toBe(409);
    expect(patch.body.error.details.fields.slug).toBeDefined();
    expect((await admin.patch(`/api/admin/products/${dup.id}`).send({ slug: 'test-photo-dup', name: 'Test Photo Dup' })).status).toBe(200);
  });

  it('rejects the same colour and size twice', async () => {
    const tops = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    const res = await admin.post('/api/admin/products').send({
      name: 'Test Photo Twice', slug: 'test-photo-twice', description: 'Two identical variant rows.', priceCents: 3000, categoryId: tops.id, art: 'tee',
      variants: [{ color: 'Navy', colorHex: '#1F2A44', size: 'M', stock: 1 }, { color: 'navy', colorHex: '#1F2A44', size: 'M', stock: 2 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields.variants).toContain('listed twice');
  });

  it('keeps SKUs unique when a new product reuses a renamed product’s old slug', async () => {
    const first = await createPhotoProduct('test-photo-sku', []);
    expect((await admin.patch(`/api/admin/products/${first.id}`).send({ slug: 'test-photo-sku-old' })).status).toBe(200);
    const second = await createPhotoProduct('test-photo-sku', []);
    const skus = await prisma.productVariant.findMany({ where: { productId: { in: [first.id, second.id] } }, select: { sku: true } });
    expect(new Set(skus.map((s) => s.sku)).size).toBe(4);
    expect(skus.map((s) => s.sku)).toContain('TEST-PHOTO-SKU-COBALT-M-2');
  });

  it('explains other duplicate values by field instead of a vague error', async () => {
    const res = await admin.post('/api/admin/categories').send({ name: 'Tops again', slug: 'tops' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Another item already uses this URL');
    expect(res.body.error.details.fields.slug).toBeDefined();
    expect(JSON.stringify(res.body)).not.toMatch(/prisma|constraint|Category_slug/i);
  });
});

describe('adding colourways to an existing product', () => {
  it('adds new colours across existing sizes with stock 0 and appends tagged photos', async () => {
    const blue = await uploadOne(await png('#2F5BD3'));
    const tops = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    const created = await admin.post('/api/admin/products').send({
      name: 'Test Photo Colorway', slug: 'test-photo-colorway', description: 'Gets new colours from an AI draft.', priceCents: 5200, categoryId: tops.id, art: 'shirt',
      variants: [{ color: 'Cobalt', colorHex: '#2F5BD3', size: 'M', stock: 5 }, { color: 'Cobalt', colorHex: '#2F5BD3', size: 'L', stock: 4 }],
      images: [{ assetId: blue.id, color: 'Cobalt' }],
    });
    const pid = created.body.product.id as string;
    const navy = await uploadOne(await png('#1F2A44'));
    const red = await uploadOne(await png('#B83A30'));

    const res = await admin.post(`/api/admin/products/${pid}/colorways`).send({
      assetIds: [navy.id, red.id],
      colors: [{ name: 'Navy', hex: '#1f2a44' }, { name: 'cobalt', hex: '#2F5BD3' }, { name: 'Red', hex: '#B83A30' }],
      imageColors: ['Navy', 'Red'],
      alts: ['Navy front', null],
    });
    expect(res.status).toBe(201);
    // "cobalt" matches the existing Cobalt (case-insensitive), so only Navy and Red are new.
    expect(res.body.added).toEqual({ colors: ['Navy', 'Red'], variants: 4, photos: 2 });
    const variants = res.body.product.variants as { color: string; colorHex: string; size: string; stock: number }[];
    expect(variants).toHaveLength(6);
    expect(variants.filter((v) => v.color === 'Navy').map((v) => [v.size, v.stock, v.colorHex])).toEqual([['M', 0, '#1F2A44'], ['L', 0, '#1F2A44']]);
    expect(variants.filter((v) => v.color === 'Cobalt').map((v) => v.stock)).toEqual([5, 4]);
    // Existing photo stays first; new ones are appended and tagged.
    const images = res.body.product.images as { url: string; color: string; alt: string }[];
    expect(images.map((i) => [i.url, i.color])).toEqual([[blue.url, 'Cobalt'], [navy.url, 'Navy'], [red.url, 'Red']]);
    expect(images[1]!.alt).toBe('Navy front');
    expect(images[2]!.alt).toBe('Test Photo Colorway in Red');

    const log = await prisma.auditLog.findFirst({ where: { entityId: pid, action: 'product.updated' }, orderBy: { createdAt: 'desc' } });
    expect(log?.summary).toContain('added Navy, Red');

    // Sending the same photos again adds nothing new.
    const again = await admin.post(`/api/admin/products/${pid}/colorways`).send({ assetIds: [navy.id], colors: [{ name: 'Navy', hex: '#1F2A44' }] });
    expect(again.body.added).toEqual({ colors: [], variants: 0, photos: 0 });
  });

  it('needs products:write and real photos', async () => {
    const product = await prisma.product.findUniqueOrThrow({ where: { slug: 'test-photo-colorway' } });
    const photo = await uploadOne(await png('#3F7A4F'));
    const payload = { assetIds: [photo.id], colors: [{ name: 'Green', hex: '#3F7A4F' }] };
    const staff = browser(app);
    await staff.post('/api/auth/login').send({ email: 'staff@krama.shop', password: 'Staff1234!' });
    expect((await staff.post(`/api/admin/products/${product.id}/colorways`).send(payload)).status).toBe(403);
    expect((await customer.post(`/api/admin/products/${product.id}/colorways`).send(payload)).status).toBe(403);
    expect((await request(app).post(`/api/admin/products/${product.id}/colorways`).send(payload)).status).toBe(401);
    expect((await admin.post(`/api/admin/products/${product.id}/colorways`).send({ ...payload, assetIds: ['missing-asset'] })).status).toBe(400);
    expect((await admin.post(`/api/admin/products/${product.id}/colorways`).send({ ...payload, colors: [] })).status).toBe(400);
    expect((await admin.post('/api/admin/products/nope/colorways').send(payload)).status).toBe(404);
    expect(await prisma.productVariant.count({ where: { productId: product.id, color: 'Green' } })).toBe(0);
  });
});

describe('admin tables', () => {
  it('paginates, searches, filters and sorts products', async () => {
    const page = await admin.get('/api/admin/products?limit=5&page=2&sort=name&dir=asc');
    expect(page.status).toBe(200);
    expect(page.body.products).toHaveLength(5);
    expect(page.body.pagination).toMatchObject({ page: 2, limit: 5 });
    const names = page.body.products.map((p: { name: string }) => p.name);
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);

    const byPrice = await admin.get('/api/admin/products?sort=price&dir=asc&limit=50');
    const prices = byPrice.body.products.map((p: { priceCents: number }) => p.priceCents);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));

    const byStock = await admin.get('/api/admin/products?sort=stock&dir=desc&limit=10');
    const stocks = byStock.body.products.map((p: { totalStock: number }) => p.totalStock);
    expect(stocks).toHaveLength(10);
    expect(stocks).toEqual([...stocks].sort((a, b) => b - a));

    const search = await admin.get('/api/admin/products?q=linen');
    expect(search.body.products.every((p: { name: string }) => /linen/i.test(p.name))).toBe(true);
    const shoes = await prisma.category.findFirstOrThrow({ where: { slug: 'shoes' } });
    const cat = await admin.get(`/api/admin/products?category=${shoes.id}`);
    expect(cat.body.pagination.total).toBe(5);
    expect(page.body.counts.all).toBe(page.body.counts.active + page.body.counts.archived);
    expect((await admin.get('/api/admin/products?sort=bogus')).status).toBe(400);
  });

  it('runs bulk product actions, archiving instead of deleting ordered products', async () => {
    const [a, b] = await prisma.product.findMany({ where: { slug: { in: ['ringer-tee', 'oxford-shirt'] } } });
    const archived = await admin.post('/api/admin/products/bulk').send({ ids: [a!.id, b!.id], action: 'archive' });
    expect(archived.body.updated).toBe(2);
    expect((await admin.get('/api/admin/products?status=archived')).body.products.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([a!.id, b!.id]));
    await admin.post('/api/admin/products/bulk').send({ ids: [a!.id, b!.id], action: 'activate' });
    expect(await prisma.product.count({ where: { id: { in: [a!.id, b!.id] }, active: true } })).toBe(2);

    const ordered = await prisma.product.findUniqueOrThrow({ where: { slug: 'test-photo-order' } });
    const del = await admin.post('/api/admin/products/bulk').send({ ids: [ordered.id], action: 'delete' });
    expect(del.body).toEqual({ archived: 1, deleted: 0 });
    expect((await admin.post('/api/admin/products/bulk').send({ ids: [], action: 'archive' })).status).toBe(400);
  });

  it('searches orders, counts by status and bulk-updates status', async () => {
    const order = await prisma.order.findFirstOrThrow({ where: { email: 'photo@test.dev' } });
    const found = await admin.get(`/api/admin/orders?q=${order.number}`);
    expect(found.body.orders.map((o: { id: string }) => o.id)).toEqual([order.id]);
    const all = await admin.get('/api/admin/orders?limit=5');
    expect(all.body.orders.length).toBeLessThanOrEqual(5);
    expect(Object.values(all.body.counts as Record<string, number>).reduce((s, n) => s + n, 0)).toBe(all.body.pagination.total);

    const bulk = await admin.post('/api/admin/orders/bulk').send({ ids: [order.id], status: 'SHIPPED' });
    expect(bulk.body.updated).toBe(1);
    const shipped = await admin.get('/api/admin/orders?status=SHIPPED&limit=100');
    expect(shipped.body.orders.map((o: { id: string }) => o.id)).toContain(order.id);
  });

  it('lists customers with order totals and shows a customer profile', async () => {
    const list = await admin.get('/api/admin/customers?sort=spent&dir=desc&limit=50');
    expect(list.status).toBe(200);
    const spent = list.body.customers.map((c: { spentCents: number }) => c.spentCents);
    expect(spent).toEqual([...spent].sort((a, b) => b - a));
    const demo = list.body.customers.find((c: { email: string }) => c.email === 'demo@krama.shop');
    expect(demo.orders).toBeGreaterThanOrEqual(3);
    expect(demo.spentCents).toBeGreaterThan(0);

    const admins = await admin.get('/api/admin/customers?role=ADMIN');
    expect(admins.body.customers.map((c: { email: string }) => c.email)).toContain('admin@krama.shop');
    expect(admins.body.customers.every((c: { role: string }) => c.role === 'ADMIN')).toBe(true);
    const search = await admin.get('/api/admin/customers?q=demo%40krama');
    expect(search.body.customers).toHaveLength(1);
    // LIKE wildcards in the search are treated as literal text.
    expect((await admin.get('/api/admin/customers?q=%25')).body.customers).toHaveLength(0);

    const profile = await admin.get(`/api/admin/customers/${demo.id}`);
    expect(profile.body.customer.email).toBe('demo@krama.shop');
    expect(profile.body.customer.passwordHash).toBeUndefined();
    expect(profile.body.addresses.length).toBeGreaterThan(0);
    expect(profile.body.orders.length).toBe(demo.orders);
    expect((await admin.get('/api/admin/customers/nope')).status).toBe(404);
  });

  it('filters inventory and edits stock inline and in bulk', async () => {
    const out = await admin.get('/api/admin/inventory?stock=out&limit=100');
    expect(out.body.variants.length).toBeGreaterThan(0);
    expect(out.body.variants.every((v: { stock: number }) => v.stock === 0)).toBe(true);
    expect(out.body.counts.all).toBe(out.body.counts.out + out.body.counts.low + out.body.counts.in);

    const product = await prisma.product.findUniqueOrThrow({ where: { slug: 'test-photo-tee' }, include: { variants: true } });
    const [v1, v2] = product.variants;
    expect((await admin.patch(`/api/admin/inventory/${v1!.id}`).send({ stock: 12 })).body.variant.stock).toBe(12);
    expect((await admin.patch(`/api/admin/inventory/${v1!.id}`).send({ stock: -1 })).status).toBe(400);

    await admin.post('/api/admin/inventory/bulk').send({ ids: [v1!.id, v2!.id], mode: 'add', value: -5 });
    const after = await prisma.productVariant.findMany({ where: { id: { in: [v1!.id, v2!.id] } }, orderBy: { color: 'asc' } });
    expect(after.map((v) => v.stock).sort((a, b) => a - b)).toEqual([0, 7]);
    expect((await admin.post('/api/admin/inventory/bulk').send({ ids: [v1!.id], mode: 'set', value: -3 })).status).toBe(400);

    const search = await admin.get('/api/admin/inventory?q=test-photo-tee');
    expect(search.body.variants.length).toBe(2);
  });
});

describe('dashboard analytics', () => {
  type Bucket = { date: string; revenueCents: number; orders: number };

  it('counts a new order in today’s bucket and in the totals', async () => {
    const before = (await admin.get('/api/admin/analytics?range=7d&tz=UTC')).body;
    const v = await prisma.productVariant.findFirstOrThrow({ where: { stock: { gte: 3 }, product: { active: true } }, include: { product: { include: { category: true } } } });
    const { order: paid } = await placeOrder(request(app), { email: 'analytics@test.dev', shipping, items: [{ variantId: v.id, quantity: 1 }] });
    const order = { body: { order: paid } };

    const res = await admin.get('/api/admin/analytics?range=7d&tz=UTC');
    expect(res.status).toBe(200);
    const { kpis, series } = res.body as { kpis: Record<string, number>; series: Bucket[] };
    expect(res.body.canSeeRevenue).toBe(true);
    expect(series.length).toBeGreaterThanOrEqual(7);
    expect(kpis.orders).toBe(before.kpis.orders + 1);
    expect(kpis.revenueCents).toBe(before.kpis.revenueCents + order.body.order.totalCents);
    expect(kpis.aovCents).toBe(Math.round(kpis.revenueCents / kpis.orders));
    // Buckets add up to the headline numbers.
    expect(series.reduce((s, b) => s + b.revenueCents, 0)).toBe(kpis.revenueCents);
    expect(series.reduce((s, b) => s + b.orders, 0)).toBe(kpis.orders);
    expect(series.find((b) => b.date === new Date().toISOString().slice(0, 10))!.orders).toBeGreaterThanOrEqual(1);

    expect(Object.keys(res.body.statuses)).toEqual(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED']);
    expect(res.body.categories.map((c: { slug: string }) => c.slug)).toContain(v.product.category.slug);
    expect(res.body.topProducts.length).toBeGreaterThan(0);
    expect(res.body.recentOrders[0].number).toBe(order.body.order.number);
  });

  it('supports every range, ignores unknown time zones and validates the range', async () => {
    const units = { '30d': 'day', '90d': 'week', '12m': 'month' } as const;
    for (const [range, unit] of Object.entries(units)) {
      const res = await admin.get(`/api/admin/analytics?range=${range}&tz=Asia/Phnom_Penh`);
      expect(res.status).toBe(200);
      expect(res.body.unit).toBe(unit);
    }
    expect((await admin.get('/api/admin/analytics?range=12m')).body.series.length).toBeGreaterThanOrEqual(12);
    expect((await admin.get('/api/admin/analytics?tz=Not/AZone')).body.timeZone).toBe('UTC');
    expect((await admin.get('/api/admin/analytics?range=1y')).status).toBe(400);
  });

  it('hides money from staff and refuses customers', async () => {
    const staff = browser(app);
    await staff.post('/api/auth/login').send({ email: 'staff@krama.shop', password: 'Staff1234!' });
    const res = await staff.get('/api/admin/analytics?range=30d');
    expect(res.status).toBe(200);
    expect(res.body.canSeeRevenue).toBe(false);
    expect(res.body.kpis.revenueCents).toBeNull();
    expect(res.body.kpis.orders).toEqual(expect.any(Number));
    expect(res.body.series.every((b: { revenueCents: number | null }) => b.revenueCents === null)).toBe(true);
    expect(res.body.topProducts.every((p: { revenueCents: number | null }) => p.revenueCents === null)).toBe(true);
    expect((await customer.get('/api/admin/analytics')).status).toBe(403);
  });
});

describe('stock edits never overwrite units sold while the page was open', () => {
  type Row = { color: string; colorHex: string; size: string; stock: number; stockWas?: number };
  /** What the product editor holds after loading: every row remembers the stock it showed. */
  const openEditor = async (id: string) => {
    const { variants } = (await admin.get(`/api/admin/products/${id}`)).body.product as { variants: Row[] };
    return variants.map((v) => ({ color: v.color, colorHex: v.colorHex, size: v.size, stock: v.stock, stockWas: v.stock }));
  };
  const stockOf = async (id: string, color: string) => (await prisma.productVariant.findFirstOrThrow({ where: { productId: id, color } })).stock;
  /** A buyer reserves one unit (an unpaid order holds its stock). */
  const reserveOne = (variantId: string) =>
    placeOrder(request(app), { email: 'stock-race@test.dev', shipping, items: [{ variantId, quantity: 1 }] }, { pay: false });

  it('the product editor keeps live stock it did not change, and refuses an edit whose starting number moved', async () => {
    const product = await createPhotoProduct('test-photo-stock-editor', []);
    const cobalt = product.variants.find((v: { color: string }) => v.color === 'Cobalt');
    const rows = await openEditor(product.id); // Cobalt shows 6
    await reserveOne(cobalt.id); // 6 → 5 while the page is open

    // Saving other fields leaves the stock alone, and records no stock change.
    const renamed = await admin.patch(`/api/admin/products/${product.id}`).send({ name: 'Test Photo Tee Renamed', variants: rows });
    expect(renamed.status).toBe(200);
    expect(await stockOf(product.id, 'Cobalt')).toBe(5);
    expect(await prisma.auditLog.count({ where: { action: 'inventory.stock_changed', entityId: product.id } })).toBe(0);

    // Editing a number that has moved since: refused, nothing saved (not even the name).
    const stale = rows.map((r) => (r.color === 'Cobalt' ? { ...r, stock: 20 } : r));
    const refused = await admin.patch(`/api/admin/products/${product.id}`).send({ name: 'Should Not Save', variants: stale });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'STOCK_CHANGED', details: { color: 'Cobalt', size: 'M', stock: 5 } });
    expect(await stockOf(product.id, 'Cobalt')).toBe(5);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).name).toBe('Test Photo Tee Renamed');

    // From the number now shown, the edit goes through.
    const fresh = (await openEditor(product.id)).map((r) => (r.color === 'Cobalt' ? { ...r, stock: 20 } : r));
    expect((await admin.patch(`/api/admin/products/${product.id}`).send({ variants: fresh })).status).toBe(200);
    expect(await stockOf(product.id, 'Cobalt')).toBe(20);

    // Without stockWas (older clients) the stock is set as given.
    const plain = fresh.map(({ stockWas: _, ...r }) => (r.color === 'Cobalt' ? { ...r, stock: 3 } : r));
    expect((await admin.patch(`/api/admin/products/${product.id}`).send({ variants: plain })).status).toBe(200);
    expect(await stockOf(product.id, 'Cobalt')).toBe(3);
  });

  it('the inventory page saves only while the number it showed still holds', async () => {
    const product = await createPhotoProduct('test-photo-stock-inventory', []);
    const cobalt = product.variants.find((v: { color: string }) => v.color === 'Cobalt');
    await reserveOne(cobalt.id); // the page shows 6, the shelf has 5

    const refused = await admin.patch(`/api/admin/inventory/${cobalt.id}`).send({ stock: 10, from: 6 });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'STOCK_CHANGED', details: { stock: 5 } });
    expect(await stockOf(product.id, 'Cobalt')).toBe(5);

    const saved = await admin.patch(`/api/admin/inventory/${cobalt.id}`).send({ stock: 10, from: 5 });
    expect(saved.body.variant).toMatchObject({ id: cobalt.id, stock: 10 });
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: 'inventory.stock_changed', entityId: cobalt.id }, orderBy: { createdAt: 'desc' } });
    expect(entry.metadata).toMatchObject({ from: 5, to: 10 });
  });
});
