import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { resolvePaymentConfig, PaymentConfigError } from '../src/lib/payment-config.js';
import { applyVerified, cancelUnpaidOrder, expireStalePayments, refreshPayment, setCheckoutProviderForTests } from '../src/modules/payments/service.js';
import type { PaymentProvider } from '../src/modules/payments/provider.js';
import { checkoutKey, loginAs, placeOrder, signedIn, type Agent } from './helpers.js';

const app = createApp();
const shipping = { fullName: 'Pay Tester', line1: '1 Test Street', city: 'Phnom Penh', postalCode: '12000', country: 'Cambodia' };

let admin: Agent;
let staff: Agent;
let variantId = '';
const START_STOCK = 40;

/** This file's own product, so other test files running at the same time can't move its stock. */
beforeAll(async () => {
  admin = (await loginAs(app, 'admin@krama.shop', 'Admin123!')).agent;
  staff = (await loginAs(app, 'staff@krama.shop', 'Staff1234!')).agent;
  const tops = await prisma.category.findUniqueOrThrow({ where: { slug: 'tops' } });
  const product = await prisma.product.create({
    data: {
      name: 'Test Pay Tee', slug: 'test-pay-tee', description: 'A tee that only the payment tests buy.', priceCents: 2000, art: 'tee', categoryId: tops.id,
      variants: { create: [{ color: 'Black', colorHex: '#111111', size: 'M', stock: START_STOCK, sku: 'TEST-PAY-TEE-M' }] },
    },
    include: { variants: true },
  });
  variantId = product.variants[0]!.id;
});

afterEach(() => setCheckoutProviderForTests(undefined));

afterAll(async () => {
  await prisma.order.deleteMany({ where: { email: { endsWith: '@pay.test' } } });
  await prisma.product.deleteMany({ where: { slug: 'test-pay-tee' } });
  await prisma.$disconnect();
});

const stock = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
const guestOrder = (quantity = 1, email = `g${Date.now()}${Math.random().toString(36).slice(2, 6)}@pay.test`) => ({ email, shipping, items: [{ variantId, quantity }] });
const auditCount = (action: string, entityId: string) => prisma.auditLog.count({ where: { action, entityId } });
const paymentRow = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
const orderRow = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

describe('placing orders', () => {
  it('returns the same order when the same checkout is sent again, even at the same moment', async () => {
    const before = await stock();
    const key = checkoutKey();
    const body = guestOrder(2);
    const first = await request(app).post('/api/orders').set('Idempotency-Key', key).send(body);
    expect(first.status).toBe(201);
    const again = await request(app).post('/api/orders').set('Idempotency-Key', key).send(body);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.order.id).toBe(first.body.order.id);
    expect(again.body.payment.id).toBe(first.body.payment.id);
    expect(await stock()).toBe(before - 2);

    // Three identical requests racing: one order, stock reserved once.
    const raceKey = checkoutKey();
    const raceBody = guestOrder(1);
    const results = await Promise.all([0, 1, 2].map(() => request(app).post('/api/orders').set('Idempotency-Key', raceKey).send(raceBody)));
    expect(results.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    expect(new Set(results.map((r) => r.body.order.id)).size).toBe(1);
    expect(await prisma.order.count({ where: { email: raceBody.email } })).toBe(1);
    expect(await stock()).toBe(before - 3);
  });

  it('scopes the key to the buyer: another buyer with the same key gets their own order', async () => {
    const key = checkoutKey();
    const a = await request(app).post('/api/orders').set('Idempotency-Key', key).send(guestOrder(1));
    const b = await request(app).post('/api/orders').set('Idempotency-Key', key).send(guestOrder(1));
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.body.order.id).not.toBe(a.body.order.id);
    expect(b.body.order.accessToken).not.toBe(a.body.order.accessToken);
  });

  it('closes checkout when no payment provider is available, without touching stock', async () => {
    setCheckoutProviderForTests(null);
    const before = await stock();
    const res = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send(guestOrder(1));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_UNAVAILABLE');
    expect(await stock()).toBe(before);
    expect((await request(app).get('/api/payments/config')).body).toMatchObject({ available: false, provider: null });
  });

  it('reports the demo provider as test mode', async () => {
    expect((await request(app).get('/api/payments/config')).body).toMatchObject({ available: true, provider: 'demo', testMode: true, currency: 'USD' });
  });

  it('cancels the order and releases stock when the provider cannot start the payment', async () => {
    const failing: PaymentProvider = {
      name: 'demo', testMode: true, supportsRefunds: true,
      create: async () => { throw new Error('provider down'); },
      status: async () => ({ state: 'pending' }),
      refund: async () => ({ reference: 'x' }),
    };
    setCheckoutProviderForTests(failing);
    const before = await stock();
    const body = guestOrder(2);
    const res = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send(body);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('PAYMENT_START_FAILED');
    const order = await prisma.order.findFirstOrThrow({ where: { email: body.email }, include: { payments: true } });
    expect(order.status).toBe('CANCELLED');
    expect(order.payments[0]!.status).toBe('FAILED');
    expect(await stock()).toBe(before);
  });
});

describe('confirming payments', () => {
  it('marks the order paid once, however many times (and however concurrently) the confirmation arrives', async () => {
    const before = await stock();
    const { order, payment } = await placeOrder(request(app), guestOrder(1), { pay: false });
    const token = order.accessToken;
    expect(await stock()).toBe(before - 1);

    const clicks = await Promise.all([0, 1, 2].map(() => request(app).post(`/api/payments/${payment.id}/demo`).send({ outcome: 'succeed', token })));
    expect(clicks.every((r) => r.body.order.status === 'PAID')).toBe(true);
    await Promise.all([0, 1, 2].map(() => request(app).get(`/api/payments/${payment.id}?token=${token}`)));
    await applyVerified(payment.id, { state: 'succeeded', eventId: `demo:${payment.id}:succeeded`, amountCents: payment.amountCents, currency: 'USD', paidAt: new Date() }, null);
    // A different event for a payment that is already paid changes nothing either.
    await applyVerified(payment.id, { state: 'succeeded', eventId: 'another-event', amountCents: payment.amountCents, currency: 'USD', paidAt: new Date() }, null);

    expect(await auditCount('payment.succeeded', order.id)).toBe(1);
    expect(await prisma.paymentEvent.count({ where: { paymentId: payment.id, type: 'succeeded' } })).toBeGreaterThanOrEqual(1);
    expect((await paymentRow(payment.id)).status).toBe('SUCCEEDED');
    expect(await stock()).toBe(before - 1);
    // A later "declined" answer can't undo a confirmed payment.
    await applyVerified(payment.id, { state: 'failed', eventId: 'late-decline', code: 'DECLINED', message: 'no' }, null);
    expect((await orderRow(order.id)).status).toBe('PAID');
  });

  it('cancels the order and releases stock exactly once when the payment is declined', async () => {
    const before = await stock();
    const { order, payment } = await placeOrder(request(app), guestOrder(3), { pay: false });
    const declined = await request(app).post(`/api/payments/${payment.id}/demo`).send({ outcome: 'decline', token: order.accessToken });
    expect(declined.body.payment).toMatchObject({ status: 'FAILED', failureMessage: expect.any(String) });
    expect(declined.body.order.status).toBe('CANCELLED');
    expect(await stock()).toBe(before);

    // Everything that could release the stock again is a no-op.
    await applyVerified(payment.id, { state: 'failed', eventId: `demo:${payment.id}:declined`, code: 'DECLINED', message: 'again' }, null);
    expect(await cancelUnpaidOrder(order.id, null, 'again')).toBe(false);
    expect((await request(app).post(`/api/orders/${order.number}/cancel?token=${order.accessToken}`)).status).toBe(409);
    expect((await request(app).post(`/api/payments/${payment.id}/cancel?token=${order.accessToken}`)).status).toBe(409);
    expect(await stock()).toBe(before);
    expect(await auditCount('payment.failed', order.id)).toBe(1);
  });

  it('never marks an order paid when the provider reports a different amount', async () => {
    const { order, payment } = await placeOrder(request(app), guestOrder(1), { pay: false });
    await prisma.payment.update({ where: { id: payment.id }, data: { providerData: { outcome: 'succeed', amountCents: payment.amountCents - 1 } } });
    await refreshPayment(payment.id, null);
    expect((await orderRow(order.id)).status).toBe('PENDING');
    const row = await paymentRow(payment.id);
    expect(row.status).toBe('PENDING');
    expect(row.reviewReason).toMatch(/expects/);
    expect(await auditCount('payment.review_needed', order.id)).toBe(1);
    await applyVerified(payment.id, { state: 'succeeded', eventId: 'wrong-currency', amountCents: payment.amountCents, currency: 'KHR', paidAt: new Date() }, null);
    expect((await orderRow(order.id)).status).toBe('PENDING');
  });
});

describe('expiry and cancellation', () => {
  it('expires unpaid orders once, releases stock once, and flags money that arrives afterwards', async () => {
    const before = await stock();
    const { order, payment } = await placeOrder(request(app), guestOrder(2), { pay: false });
    await prisma.payment.update({ where: { id: payment.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireStalePayments()).toBeGreaterThanOrEqual(1);
    expect((await paymentRow(payment.id)).status).toBe('EXPIRED');
    expect((await orderRow(order.id)).status).toBe('CANCELLED');
    expect(await stock()).toBe(before);
    await expireStalePayments();
    await refreshPayment(payment.id, null);
    expect(await stock()).toBe(before);
    expect(await auditCount('payment.expired', order.id)).toBe(1);

    // The customer paid at the last second: the payment is recorded, the order stays cancelled, staff are told to refund.
    await applyVerified(payment.id, { state: 'succeeded', eventId: 'late-pay', amountCents: payment.amountCents, currency: 'USD', paidAt: new Date() }, null);
    const late = await paymentRow(payment.id);
    expect(late.status).toBe('SUCCEEDED');
    expect(late.reviewReason).toMatch(/Refund/);
    expect((await orderRow(order.id)).status).toBe('CANCELLED');
    expect(await stock()).toBe(before);
    expect(await auditCount('payment.review_needed', order.id)).toBe(1);

    const refund = await admin.post(`/api/admin/orders/${order.id}/refund`).send({ reason: 'Paid after expiry' });
    expect(refund.status).toBe(200);
    expect(refund.body.order.status).toBe('CANCELLED');
    expect(refund.body.order.payments[0]).toMatchObject({ status: 'REFUNDED', reviewReason: null });
    expect(await stock()).toBe(before);
  });

  it('releases stock once when a cancel and an expiry race', async () => {
    const before = await stock();
    const { order, payment } = await placeOrder(request(app), guestOrder(2), { pay: false });
    await prisma.payment.update({ where: { id: payment.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await Promise.all([cancelUnpaidOrder(order.id, null, 'race'), expireStalePayments(), cancelUnpaidOrder(order.id, null, 'race again'), refreshPayment(payment.id, null)]);
    expect((await orderRow(order.id)).status).toBe('CANCELLED');
    expect(await stock()).toBe(before);
  });

  it('lets the customer abandon a payment or cancel an unpaid order', async () => {
    const before = await stock();
    const a = await placeOrder(request(app), guestOrder(1), { pay: false });
    const abandoned = await request(app).post(`/api/payments/${a.payment.id}/cancel`).send({ token: a.order.accessToken });
    expect(abandoned.body).toMatchObject({ payment: { status: 'CANCELLED' }, order: { status: 'CANCELLED' } });
    const b = await placeOrder(request(app), guestOrder(1), { pay: false });
    const cancelled = await request(app).post(`/api/orders/${b.order.number}/cancel`).send({ token: b.order.accessToken });
    expect(cancelled.body.order).toMatchObject({ status: 'CANCELLED', payment: { status: 'CANCELLED' } });
    expect(await stock()).toBe(before);
    // Without the token, someone else's payment is invisible.
    expect((await request(app).post(`/api/payments/${b.payment.id}/cancel`).send({})).status).toBe(404);
    expect((await request(app).post(`/api/payments/${b.payment.id}/demo`).send({ outcome: 'succeed' })).status).toBe(404);
  });
});

describe('back office', () => {
  it('never marks an order paid by hand, and cancels paid orders only through a refund', async () => {
    const before = await stock();
    const pending = await placeOrder(request(app), guestOrder(1), { pay: false });
    const markPaid = await admin.patch(`/api/admin/orders/${pending.order.id}`).send({ status: 'PAID' });
    expect(markPaid.status).toBe(409);
    expect(markPaid.body.error.code).toBe('ORDER_TRANSITION_NOT_ALLOWED');
    expect((await admin.patch(`/api/admin/orders/${pending.order.id}`).send({ status: 'SHIPPED' })).status).toBe(409);
    const cancelled = await admin.patch(`/api/admin/orders/${pending.order.id}`).send({ status: 'CANCELLED' });
    expect(cancelled.body.order).toMatchObject({ status: 'CANCELLED', payment: { status: 'CANCELLED' } });
    expect(await stock()).toBe(before);

    const { order } = await placeOrder(request(app), guestOrder(1));
    const cancelPaid = await admin.patch(`/api/admin/orders/${order.id}`).send({ status: 'CANCELLED' });
    expect(cancelPaid.status).toBe(409);
    expect(cancelPaid.body.error.message).toMatch(/Refund/);
    // Fulfilment moves (and corrections) are fine.
    expect((await admin.patch(`/api/admin/orders/${order.id}`).send({ status: 'SHIPPED' })).body.order.status).toBe('SHIPPED');
    expect((await admin.patch(`/api/admin/orders/${order.id}`).send({ status: 'PAID' })).body.order.status).toBe('PAID');

    const bulk = await admin.post('/api/admin/orders/bulk').send({ ids: [order.id, pending.order.id], status: 'SHIPPED' });
    expect(bulk.body.updated).toBe(1);
    expect(bulk.body.skipped).toEqual([{ id: pending.order.id, reason: expect.any(String) }]);
  });

  it('refunds once: staff cannot, admins can, and a second (or simultaneous) refund is refused', async () => {
    const before = await stock();
    const { order } = await placeOrder(request(app), guestOrder(2));
    expect((await staff.post(`/api/admin/orders/${order.id}/refund`).send({ reason: 'Customer asked' })).status).toBe(403);
    expect((await admin.post(`/api/admin/orders/${order.id}/refund`).send({ reason: '' })).status).toBe(400);

    const both = await Promise.all([0, 1].map(() => admin.post(`/api/admin/orders/${order.id}/refund`).send({ reason: 'Customer asked' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const done = await admin.get(`/api/admin/orders/${order.id}`);
    expect(done.body.order).toMatchObject({ status: 'CANCELLED', payment: { status: 'REFUNDED' } });
    expect(done.body.order.payments[0].refundReference).toMatch(/^demo_refund_/);
    expect(await stock()).toBe(before);
    expect((await admin.post(`/api/admin/orders/${order.id}/refund`).send({ reason: 'Again' })).status).toBe(409);
    expect(await auditCount('order.refunded', order.id)).toBe(1);

    // After delivery the goods are with the customer: REFUNDED, stock unchanged.
    const delivered = await placeOrder(request(app), guestOrder(1));
    await admin.patch(`/api/admin/orders/${delivered.order.id}`).send({ status: 'DELIVERED' });
    const afterDelivery = await stock();
    const refunded = await admin.post(`/api/admin/orders/${delivered.order.id}/refund`).send({ reason: 'Returned' });
    expect(refunded.body.order.status).toBe('REFUNDED');
    expect(await stock()).toBe(afterDelivery);
  });

  it('records refunds made outside KRAMA for providers without refunds, and keeps unpaid orders out of revenue', async () => {
    // A provider without automatic refunds (like Bakong KHQR).
    const noRefunds: PaymentProvider = {
      name: 'bakong', testMode: true, supportsRefunds: false,
      create: async (input) => ({ providerRef: `khqr_${input.paymentId}`, instructions: { type: 'khqr', qr: 'TEST-QR', image: 'data:image/png;base64,', merchantName: 'KRAMA' } }),
      status: async () => ({ state: 'pending' }),
      refund: async () => { throw new Error('unsupported'); },
    };
    setCheckoutProviderForTests(noRefunds);
    const revenueBefore = (await admin.get('/api/admin/analytics?range=7d&tz=UTC')).body.kpis.revenueCents;
    const { order, payment } = await placeOrder(request(app), guestOrder(1), { pay: false });
    expect(payment.instructions).toMatchObject({ type: 'khqr', qr: 'TEST-QR' });
    expect((await request(app).post(`/api/payments/${payment.id}/demo`).send({ outcome: 'succeed', token: order.accessToken })).status).toBe(404);
    expect((await admin.get('/api/admin/analytics?range=7d&tz=UTC')).body.kpis.revenueCents).toBe(revenueBefore);

    // A verified answer from the provider.
    await applyVerified(payment.id, { state: 'succeeded', eventId: 'khqr-hash-1', amountCents: payment.amountCents, currency: 'USD', paidAt: new Date() }, null);
    expect((await orderRow(order.id)).status).toBe('PAID');
    expect((await admin.get('/api/admin/analytics?range=7d&tz=UTC')).body.kpis.revenueCents).toBe(revenueBefore + order.totalCents);

    const customerCancel = await request(app).post(`/api/orders/${order.number}/cancel`).send({ token: order.accessToken });
    expect(customerCancel.status).toBe(409);
    expect(customerCancel.body.error.code).toBe('CANCEL_NEEDS_SUPPORT');
    const auto = await admin.post(`/api/admin/orders/${order.id}/refund`).send({ reason: 'Customer asked' });
    expect(auto.status).toBe(409);
    expect(auto.body.error.code).toBe('REFUND_MANUAL_REQUIRED');
    const manual = await admin.post(`/api/admin/orders/${order.id}/refund`).send({ reason: 'Refunded by bank transfer', manual: true });
    expect(manual.body.order.payments[0]).toMatchObject({ status: 'REFUNDED', refundReference: 'recorded manually' });
  });
});

describe('payment configuration', () => {
  it('closes checkout when no provider is chosen, in every environment', () => {
    for (const NODE_ENV of ['development', 'test', 'production']) {
      expect(resolvePaymentConfig({ NODE_ENV })).toMatchObject({ provider: null, unavailableReason: expect.stringMatching(/PAYMENT_PROVIDER is not set/) });
    }
    expect(resolvePaymentConfig({ NODE_ENV: 'development', PAYMENT_PROVIDER: 'none' }).unavailableReason).toMatch(/PAYMENT_PROVIDER=none/);
  });

  it('uses the demo provider only when asked for, outside production, on a local address', () => {
    const demo = (env: Record<string, string>) => resolvePaymentConfig({ NODE_ENV: 'development', PAYMENT_PROVIDER: 'demo', ...env });
    expect(demo({})).toMatchObject({ provider: 'demo', unavailableReason: null });
    expect(demo({ NODE_ENV: 'test' }).provider).toBe('demo');
    expect(demo({ WEB_ORIGIN: 'http://localhost:3000', EXTRA_ALLOWED_ORIGINS: 'http://192.168.1.31:3000, http://10.0.0.5:3000,http://krama.test' }).provider).toBe('demo');
    expect(() => demo({ NODE_ENV: 'production' })).toThrow(PaymentConfigError);
    expect(() => demo({ NODE_ENV: 'production', ALLOW_DEMO_PAYMENTS: 'true' })).toThrow(PaymentConfigError);
    // NODE_ENV left at development on a public site: still no free orders.
    expect(() => demo({ WEB_ORIGIN: 'https://krama.shop' })).toThrow(/reachable at https:\/\/krama\.shop/);
    expect(() => demo({ EXTRA_ALLOWED_ORIGINS: 'http://192.168.1.31:3000,https://abc.trycloudflare.com' })).toThrow(/abc\.trycloudflare\.com/);
    expect(() => demo({ WEB_ORIGIN: 'not a url' })).toThrow(PaymentConfigError);
    expect(demo({ WEB_ORIGIN: 'https://demo.krama.shop', ALLOW_DEMO_PAYMENTS: 'true' }).provider).toBe('demo');
  });

  it('opens Bakong KHQR only when it is set up correctly, with at most 10 minutes to pay', () => {
    const bakong = (env: Record<string, string>) => resolvePaymentConfig({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'bakong', BAKONG_ACCOUNT_ID: 'shop@aclb', BAKONG_API_TOKEN: 'token', ...env });
    expect(resolvePaymentConfig({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'bakong' }).unavailableReason).toMatch(/BAKONG_ACCOUNT_ID is not set; BAKONG_API_TOKEN is not set/);
    expect(bakong({})).toMatchObject({ provider: 'bakong', unavailableReason: null, expiryMinutes: 10, bakong: { apiBase: 'https://api-bakong.nbc.gov.kh', sandbox: false, accountType: 'individual', merchantName: 'KRAMA' } });
    expect(bakong({ PAYMENT_EXPIRY_MINUTES: '5' }).expiryMinutes).toBe(5);
    expect(bakong({ BAKONG_API_BASE: 'https://sit-api-bakong.nbc.gov.kh/' }).bakong).toMatchObject({ apiBase: 'https://sit-api-bakong.nbc.gov.kh', sandbox: true });
    expect(bakong({ BAKONG_ACCOUNT_ID: 'not-an-account' }).unavailableReason).toMatch(/name@bank/);
    expect(bakong({ BAKONG_MERCHANT_NAME: 'ក្រមា' }).unavailableReason).toMatch(/BAKONG_MERCHANT_NAME/);
    expect(bakong({ BAKONG_API_BASE: 'http://bakong.example.com' }).unavailableReason).toMatch(/https/);
    expect(bakong({ BAKONG_API_BASE: 'http://127.0.0.1:4999' }).unavailableReason).toBeNull();
    expect(bakong({ BAKONG_ACCOUNT_TYPE: 'merchant' }).unavailableReason).toMatch(/BAKONG_MERCHANT_ID and BAKONG_ACQUIRING_BANK/);
    expect(bakong({ BAKONG_ACCOUNT_TYPE: 'merchant', BAKONG_MERCHANT_ID: '123456', BAKONG_ACQUIRING_BANK: 'ACLEDA Bank' }).unavailableReason).toBeNull();
    expect(bakong({}).bakong.dailyLimit).toBe(100);
    expect(bakong({ BAKONG_DAILY_LIMIT: '500' }).bakong.dailyLimit).toBe(500);
    expect(bakong({ BAKONG_DAILY_LIMIT: '2' }).bakong.dailyLimit).toBe(100);
    expect(() => resolvePaymentConfig({ PAYMENT_PROVIDER: 'paypal' })).toThrow(PaymentConfigError);
    expect(resolvePaymentConfig({ PAYMENT_EXPIRY_MINUTES: '30' }).expiryMinutes).toBe(30);
    expect(resolvePaymentConfig({ PAYMENT_EXPIRY_MINUTES: '0' }).expiryMinutes).toBe(15);
  });
});

describe('signed-in checkout', () => {
  it('keeps items added after checkout in the bag when the payment succeeds', async () => {
    const agent = await signedIn(app);
    await agent.post('/api/cart/items').send({ variantId, quantity: 1 });
    const { order, payment } = await placeOrder(agent, { email: 'member@pay.test', shipping }, { pay: false });
    const other = await prisma.productVariant.findFirstOrThrow({ where: { stock: { gte: 3 }, product: { active: true }, id: { not: variantId } } });
    await agent.post('/api/cart/items').send({ variantId: other.id, quantity: 1 });
    await agent.post(`/api/payments/${payment.id}/demo`).send({ outcome: 'succeed' });
    const bag = (await agent.get('/api/cart')).body.items as { variant: { id: string } }[];
    expect(bag.map((i) => i.variant.id)).toEqual([other.id]);
    expect((await agent.get(`/api/orders/${order.number}`)).body.order.status).toBe('PAID');
  });
});

describe('checkout limits', () => {
  const cancelOrder = (o: { number: string; accessToken: string }) => request(app).post(`/api/orders/${o.number}/cancel`).send({ token: o.accessToken });

  it('holds at most 3 unpaid orders per buyer, and frees a slot when one is cancelled', async () => {
    const before = await stock();
    const email = `cap${Date.now()}@pay.test`;
    const firstKey = checkoutKey();
    const first = await placeOrder(request(app), guestOrder(1, email), { pay: false, key: firstKey });
    const others = [await placeOrder(request(app), guestOrder(1, email), { pay: false }), await placeOrder(request(app), guestOrder(1, email), { pay: false })];

    const fourth = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send(guestOrder(1, email));
    expect(fourth.status).toBe(429);
    expect(fourth.body.error).toMatchObject({ code: 'TOO_MANY_UNPAID_ORDERS', details: { count: 3 } });
    expect(await stock()).toBe(before - 3);

    // The same checkout sent again still gets its order back (a retry is not a new order).
    const replay = await request(app).post('/api/orders').set('Idempotency-Key', firstKey).send(guestOrder(1, email));
    expect(replay.status).toBe(200);
    expect(replay.body.order.number).toBe(first.order.number);

    // Another buyer is not affected; cancelling one frees a slot.
    await placeOrder(request(app), guestOrder(1), { pay: false }).then(({ order }) => cancelOrder(order));
    await cancelOrder(first.order);
    const again = await placeOrder(request(app), guestOrder(1, email), { pay: false });
    for (const o of [...others, again]) await cancelOrder(o.order);
    expect(await stock()).toBe(before);
  });

  it('adds up an item listed twice, and refuses more than 10 of one item', async () => {
    const before = await stock();
    const twice = { ...guestOrder(), items: [{ variantId, quantity: 2 }, { variantId, quantity: 3 }] };
    const { order } = await placeOrder(request(app), twice, { pay: false });
    expect(order.items).toHaveLength(1);
    expect(order.items[0].quantity).toBe(5);
    expect(await stock()).toBe(before - 5);
    await cancelOrder(order);

    const tooMany = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send({ ...guestOrder(), items: [{ variantId, quantity: 6 }, { variantId, quantity: 6 }] });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.code).toBe('TOO_MANY_OF_ONE_ITEM');
    expect(await stock()).toBe(before);
  });

  it('rate-limits placing orders, "I have paid" checks and cancelling', async () => {
    const placed = await request(app).post('/api/orders').set('Idempotency-Key', checkoutKey()).send(guestOrder(1));
    expect(placed.headers['ratelimit-policy']).toBeTruthy();
    const { order, payment } = placed.body;
    expect((await request(app).post(`/api/payments/${payment.id}/check`).send({ token: order.accessToken })).headers['ratelimit-policy']).toBeTruthy();
    expect((await request(app).post(`/api/payments/${payment.id}/cancel`).send({ token: order.accessToken })).headers['ratelimit-policy']).toBeTruthy();
    expect((await cancelOrder(order)).headers['ratelimit-policy']).toBeTruthy();
  });
});
