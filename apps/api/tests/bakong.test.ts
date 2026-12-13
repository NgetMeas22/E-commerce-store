import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/lib/prisma.js';
import { buildKhqr, crc16, KhqrError, khqrMd5, readKhqr, type KhqrInput } from '../src/modules/payments/khqr.js';
import { AUTO_CHECK_AT_S, bakongDay, bakongProvider, budgetCap, interpretCheck, MAX_TAPS } from '../src/modules/payments/bakong.js';
import { GIVE_UP_UNVERIFIED_MS, LATE_CHECK_GRACE_MS, lateCheckCancelledPayments, refreshPayment, refundOrder, setCheckoutProviderForTests } from '../src/modules/payments/service.js';
import { placeOrder } from './helpers.js';

/* ---------- KHQR string ---------- */

const created = new Date(1796531752333);
const expires = new Date(1796531752333 + 10 * 60_000);
const base = { createdAt: created, expiresAt: expires } as const;
/** The SDK's own tests compare everything before the timestamps and CRC (the last 46 characters). */
const head = (qr: string) => qr.slice(0, -46);

describe('KHQR', () => {
  // Expected strings copied from the official SDK's test suite (bakong-khqr 1.0.20, individualGenerate / merchantGenerate).
  const vectors: { name: string; input: Omit<KhqrInput, 'createdAt' | 'expiresAt'>; sdk: string }[] = [
    {
      name: 'individual, USD 1 with a bill number',
      input: { account: { type: 'individual', accountId: 'jonhsmith@nbcq' }, merchantName: 'Jonh Smith', merchantCity: 'PHNOM PENH', currency: 'USD', amountCents: 100, billNumber: 'INV-2021-07-65822' },
      sdk: '00020101021229180014jonhsmith@nbcq520459995303840540115802KH5910Jonh Smith6010PHNOM PENH62210117INV-2021-07-65822',
    },
    {
      name: 'individual, KHR 50000 with a store label',
      input: { account: { type: 'individual', accountId: 'jonhsmith@nbcq' }, merchantName: 'Jonh Smith', merchantCity: 'Phnom Penh', currency: 'KHR', amountCents: 5_000_000, storeLabel: 'BKK-1' },
      sdk: '00020101021229180014jonhsmith@nbcq5204599953031165405500005802KH5910Jonh Smith6010Phnom Penh62090305BKK-1',
    },
    {
      name: 'individual, every additional field',
      input: { account: { type: 'individual', accountId: 'jonhsmith@nbcq' }, merchantName: 'Jonh Smith', merchantCity: 'Siam Reap', currency: 'KHR', amountCents: 5_000_000, mobileNumber: '85512345678', billNumber: 'INV-2021-07-65822', storeLabel: 'BKK-1', terminalLabel: '012345' },
      sdk: '00020101021229180014jonhsmith@nbcq5204599953031165405500005802KH5910Jonh Smith6009Siam Reap62550117INV-2021-07-658220211855123456780305BKK-10706012345',
    },
    {
      name: 'merchant account, KHR',
      input: { account: { type: 'merchant', accountId: 'jonhsmith@devb', merchantId: '123456', acquiringBank: 'Dev Bank' }, merchantName: 'Jonh Smith', merchantCity: 'Siam Reap', currency: 'KHR', amountCents: 5_000_000, mobileNumber: '85512345678', billNumber: 'INV-2021-07-65822', storeLabel: 'BKK-1', terminalLabel: '012345' },
      sdk: '00020101021230400014jonhsmith@devb01061234560208Dev Bank5204599953031165405500005802KH5910Jonh Smith6009Siam Reap62550117INV-2021-07-658220211855123456780305BKK-10706012345',
    },
    {
      name: 'merchant account, USD 10',
      input: { account: { type: 'merchant', accountId: 'jonhsmith@devb', merchantId: '123456', acquiringBank: 'Dev Bank' }, merchantName: 'Jonh Smith', merchantCity: 'Phnom Penh', currency: 'USD', amountCents: 1000, mobileNumber: '85512345678', billNumber: 'INV-2021-07-65822', storeLabel: 'BKK-1' },
      sdk: '00020101021230400014jonhsmith@devb01061234560208Dev Bank5204599953038405402105802KH5910Jonh Smith6010Phnom Penh62450117INV-2021-07-658220211855123456780305BKK-1',
    },
  ];

  it.each(vectors)('matches the official SDK: $name', ({ input, sdk }) => {
    const qr = buildKhqr({ ...input, ...base });
    expect(head(qr)).toBe(sdk);
    // Then the timestamps and a valid CRC.
    expect(qr.slice(-46)).toBe(`99340013${created.getTime()}0113${expires.getTime()}6304${crc16(qr.slice(0, -4))}`);
    expect(readKhqr(qr)['99.01']).toBe(String(expires.getTime()));
  });

  it('writes amounts the way the SDK does', () => {
    const amount = (currency: 'USD' | 'KHR', amountCents: number) =>
      readKhqr(buildKhqr({ ...base, account: { type: 'individual', accountId: 'a@b' }, merchantName: 'KRAMA', merchantCity: 'Phnom Penh', currency, amountCents }))['54'];
    // SDK amount tests: 1.12 → "1.12", 1000 → "1000", 100.11 → "100.11", 9999999999.99 → "9999999999.99"; KHR 10000 → "10000".
    expect(amount('USD', 112)).toBe('1.12');
    expect(amount('USD', 100_000)).toBe('1000');
    expect(amount('USD', 10_011)).toBe('100.11');
    expect(amount('USD', 999_999_999_999)).toBe('9999999999.99');
    expect(amount('USD', 4550)).toBe('45.50');
    expect(amount('USD', 5)).toBe('0.05');
    expect(amount('KHR', 1_000_000)).toBe('10000');
  });

  it('uses the standard CRC and reads the SDK’s own example', () => {
    expect(crc16('123456789')).toBe('29B1'); // CRC-16/CCITT-FALSE check value
    // The example KHQR from the SDK's README.
    const example = '00020101021230190015john_smith@devb5204599953038405405500.05802KH5910John Smith6010Phnom Penh62640111Invoice#0690314Coffee Khlaing0727Cooooooooooooooooooounter 299340013172734056490701131727340624907630458D8';
    expect(readKhqr(example)).toMatchObject({ '30.00': 'john_smith@devb', '54': '500.0', '59': 'John Smith', '62.01': 'Invoice#069' });
    expect(() => readKhqr(example.slice(0, -1) + '9')).toThrow(KhqrError);
    expect(khqrMd5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
  });

  it('refuses what bank apps would refuse', () => {
    const ok = { ...base, account: { type: 'individual', accountId: 'shop@aclb' }, merchantName: 'KRAMA', merchantCity: 'Phnom Penh', currency: 'USD', amountCents: 100 } as const;
    expect(() => buildKhqr({ ...ok, account: { type: 'individual', accountId: 'no-bank-part' } })).toThrow(/name@bank/);
    expect(() => buildKhqr({ ...ok, merchantName: 'A name that is far too long for KHQR' })).toThrow(/merchantName/);
    expect(() => buildKhqr({ ...ok, amountCents: 0 })).toThrow(/amount/);
    expect(() => buildKhqr({ ...ok, currency: 'KHR', amountCents: 150 })).toThrow(/whole riel/);
    expect(() => buildKhqr({ ...ok, expiresAt: new Date(created.getTime() - 1) })).toThrow(/expire/);
  });
});

/* ---------- Bakong's answers ---------- */

// Sample responses from NBC's "Bakong QR Pay Integration" document (check_transaction_by_md5).
const FOUND = {
  responseCode: 0,
  responseMessage: 'Getting transaction successfully.',
  data: { hash: '8465d722d7d5065f2886f0a474a4d34dc6a7855355b611836f7b6111228893e9', fromAccountId: 'rieu_dhqj_1984@devb', toAccountId: 'bridge_account@devb', currency: 'USD', amount: 1.0, description: 'testing bakong generator' },
};
const NOT_FOUND = { data: null, errorCode: 1, responseCode: 1, responseMessage: 'Transaction could not be found. Please check and try again.' };
const FAILED = { data: null, errorCode: 1, responseCode: 1, responseMessage: 'Transaction failed.' };

describe('Bakong check_transaction_by_md5 answers', () => {
  it('maps found, not found and failed', () => {
    expect(interpretCheck(FOUND, 'p1')).toMatchObject({ state: 'succeeded', eventId: `bakong:${FOUND.data.hash}`, amountCents: 100, currency: 'USD', method: 'khqr' });
    expect(interpretCheck(NOT_FOUND, 'p1')).toEqual({ state: 'pending' });
    // The same QR can still be paid until it expires, so a failed attempt is not the end.
    expect(interpretCheck(FAILED, 'p1')).toEqual({ state: 'pending' });
    expect(interpretCheck({ ...FAILED, errorCode: 3 }, 'p1')).toEqual({ state: 'pending' });
    // Answers that prove nothing are marked so: an expired payment is never closed on them.
    expect(interpretCheck({ responseCode: 0, data: { hash: 'h', amount: 'abc', currency: 'USD' } }, 'p1')).toEqual({ state: 'pending', unverified: true });
    expect(interpretCheck({ responseCode: 7 }, 'p1')).toEqual({ state: 'pending', unverified: true });
    expect(interpretCheck({ responseCode: 0, data: { hash: 'h', amount: 12.34, currency: 'usd', acknowledgedDateMs: 1796531800000 } }, 'p1')).toMatchObject({ amountCents: 1234, currency: 'USD', paidAt: new Date(1796531800000) });
  });
});

/* ---------- Checkout with Bakong (its API mocked) ---------- */

const app = createApp();
const saved = { ...config.payments.bakong };
const USAGE = { provider: 'bakong:krama_test@aclb' } as const;
let variantId = '';
let fetchSpy: ReturnType<typeof vi.spyOn<typeof globalThis, 'fetch'>>;

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const guestOrder = () => ({
  email: `bakong-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@bakong.test`,
  items: [{ variantId, quantity: 1 }],
  shipping: { fullName: 'KHQR Tester', line1: '1 Test Street', city: 'Phnom Penh', postalCode: '12000', country: 'Cambodia' },
});
type Placed = { order: { id: string; number: string; accessToken: string; totalCents: number }; payment: { id: string; expiresAt: string; instructions: Record<string, unknown> } };
const place = async () => {
  setCheckoutProviderForTests(bakongProvider);
  return (await placeOrder(request(app), guestOrder(), { pay: false })) as unknown as Placed;
};
/** The checkout page's refresh. */
const poll = ({ order, payment }: Placed) => request(app).get(`/api/payments/${payment.id}?token=${order.accessToken}`);
/** The "I've paid" button. */
const tap = ({ order, payment }: Placed) => request(app).post(`/api/payments/${payment.id}/check`).send({ token: order.accessToken });
const used = async () => (await prisma.providerUsage.findUnique({ where: { provider_day: { provider: USAGE.provider, day: bakongDay() } } }))?.count ?? 0;
const setUsed = (count: number) =>
  prisma.providerUsage.upsert({ where: { provider_day: { provider: USAGE.provider, day: bakongDay() } }, create: { ...USAGE, day: bakongDay(), count }, update: { count } });
/** Move a payment back in time: created `createdAgo` s ago, last checked `checkedAgo` s ago. */
async function rewind(paymentId: string, { createdAgo, checkedAgo }: { createdAgo?: number; checkedAgo?: number }) {
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const data = (p.providerData ?? {}) as { checks?: Record<string, number> };
  await prisma.payment.update({
    where: { id: paymentId },
    data: {
      ...(createdAgo !== undefined ? { createdAt: new Date(Date.now() - createdAgo * 1000) } : {}),
      ...(checkedAgo !== undefined ? { providerData: { ...data, checks: { ...data.checks, last: Date.now() - checkedAgo * 1000 } } } : {}),
    },
  });
}
const expire = (paymentId: string, agoMs = 1000) => prisma.payment.update({ where: { id: paymentId }, data: { expiresAt: new Date(Date.now() - agoMs) } });
const row = (paymentId: string) => prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: true } });

beforeAll(async () => {
  Object.assign(config.payments.bakong, {
    apiBase: 'https://bakong.example.test', accountId: 'krama_test@aclb', token: 'test-token', merchantName: 'KRAMA', merchantCity: 'Phnom Penh',
    accountType: 'individual', merchantId: '', acquiringBank: '', sandbox: false, dailyLimit: 100,
  });
  await prisma.providerUsage.deleteMany({ where: USAGE });
  const tops = await prisma.category.findUniqueOrThrow({ where: { slug: 'tops' } });
  const product = await prisma.product.create({
    data: {
      name: 'Test KHQR Tee', slug: 'test-khqr-tee', description: 'A tee that only the Bakong tests buy.', priceCents: 2550, art: 'tee', categoryId: tops.id,
      variants: { create: [{ color: 'Black', colorHex: '#111111', size: 'M', stock: 30, sku: 'TEST-KHQR-TEE-M' }] },
    },
    include: { variants: true },
  });
  variantId = product.variants[0]!.id;
});

beforeEach(async () => {
  config.payments.bakong.dailyLimit = 100;
  await prisma.providerUsage.deleteMany({ where: USAGE });
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => reply(200, NOT_FOUND));
});

afterEach(() => {
  setCheckoutProviderForTests(undefined);
  fetchSpy.mockRestore();
});

afterAll(async () => {
  Object.assign(config.payments.bakong, saved);
  await prisma.providerUsage.deleteMany({ where: USAGE });
  await prisma.order.deleteMany({ where: { email: { endsWith: '@bakong.test' } } });
  await prisma.product.deleteMany({ where: { slug: 'test-khqr-tee' } });
  await prisma.$disconnect();
});

describe('checkout with Bakong KHQR', () => {
  it('shows a KHQR for the exact order; "I have paid" asks Bakong, the page refresh does not; paid only on the exact amount', async () => {
    const placed = await place();
    const { order, payment } = placed;

    // The code carries the shop's account, the order total, the order number and the payment's expiry.
    expect(payment.instructions).toMatchObject({ type: 'khqr', merchantName: 'KRAMA', image: expect.stringMatching(/^data:image\/png;base64,/) });
    const qr = payment.instructions.qr as string;
    const total = (order.totalCents / 100).toFixed(order.totalCents % 100 ? 2 : 0);
    expect(readKhqr(qr)).toMatchObject({ '01': '12', '29.00': 'krama_test@aclb', '53': '840', '54': total, '59': 'KRAMA', '62.01': order.number, '99.01': String(new Date(payment.expiresAt).getTime()) });
    expect((await row(payment.id)).providerRef).toBe(khqrMd5(qr));

    // The checkout page refreshing every few seconds costs no Bakong requests.
    for (let i = 0; i < 3; i++) {
      expect((await poll(placed)).body).toMatchObject({ order: { status: 'PENDING' }, confirm: { canConfirm: true, retryAfterSeconds: 0, lastCheckedAt: null } });
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    // "I've paid": one request, with the md5 and the token.
    const first = await tap(placed);
    expect(first.body).toMatchObject({ checked: true, order: { status: 'PENDING' }, confirm: { canConfirm: true } });
    expect(first.body.confirm.retryAfterSeconds).toBeGreaterThan(5);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://bakong.example.test/v1/check_transaction_by_md5');
    expect(init).toMatchObject({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }) });
    expect(JSON.parse(String(init!.body))).toEqual({ md5: khqrMd5(qr) });

    // Tapping again right away doesn't ask again.
    expect((await tap(placed)).body).toMatchObject({ checked: false });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(await used()).toBe(1);

    // A little later the payment has arrived for the exact amount.
    await rewind(payment.id, { checkedAgo: 10 });
    fetchSpy.mockImplementation(async () => reply(200, { ...FOUND, data: { ...FOUND.data, hash: `hash-${payment.id}`, amount: order.totalCents / 100 } }));
    const paid = await tap(placed);
    expect(paid.body).toMatchObject({ checked: true, order: { status: 'PAID' }, payment: { status: 'SUCCEEDED', method: 'khqr' }, confirm: null });
    expect(await used()).toBe(2);
  });

  it('caps "I have paid" checks per payment', async () => {
    const placed = await place();
    for (let i = 0; i < MAX_TAPS; i++) {
      await rewind(placed.payment.id, { checkedAgo: 10 });
      expect((await tap(placed)).body.checked).toBe(true);
    }
    await rewind(placed.payment.id, { checkedAgo: 10 });
    expect((await tap(placed)).body).toMatchObject({ checked: false, confirm: { canConfirm: false } });
    expect(fetchSpy).toHaveBeenCalledTimes(MAX_TAPS);
  });

  it('checks on its own only a few times while the page is open, and once at expiry before cancelling', async () => {
    const placed = await place();
    const { payment } = placed;

    // First automatic check once the first moment has passed; refreshing again doesn't repeat it.
    await rewind(payment.id, { createdAgo: AUTO_CHECK_AT_S[0]! + 1 });
    await poll(placed);
    await poll(placed);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // The page was closed for a while: one check catches up, not one per missed moment.
    await rewind(payment.id, { createdAgo: AUTO_CHECK_AT_S[2]! + 5, checkedAgo: 60 });
    await poll(placed);
    await rewind(payment.id, { checkedAgo: 60 });
    await poll(placed);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Time is up: one last check, then the order is cancelled and the stock goes back.
    await expire(payment.id);
    await refreshPayment(payment.id, null, 'final');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const done = await row(payment.id);
    expect(done.status).toBe('EXPIRED');
    expect(done.order.status).toBe('CANCELLED');
  });

  it('rations the daily budget and never cancels an order it could not check', async () => {
    expect([budgetCap('auto', 100), budgetCap('tap', 100), budgetCap('final', 100)]).toEqual([75, 95, 100]);
    config.payments.bakong.dailyLimit = 10; // automatic checks up to 5, taps up to 8, expiry checks up to 10
    const placed = await place();
    const { payment } = placed;

    // Automatic checks have used their share: the page refresh stops asking, "I've paid" still works.
    await setUsed(5);
    await rewind(payment.id, { createdAgo: AUTO_CHECK_AT_S[0]! + 1 });
    await poll(placed);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await tap(placed)).body.checked).toBe(true);
    expect(await used()).toBe(6);

    // Nothing left today: the expired order is kept, not cancelled...
    await setUsed(10);
    await expire(payment.id);
    await refreshPayment(payment.id, null, 'final');
    expect((await row(payment.id)).status).toBe('PENDING');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // ...and checked as soon as there is budget again.
    await setUsed(0);
    await refreshPayment(payment.id, null, 'final');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect((await row(payment.id)).status).toBe('EXPIRED');

    // After a day without an answer it is closed, flagged for staff to check their account.
    const stuck = await place();
    await setUsed(10);
    await expire(stuck.payment.id, GIVE_UP_UNVERIFIED_MS + 60_000);
    await refreshPayment(stuck.payment.id, null, 'final');
    expect(await row(stuck.payment.id)).toMatchObject({ status: 'EXPIRED', failureCode: 'EXPIRED_UNVERIFIED', reviewReason: expect.stringMatching(/Could not confirm/) });
  });

  it('never marks an order paid on a wrong amount, a rejected token, the quota or an outage', async () => {
    const placed = await place();
    const { payment } = placed;

    // Wrong amount: flagged for staff, not paid.
    fetchSpy.mockImplementation(async () => reply(200, { ...FOUND, data: { ...FOUND.data, hash: `short-${payment.id}`, amount: 1.0 } }));
    expect((await tap(placed)).body.order.status).toBe('PENDING');
    expect((await row(payment.id)).reviewReason).toMatch(/expects/);

    // Expired token, refused (server outside Cambodia), Bakong down: still pending, never paid, never failed.
    const answers = [() => Promise.resolve(reply(401, {})), () => Promise.resolve(reply(403, {})), () => Promise.resolve(reply(500, {})), () => Promise.reject(new Error('ECONNRESET'))];
    for (const answer of answers) {
      await rewind(payment.id, { checkedAgo: 10 });
      fetchSpy.mockImplementation(answer);
      const res = await tap(placed);
      expect(res.status).toBe(200);
      expect(res.body.payment.status).toBe('PENDING');
    }

    // Bakong says the quota is used up: no more requests today.
    await rewind(payment.id, { checkedAgo: 10 });
    fetchSpy.mockImplementation(async () => reply(429, {}));
    await tap(placed);
    expect(await used()).toBe(config.payments.bakong.dailyLimit);
    const calls = fetchSpy.mock.calls.length;
    await rewind(payment.id, { checkedAgo: 10 });
    expect((await tap(placed)).body.checked).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(calls);

    // An expiry check that got no answer keeps the order and waits before asking again.
    await prisma.providerUsage.deleteMany({ where: USAGE });
    fetchSpy.mockRejectedValue(new Error('timeout'));
    await expire(payment.id);
    await refreshPayment(payment.id, null, 'final');
    await refreshPayment(payment.id, null, 'final');
    expect(fetchSpy).toHaveBeenCalledTimes(calls + 1);
    expect((await row(payment.id)).status).toBe('PENDING');
  });
});

describe('cancelled KHQR payments are checked once more after they expire', () => {
  /** The customer's "Cancel payment" button. */
  const cancel = ({ order, payment }: Placed) => request(app).post(`/api/payments/${payment.id}/cancel`).send({ token: order.accessToken });
  /** Forget when the last expiry-tier check failed, so the next one may ask Bakong straight away. */
  const forgetFailedCheck = async (paymentId: string) => {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const data = (p.providerData ?? {}) as { checks?: Record<string, number> };
    await prisma.payment.update({ where: { id: paymentId }, data: { providerData: { ...data, checks: { ...data.checks, lastFinal: 0 } } } });
  };
  const paidWith = (placed: Placed) => reply(200, { ...FOUND, data: { ...FOUND.data, hash: `late-${placed.payment.id}`, amount: placed.order.totalCents / 100 } });
  const reviews = (orderId: string) => prisma.auditLog.count({ where: { action: 'payment.review_needed', entityId: orderId } });

  it('finds money paid with a saved QR after the customer cancelled, keeps the order cancelled and flags a refund', async () => {
    const placed = await place();
    expect((await cancel(placed)).body.order.status).toBe('CANCELLED');
    const calls = fetchSpy.mock.calls.length;

    // Not before the QR has expired (it can still be paid until then).
    await lateCheckCancelledPayments();
    expect(fetchSpy).toHaveBeenCalledTimes(calls);

    // The customer paid with the saved QR anyway: found after expiry, flagged for staff.
    await expire(placed.payment.id, LATE_CHECK_GRACE_MS + 1000);
    fetchSpy.mockImplementation(async () => paidWith(placed));
    await lateCheckCancelledPayments();
    const after = await row(placed.payment.id);
    expect(after).toMatchObject({ status: 'SUCCEEDED', reviewReason: expect.stringMatching(/Refund the customer/) });
    expect(after.lateCheckedAt).not.toBeNull();
    expect(after.order.status).toBe('CANCELLED');
    expect(await reviews(placed.order.id)).toBe(1);

    // Asked once only; staff record the refund they made from the bank app.
    await lateCheckCancelledPayments();
    expect(fetchSpy).toHaveBeenCalledTimes(calls + 1);
    await refundOrder(placed.order.id, null, { reason: 'Paid after cancelling', manual: true });
    expect((await row(placed.payment.id)).status).toBe('REFUNDED');
  });

  it('cancels at once while Bakong cannot be asked, then checks again until it gets an answer', async () => {
    const placed = await place();
    fetchSpy.mockRejectedValue(new Error('ECONNRESET'));
    expect((await cancel(placed)).body.order.status).toBe('CANCELLED');
    await expire(placed.payment.id, LATE_CHECK_GRACE_MS + 1000);

    // Still no answer: kept for a later run.
    await forgetFailedCheck(placed.payment.id);
    await lateCheckCancelledPayments();
    expect((await row(placed.payment.id)).lateCheckedAt).toBeNull();

    // Bakong answers "not paid": done, nothing flagged.
    fetchSpy.mockImplementation(async () => reply(200, NOT_FOUND));
    await forgetFailedCheck(placed.payment.id);
    await lateCheckCancelledPayments();
    const after = await row(placed.payment.id);
    expect(after).toMatchObject({ status: 'CANCELLED', reviewReason: null });
    expect(after.lateCheckedAt).not.toBeNull();
    expect(await reviews(placed.order.id)).toBe(0);
  });

  it('flags the payment for staff when Bakong could not be asked for a day', async () => {
    const placed = await place();
    await cancel(placed);
    await setUsed(config.payments.bakong.dailyLimit);
    await expire(placed.payment.id, GIVE_UP_UNVERIFIED_MS + 60_000);
    await lateCheckCancelledPayments();
    const after = await row(placed.payment.id);
    expect(after).toMatchObject({ status: 'CANCELLED', reviewReason: expect.stringMatching(/could not be asked/) });
    expect(after.lateCheckedAt).not.toBeNull();
    expect(await reviews(placed.order.id)).toBe(1);
  });

  it('asks Bakong when cancelling from the "I have paid" share, never the share kept for expiry checks', async () => {
    const placed = await place();
    await setUsed(budgetCap('tap'));
    expect((await cancel(placed)).body.order.status).toBe('CANCELLED');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await used()).toBe(budgetCap('tap'));

    // With budget left, a cancel asks, and doesn't count as one of the customer's "I've paid" taps.
    await setUsed(0);
    const next = await place();
    await cancel(next);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const checks = ((await row(next.payment.id)).providerData as { checks: { taps: number } }).checks;
    expect(checks.taps).toBe(0);
  });

  it('leaves demo payments alone (nothing can be paid once they are cancelled)', async () => {
    const { order, payment } = await placeOrder(request(app), guestOrder(), { pay: false });
    await request(app).post(`/api/payments/${payment.id}/cancel`).send({ token: order.accessToken });
    await expire(payment.id, LATE_CHECK_GRACE_MS + 1000);
    await lateCheckCancelledPayments();
    expect((await row(payment.id)).lateCheckedAt).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
