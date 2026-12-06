import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { setAssistantModelForTests, tidyReply, type AssistantModel, type ModelTurn } from '../src/modules/assistant/agent.js';
import { adminToolsFor, maskEmail, runAdminTool, type AdminContext } from '../src/modules/assistant/admin-tools.js';
import { scrub } from '../src/modules/assistant/insights.js';
import { browser, loginAs, placeOrder, type Agent } from './helpers.js';

const app = createApp();
let admin: Agent;
let staff: Agent;
let customer: Agent;
let variantId = '';
let paidOrder: { id: string; number: string; email: string } = { id: '', number: '', email: '' };

const ctxFor = (role: AdminContext['role']): AdminContext => ({ userId: 'u', role, locale: 'en', actions: [], gapsNoted: 0 });

type Input = Parameters<AssistantModel>[0];
const call = (name: string, args: Record<string, unknown> = {}): ModelTurn => ({ parts: [], text: '', calls: [{ id: `call-${name}`, name, args }] });
const calls = (...list: [string, Record<string, unknown>][]): ModelTurn => ({ parts: [], text: '', calls: list.map(([name, args], i) => ({ id: `c${i}`, name, args })) });
const say = (text: string): ModelTurn => ({ parts: [{ text }], text, calls: [] });
function scripted(...steps: ((input: Input) => ModelTurn)[]) {
  const seen: Input[] = [];
  setAssistantModelForTests(async (input) => {
    seen.push(JSON.parse(JSON.stringify(input)));
    return steps[Math.min(seen.length - 1, steps.length - 1)]!(input);
  });
  return seen;
}
function lastResults(input: Input) {
  const parts = input.contents[input.contents.length - 1]!.parts ?? [];
  return parts.map((p) => (p.functionResponse?.response as { result: Record<string, unknown> }).result);
}
const ask = (agent: Agent, text: string) => agent.post('/api/assistant/admin/chat').send({ locale: 'en', messages: [{ role: 'user', text }] });

beforeAll(async () => {
  admin = (await loginAs(app, 'admin@krama.shop', 'Admin123!')).agent;
  staff = (await loginAs(app, 'staff@krama.shop', 'Staff1234!')).agent;
  customer = (await loginAs(app, 'demo@krama.shop', 'Demo1234!')).agent;
  const tops = await prisma.category.findUniqueOrThrow({ where: { slug: 'tops' } });
  const product = await prisma.product.create({
    data: {
      name: 'Test Admin Krama Tee', slug: 'test-admin-krama-tee', description: 'A tee only the team-assistant tests use.', priceCents: 3000, art: 'tee', categoryId: tops.id,
      variants: { create: [{ color: 'Black', colorHex: '#111111', size: 'M', stock: 2, sku: 'TEST-AK-TEE-M' }, { color: 'Black', colorHex: '#111111', size: 'L', stock: 40, sku: 'TEST-AK-TEE-L' }] },
    },
    include: { variants: true },
  });
  variantId = product.variants.find((v) => v.size === 'L')!.id;
  const placed = await placeOrder(request(app), {
    email: 'jane.team@krama-admin.test',
    items: [{ variantId, quantity: 1 }],
    shipping: { fullName: 'Jane Team', line1: '1 Test Street', city: 'Phnom Penh', postalCode: '12000', country: 'Cambodia' },
  });
  paidOrder = { id: placed.order.id, number: placed.order.number, email: 'jane.team@krama-admin.test' };
});

afterEach(() => setAssistantModelForTests(null));

afterAll(async () => {
  await prisma.order.deleteMany({ where: { email: { endsWith: '@krama-admin.test' } } });
  await prisma.product.deleteMany({ where: { slug: 'test-admin-krama-tee' } });
  await prisma.assistantGap.deleteMany({ where: { topic: { startsWith: 'test ' } } });
  await prisma.assistantFeedback.deleteMany({ where: { question: { startsWith: 'TEST' } } });
  await prisma.$disconnect();
});

describe('Krama for the team: access and role', () => {
  it('is for the back office only', async () => {
    scripted(() => say('hi'));
    expect((await request(app).post('/api/assistant/admin/chat').send({ messages: [{ role: 'user', text: 'hi' }] })).status).toBe(401);
    expect((await ask(customer, 'hi')).status).toBe(403);
    expect((await ask(staff, 'hi')).status).toBe(200);
  });

  it('gives each role only the tools it may use, and says what it can’t see', async () => {
    const names = (role: AdminContext['role']) => adminToolsFor(role).map((t) => t.decl.name);
    expect(names('STAFF')).toEqual(['find_orders', 'order_detail', 'stock_report', 'product_detail', 'payments_overview', 'back_office_help', 'propose_action', 'note_gap']);
    expect(names('ADMIN')).toEqual(expect.arrayContaining(['sales_summary', 'top_products', 'customer_lookup', 'recent_activity', 'propose_action']));
    expect(names('CUSTOMER')).toEqual([]);

    const seen = scripted(() => say('ok'));
    await ask(staff, 'How much did we sell this week?');
    expect(seen[0]!.tools.map((t) => t.name)).not.toContain('sales_summary');
    expect(seen[0]!.system).toMatch(/role is Staff/);
    expect(seen[0]!.system).toMatch(/does NOT include: revenue and sales figures/);
    // Stray Greek or Cyrillic letters (a small-model slip) never reach the person.
    expect(tidyReply('នλέន Revenue  is   hidden')).toBe('នន Revenue is hidden');
    // Even a direct call is checked again.
    expect(await runAdminTool('sales_summary', { range: '7d' }, ctxFor('STAFF'))).toMatchObject({ error: expect.stringMatching(/role does not include/) });
  });
});

describe('Krama for the team: looking things up', () => {
  it('summarises sales for admins, with the period before', async () => {
    const r = (await runAdminTool('sales_summary', { range: '30d' }, ctxFor('ADMIN'))) as Record<string, unknown>;
    expect(r).toMatchObject({ range: '30d', revenueUsd: expect.any(Number), orders: expect.any(Number), previousPeriod: expect.any(Object), change: expect.any(Object) });
    expect(r.orders as number).toBeGreaterThan(0);
    const today = (await runAdminTool('sales_summary', { range: 'today' }, ctxFor('ADMIN'))) as { orders: number };
    expect(today.orders).toBeGreaterThanOrEqual(1); // the order placed in beforeAll
  });

  it('finds orders with masked emails, and tells which statuses an order can move to', async () => {
    const found = (await runAdminTool('find_orders', { query: paidOrder.number }, ctxFor('STAFF'))) as { total: number; orders: Record<string, unknown>[] };
    expect(found.total).toBe(1);
    expect(found.orders[0]).toMatchObject({ number: paidOrder.number, status: 'PAID', email: 'j•••@krama-admin.test', link: `/admin/orders?q=${paidOrder.number}` });
    expect(JSON.stringify(found)).not.toContain(paidOrder.email);
    const byEmail = (await runAdminTool('find_orders', { query: 'jane.team@' }, ctxFor('STAFF'))) as { total: number };
    expect(byEmail.total).toBeGreaterThanOrEqual(1);

    const detail = (await runAdminTool('order_detail', { number: paidOrder.number.toLowerCase() }, ctxFor('STAFF'))) as { canMoveTo: string[]; shipsTo: string };
    expect(detail.canMoveTo).toEqual(['SHIPPED', 'DELIVERED']);
    expect(detail.shipsTo).toBe('Phnom Penh, Cambodia');
    expect(JSON.stringify(detail)).not.toContain('1 Test Street');
    expect(maskEmail('someone@gmail.com')).toBe('s•••@gmail.com');
  });

  it('reports exact stock and products', async () => {
    const low = (await runAdminTool('stock_report', { query: 'Test Admin Krama', filter: 'low' }, ctxFor('STAFF'))) as { variants: Record<string, unknown>[] };
    expect(low.variants).toEqual([expect.objectContaining({ sku: 'TEST-AK-TEE-M', stock: 2 })]);
    const p = (await runAdminTool('product_detail', { query: 'test-admin-krama-tee' }, ctxFor('STAFF'))) as { products: Record<string, unknown>[] };
    expect(p.products[0]).toMatchObject({ name: 'Test Admin Krama Tee', visibleInStore: true, priceUsd: 30, unitsSoldLast30Days: 1 });
  });

  it('finds the right how-to guide for the role', async () => {
    const forStaff = (await runAdminTool('back_office_help', { topic: 'how do I refund an order' }, ctxFor('STAFF'))) as { guides?: { title: string }[] };
    expect(JSON.stringify(forStaff)).not.toMatch(/Refund an order/);
    const forAdmin = (await runAdminTool('back_office_help', { topic: 'how do I refund an order' }, ctxFor('ADMIN'))) as { guides: { title: string; link: string }[] };
    expect(forAdmin.guides[0]).toMatchObject({ title: 'Refund an order', link: '/admin/orders' });
    const stock = (await runAdminTool('back_office_help', { topic: 'change stock' }, ctxFor('STAFF'))) as { guides: { title: string }[] };
    expect(stock.guides[0]!.title).toMatch(/stock/i);
  });
});

describe('Krama for the team: changes need a person to confirm', () => {
  it('proposes changes without making them, and the normal endpoint applies them on Confirm', async () => {
    const seen = scripted(
      () =>
        calls(
          ['propose_action', { kind: 'order_status', orderNumber: paidOrder.number, status: 'SHIPPED' }],
          ['propose_action', { kind: 'set_stock', product: 'Test Admin Krama Tee', color: 'black', size: 'm', stock: 12 }],
          ['propose_action', { kind: 'product_visibility', product: 'test-admin-krama-tee', visible: false }],
        ),
      () => say('Check the changes below and press Confirm.'),
    );
    const res = await ask(staff, 'Ship the order, set the M to 12 and hide the tee');
    expect(res.status).toBe(200);
    // Staff may change orders and stock, not product visibility.
    expect(res.body.actions).toEqual([
      expect.objectContaining({ kind: 'order_status', orderNumber: paidOrder.number, from: 'PAID', to: 'SHIPPED' }),
      expect.objectContaining({ kind: 'set_stock', sku: 'TEST-AK-TEE-M', from: 2, to: 12 }),
    ]);
    expect(lastResults(seen[1]!)[2]).toMatchObject({ error: expect.stringMatching(/cannot show or hide/) });

    // Nothing changed yet.
    expect((await prisma.order.findUniqueOrThrow({ where: { id: paidOrder.id } })).status).toBe('PAID');
    const mVariant = await prisma.productVariant.findFirstOrThrow({ where: { sku: 'TEST-AK-TEE-M' } });
    expect(mVariant.stock).toBe(2);

    // Confirm = the browser calls the usual admin endpoints (their permission checks and audit log apply).
    const [ship, stock] = res.body.actions;
    expect((await staff.patch(`/api/admin/orders/${ship.orderId}`).send({ status: ship.to })).body.order.status).toBe('SHIPPED');
    expect((await staff.patch(`/api/admin/inventory/${stock.variantId}`).send({ stock: stock.to })).status).toBe(200);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: stock.variantId } })).stock).toBe(12);
  });

  it('refuses changes the rules don’t allow, and limits proposals per answer', async () => {
    const pending = await placeOrder(request(app), {
      email: 'pending.team@krama-admin.test',
      items: [{ variantId, quantity: 1 }],
      shipping: { fullName: 'Pending Team', line1: '1 Test Street', city: 'Phnom Penh', postalCode: '12000', country: 'Cambodia' },
    }, { pay: false });
    const ctx = ctxFor('ADMIN');
    expect(await runAdminTool('propose_action', { kind: 'order_status', orderNumber: pending.order.number, status: 'PAID' }, ctx)).toMatchObject({ error: expect.stringMatching(/only when the payment provider confirms/) });
    expect(await runAdminTool('propose_action', { kind: 'set_stock', product: 'Test Admin Krama Tee', color: 'Red', size: 'M', stock: 3 }, ctx)).toMatchObject({ error: expect.stringMatching(/comes in: Black M, Black L/) });
    expect(await runAdminTool('propose_action', { kind: 'product_visibility', product: 'Tee', visible: false }, ctx)).toMatchObject({ error: expect.stringMatching(/Several products match|No product/) });
    for (let i = 0; i < 3; i++) await runAdminTool('propose_action', { kind: 'set_stock', sku: 'TEST-AK-TEE-L', stock: 50 + i }, ctx);
    expect(ctx.actions).toHaveLength(3);
    expect(await runAdminTool('propose_action', { kind: 'set_stock', sku: 'TEST-AK-TEE-L', stock: 60 }, ctx)).toMatchObject({ error: expect.stringMatching(/At most 3/) });
  });
});

describe('Krama insights: unanswered questions and ratings', () => {
  it('notes questions it couldn’t answer, without personal details, once per topic', async () => {
    expect(scrub('Email me at jane@x.com or call 012 345 678, order KR-ABC1234, card 4111 1111 1111 1111')).toBe('Email me at [email] or call [phone], order [order], card [number]');
    scripted(() => call('note_gap', { topic: 'test kids sizes for jane@x.com', reason: 'product_missing' }), () => say('We don’t carry kids sizes yet.'));
    await browser(app).post('/api/assistant/chat').send({ locale: 'en', messages: [{ role: 'user', text: 'Do you have kids sizes?' }] });
    scripted(() => call('note_gap', { topic: 'test kids sizes for jane@x.com', reason: 'product_missing' }), () => say('No.'));
    await browser(app).post('/api/assistant/chat').send({ locale: 'en', messages: [{ role: 'user', text: 'Kids sizes?' }] });
    scripted(() => call('note_gap', { topic: 'test export to excel', reason: 'not_supported' }), () => say('The back office can’t export yet.'));
    await ask(admin, 'Can I export orders to Excel?');

    const gaps = await prisma.assistantGap.findMany({ where: { topic: { startsWith: 'test ' } } });
    expect(gaps.map((g) => [g.scope, g.topic, g.reason]).sort()).toEqual([
      ['admin', 'test export to excel', 'not_supported'],
      ['store', 'test kids sizes for [email]', 'product_missing'],
    ]);
  });

  it('takes ratings: a thumbs-down keeps the scrubbed question and answer, a thumbs-up keeps no text', async () => {
    const post = (agent: ReturnType<typeof browser> | Agent, body: Record<string, unknown>) => agent.post('/api/assistant/feedback').send(body);
    expect((await post(browser(app), { scope: 'store', rating: 1, locale: 'en', question: 'TEST up', answer: 'fine' })).status).toBe(201);
    expect((await post(browser(app), { scope: 'store', rating: -1, locale: 'km', question: 'TEST where is my order KR-ZZZ9999? me@mail.com', answer: 'I do not know', tools: ['track_order'] })).status).toBe(201);
    expect((await post(browser(app), { scope: 'admin', rating: -1, question: 'TEST' })).status).toBe(403);
    expect((await post(staff, { scope: 'admin', rating: -1, locale: 'en', question: 'TEST stock wrong', answer: 'x' })).status).toBe(201);
    expect((await post(browser(app), { scope: 'store', rating: 5 })).status).toBe(400);

    const down = await prisma.assistantFeedback.findFirstOrThrow({ where: { question: { startsWith: 'TEST where' } } });
    expect(down).toMatchObject({ question: 'TEST where is my order [order]? [email]', answer: 'I do not know', tools: ['track_order'] });
    expect(await prisma.assistantFeedback.count({ where: { question: 'TEST up' } })).toBe(0);
  });

  it('reports to admins, who mark things handled', async () => {
    expect((await staff.get('/api/admin/assistant/report')).status).toBe(403);
    const report = await admin.get('/api/admin/assistant/report?days=7');
    expect(report.status).toBe(200);
    expect(report.body.ratings.up).toBeGreaterThanOrEqual(1);
    expect(report.body.ratings.store.down).toBeGreaterThanOrEqual(1);
    const kids = report.body.gaps.find((g: { topic: string }) => g.topic === 'test kids sizes for [email]');
    expect(kids).toMatchObject({ scope: 'store', count: 1, reason: 'product_missing', ids: [expect.any(String)] });
    const down = report.body.downs.find((d: { question: string }) => d.question?.startsWith('TEST stock wrong'));
    expect(down).toMatchObject({ scope: 'admin' });

    const resolved = await admin.post('/api/admin/assistant/resolve').send({ gapIds: kids.ids, feedbackIds: [down.id] });
    expect(resolved.body).toEqual({ gaps: 1, feedback: 1 });
    const after = await admin.get('/api/admin/assistant/report?days=7');
    expect(after.body.gaps.some((g: { topic: string }) => g.topic === 'test kids sizes for [email]')).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: 'assistant.insights_resolved' } })).toBeGreaterThanOrEqual(1);
  });
});
