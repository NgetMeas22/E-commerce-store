import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { browser, checkoutKey, placeOrder, signedIn as register, STRONG_PASSWORD, uniqueEmail } from './helpers.js';

const app = createApp();
const shipping = { fullName: 'Test Buyer', line1: '1 Test Street', city: 'Bangkok', postalCode: '10110', country: 'Thailand' };

const signedIn = (email = uniqueEmail()) => register(app, email);

async function inStockVariant(minStock = 3) {
  return prisma.productVariant.findFirstOrThrow({ where: { stock: { gte: minStock } }, include: { product: true } });
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe('catalog', () => {
  it('lists categories with product counts', async () => {
    const res = await request(app).get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body.categories).toHaveLength(7);
    expect(res.body.categories[0]).toMatchObject({ slug: 'tops', productCount: 9 });
  });

  it('filters, sorts and paginates products', async () => {
    const res = await request(app).get('/api/products?category=shoes&sort=price-asc&limit=2');
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(2);
    expect(res.body.pagination).toMatchObject({ total: 5, pages: 3 });
    const [a, b] = res.body.products;
    expect(a.priceCents).toBeLessThanOrEqual(b.priceCents);
    expect(a.category.slug).toBe('shoes');
  });

  it('searches across name, colour and category', async () => {
    const res = await request(app).get('/api/products?q=linen');
    expect(res.body.products.map((p: { slug: string }) => p.slug)).toEqual(expect.arrayContaining(['linen-shirt', 'linen-short']));
    const color = await request(app).get('/api/products?colors=Cobalt');
    expect(color.body.products.length).toBeGreaterThan(0);
    for (const p of color.body.products) expect(p.colors.map((c: { name: string }) => c.name)).toContain('Cobalt');
  });

  it('validates query params', async () => {
    const res = await request(app).get('/api/products?sort=bogus');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('returns product detail with related items, 404 for unknown', async () => {
    const res = await request(app).get('/api/products/linen-shirt');
    expect(res.status).toBe(200);
    expect(res.body.product.variants.length).toBeGreaterThan(0);
    expect(res.body.related.every((p: { category: { slug: string } }) => p.category.slug === 'tops')).toBe(true);
    expect((await request(app).get('/api/products/nope')).status).toBe(404);
  });

  it('suggests search results', async () => {
    const res = await request(app).get('/api/search/suggest?q=boot');
    expect(res.body.products.length).toBeGreaterThan(0);
  });
});

describe('auth', () => {
  it('registers, reads session, logs out', async () => {
    const agent = await signedIn();
    const me = await agent.get('/api/auth/me');
    expect(me.body.user).toMatchObject({ name: 'Test User', role: 'CUSTOMER' });
    expect(me.body.user.passwordHash).toBeUndefined();
    await agent.post('/api/auth/logout');
    expect((await agent.get('/api/auth/me')).body.user).toBeNull();
  });

  it('rejects duplicate emails and bad credentials with clear messages', async () => {
    const dup = await request(app).post('/api/auth/register').send({ name: 'X Y', email: 'demo@krama.shop', password: STRONG_PASSWORD });
    expect(dup.status).toBe(409);
    const bad = await request(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'wrong-pass' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.message).toMatch(/incorrect/);
    const invalid = await request(app).post('/api/auth/register').send({ name: 'X', email: 'not-an-email', password: '1' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.details.fields).toHaveProperty('email');
  });

  it('logs in the seeded demo user', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'Demo1234!' });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']?.join(';')).toMatch(/krama_at=.*HttpOnly/);
    expect(res.headers['set-cookie']?.join(';')).toMatch(/krama_rt=.*HttpOnly/);
  });

  it('protects private routes', async () => {
    expect((await request(app).get('/api/cart')).status).toBe(401);
    expect((await request(app).get('/api/orders')).status).toBe(401);
  });
});

describe('bag', () => {
  it('adds, merges quantities, updates and removes', async () => {
    const agent = await signedIn();
    const v = await inStockVariant(4);
    let res = await agent.post('/api/cart/items').send({ variantId: v.id, quantity: 1 });
    expect(res.status).toBe(201);
    res = await agent.post('/api/cart/items').send({ variantId: v.id, quantity: 1 });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].quantity).toBe(2);
    expect(res.body.totals.subtotalCents).toBe(v.product.priceCents * 2);
    const itemId = res.body.items[0].id;
    res = await agent.patch(`/api/cart/items/${itemId}`).send({ quantity: 3 });
    expect(res.body.items[0].quantity).toBe(3);
    res = await agent.delete(`/api/cart/items/${itemId}`);
    expect(res.body.items).toHaveLength(0);
  });

  it('refuses quantities above stock', async () => {
    const agent = await signedIn();
    const v = await prisma.productVariant.findFirstOrThrow({ where: { stock: 2 } });
    const res = await agent.post('/api/cart/items').send({ variantId: v.id, quantity: 3 });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Only 2 left/);
  });

  it('prices a guest bag and merges it on sign-in', async () => {
    const v = await inStockVariant();
    const resolved = await request(app).post('/api/cart/resolve').send({ items: [{ variantId: v.id, quantity: 2 }] });
    expect(resolved.body.items[0].lineTotalCents).toBe(v.product.priceCents * 2);
    const agent = await signedIn();
    const merged = await agent.post('/api/cart/merge').send({ items: [{ variantId: v.id, quantity: 2 }] });
    expect(merged.body.items[0].quantity).toBe(2);
  });

  it('applies free shipping below the former threshold', async () => {
    const affordable = await prisma.productVariant.findFirstOrThrow({ where: { stock: { gte: 1 }, product: { active: true, priceCents: { lt: 15000 } } } });
    const res = await request(app).post('/api/cart/resolve').send({ items: [{ variantId: affordable.id, quantity: 1 }] });
    expect(res.body.totals.shippingCents).toBe(0);
    expect(res.body.totals.totalCents).toBe(res.body.totals.subtotalCents + res.body.totals.taxCents);
  });
});

describe('wishlist', () => {
  it('toggles items for signed-in users', async () => {
    const agent = await signedIn();
    const p = await prisma.product.findFirstOrThrow();
    let res = await agent.post('/api/wishlist').send({ productId: p.id });
    expect(res.body.products).toHaveLength(1);
    res = await agent.post('/api/wishlist').send({ productId: p.id });
    expect(res.body.products).toHaveLength(1);
    res = await agent.delete(`/api/wishlist/${p.id}`);
    expect(res.body.products).toHaveLength(0);
  });
});

describe('checkout & orders', () => {
  it('reserves stock for an order, keeps the bag until payment, then clears it once paid', async () => {
    const agent = await signedIn();
    const v = await inStockVariant(3);
    await agent.post('/api/cart/items').send({ variantId: v.id, quantity: 2 });
    const { order: pending, payment } = await placeOrder(agent, { email: 'buyer@test.dev', shipping, saveAddress: true }, { pay: false });
    expect(pending).toMatchObject({ status: 'PENDING', currency: 'USD', payment: { status: 'PENDING', provider: 'demo', testMode: true } });
    expect(payment).toMatchObject({ status: 'PENDING', amountCents: pending.totalCents, instructions: { type: 'demo' } });
    expect(pending.items[0].quantity).toBe(2);
    // Stock is reserved straight away; the bag stays until the payment is confirmed.
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id } })).stock).toBe(v.stock - 2);
    expect((await agent.get('/api/cart')).body.items).toHaveLength(1);

    const paid = await agent.post(`/api/payments/${payment.id}/demo`).send({ outcome: 'succeed' });
    expect(paid.body.order).toMatchObject({ status: 'PAID', payment: { status: 'SUCCEEDED' } });
    expect(paid.body.order.paidAt).toBeTruthy();
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id } })).stock).toBe(v.stock - 2);
    expect((await agent.get('/api/cart')).body.items).toHaveLength(0);
    expect((await agent.get('/api/addresses')).body.addresses).toHaveLength(1);
    expect((await agent.get('/api/orders')).body.orders).toHaveLength(1);

    // Cancelling a paid order refunds it through the provider and restocks.
    const cancel = await agent.post(`/api/orders/${pending.number}/cancel`);
    expect(cancel.body.order).toMatchObject({ status: 'CANCELLED', payment: { status: 'REFUNDED' } });
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id } })).stock).toBe(v.stock);
  });

  it('supports guest checkout with a private access token', async () => {
    const v = await inStockVariant();
    const { order, payment } = await placeOrder(request(app), { email: 'guest@test.dev', shipping, items: [{ variantId: v.id, quantity: 1 }] });
    const { number, accessToken } = order;
    expect((await request(app).get(`/api/orders/${number}`)).status).toBe(404);
    expect((await request(app).get(`/api/orders/${number}?token=${accessToken}`)).status).toBe(200);
    expect((await request(app).get(`/api/orders/${number}?token=${'0'.repeat(48)}`)).status).toBe(404);
    expect((await request(app).get(`/api/payments/${payment.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/payments/${payment.id}?token=${accessToken}`)).body.payment.status).toBe('SUCCEEDED');
  });

  it('never accepts card details, needs a checkout key and refuses empty bags', async () => {
    const v = await inStockVariant();
    const items = [{ variantId: v.id, quantity: 1 }];
    const card = { number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', name: 'Test Buyer' };
    const withCard = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send({ email: 'g@test.dev', shipping, items, payment: card });
    expect(withCard.status).toBe(400);
    expect(withCard.body.error.code).toBe('CARD_DETAILS_REJECTED');
    const noKey = await request(app).post('/api/orders').send({ email: 'g@test.dev', shipping, items });
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const empty = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send({ email: 'g@test.dev', shipping, items: [] });
    expect(empty.status).toBe(400);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id } })).stock).toBe(v.stock);
  });

  it('refuses to oversell', async () => {
    const v = await prisma.productVariant.findFirstOrThrow({ where: { stock: 2 } });
    const res = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send({ email: 'g@test.dev', shipping, items: [{ variantId: v.id, quantity: 3 }] });
    expect(res.status).toBe(409);
  });
});

describe('admin', () => {
  let admin: ReturnType<typeof request.agent>;
  beforeAll(async () => {
    admin = browser(app);
    await admin.post('/api/auth/login').send({ email: 'admin@krama.shop', password: 'Admin123!' });
  });

  it('is forbidden for customers', async () => {
    const agent = await signedIn();
    expect((await agent.get('/api/admin/stats')).status).toBe(403);
  });

  it('returns dashboard stats', async () => {
    const res = await admin.get('/api/admin/stats');
    expect(res.status).toBe(200);
    expect(res.body.activeProducts).toBe(38);
  });

  it('creates, updates and deletes a product', async () => {
    const cat = await prisma.category.findFirstOrThrow({ where: { slug: 'tops' } });
    const created = await admin.post('/api/admin/products').send({
      name: 'Test Tank', slug: 'test-tank', description: 'A test product for the suite.', priceCents: 3000,
      categoryId: cat.id, art: 'tee', variants: [{ color: 'White', colorHex: '#FFFFFF', size: 'M', stock: 5 }],
    });
    expect(created.status).toBe(201);
    const id = created.body.product.id;
    const updated = await admin.patch(`/api/admin/products/${id}`).send({
      priceCents: 3500, variants: [{ color: 'White', colorHex: '#FFFFFF', size: 'L', stock: 2 }],
    });
    expect(updated.body.product.priceCents).toBe(3500);
    expect(updated.body.product.variants.map((v: { size: string }) => v.size)).toEqual(['L']);
    expect((await admin.delete(`/api/admin/products/${id}`)).body.deleted).toBe(true);
  });

  it('moves paid orders through fulfilment and validates the status', async () => {
    const order = await prisma.order.findFirstOrThrow({ where: { status: 'PAID' }, include: { items: true } });
    const shipped = await admin.patch(`/api/admin/orders/${order.id}`).send({ status: 'SHIPPED' });
    expect(shipped.body.order.status).toBe('SHIPPED');
    const bad = await admin.patch(`/api/admin/orders/${order.id}`).send({ status: 'LOST' });
    expect(bad.status).toBe(400);
  });
});
