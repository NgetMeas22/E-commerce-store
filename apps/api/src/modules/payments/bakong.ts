import QRCode from 'qrcode';
import { config } from '../../config.js';
import { HttpError } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { prisma, type Payment, type Prisma } from '../../lib/prisma.js';
import { buildKhqr, KhqrError, khqrMd5, type KhqrAccount } from './khqr.js';
import type { CheckReason, ConfirmState, PaymentProvider, VerifiedPayment } from './provider.js';

/**
 * Bakong KHQR (National Bank of Cambodia). The customer scans a dynamic KHQR with any Cambodian bank app (ABA, ACLEDA,
 * Wing, Bakong…); the money goes straight to BAKONG_ACCOUNT_ID.
 *
 * - create(): builds a single-use KHQR for the order's exact amount, with the order number as bill number and the
 *   payment's expiry inside the code, so bank apps refuse it once time is up. Its md5 is the payment's providerRef.
 * - status(): asks Bakong's Open API, server to server, whether a transaction with that md5 exists
 *   (POST /v1/check_transaction_by_md5, Bearer token). Found → succeeded with the amount and currency Bakong reports
 *   (KRAMA rejects any mismatch). Not found or "failed" → pending (the same QR can still be paid until it expires).
 * - refund(): Bakong has no refund API for merchants. Staff send the money back from the bank app and record it in the
 *   back office ("already refunded outside KRAMA").
 *
 * Bakong tokens get a small daily request quota (100 by default), so requests are rationed:
 * - The checkout page polls KRAMA every few seconds, but that only reads the database. Bakong is asked when the customer
 *   taps "I've paid" (at least TAP_GAP_MS apart, MAX_TAPS per payment), at a few moments while the page is open
 *   (AUTO_CHECK_AT_S), before an order is cancelled, and once when the QR expires.
 * - Every request is counted per day (ProviderUsage, Cambodian calendar day). Automatic checks stop first, taps and
 *   cancels next, and the last share is kept for expiry checks. An expired payment that couldn't be checked is kept, not cancelled,
 *   and checked again later (service.refreshPayment).
 * Typical use: 1 request for a customer who taps "I've paid", up to 5 for one who leaves the page open without paying.
 */

/** Seconds after the QR is created when an automatic check runs, if the customer's checkout page is still open. */
export const AUTO_CHECK_AT_S = [30, 75, 150, 300];
/** "I've paid" taps: at least this far apart (also the minimum between any two checks), at most this many per payment. */
export const TAP_GAP_MS = 8_000;
export const MAX_TAPS = 6;
/** An expiry check that got no usable answer (Bakong down, request limit) is retried after this long. */
const FINAL_RETRY_MS = 10 * 60_000;
const CHECK_TIMEOUT_MS = 8000;

type Tier = 'auto' | 'tap' | 'final';
type Checks = { auto: number; taps: number; last: number; lastFinal: number };

/** Bakong's answer to check_transaction_by_md5 (only the fields KRAMA reads). */
type BakongCheck = {
  responseCode?: number;
  responseMessage?: string;
  errorCode?: number | null;
  data?: {
    hash?: string;
    fromAccountId?: string;
    toAccountId?: string;
    currency?: string;
    amount?: number | string;
    description?: string;
    createdDateMs?: number;
    acknowledgedDateMs?: number;
  } | null;
};

function account(): KhqrAccount {
  const b = config.payments.bakong;
  return b.accountType === 'merchant'
    ? { type: 'merchant', accountId: b.accountId, merchantId: b.merchantId, acquiringBank: b.acquiringBank }
    : { type: 'individual', accountId: b.accountId, ...(b.acquiringBank ? { acquiringBank: b.acquiringBank } : {}) };
}

/* ---------- Daily request budget ---------- */

/** Today's date in Cambodia, when the daily quota is assumed to reset. */
export const bakongDay = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(at);
const usageKey = () => `bakong:${config.payments.bakong.accountId}`;

/** The highest count each kind of check may bring today's usage to: automatic checks stop first, expiry checks last. */
export function budgetCap(tier: Tier, limit = config.payments.bakong.dailyLimit) {
  if (tier === 'auto') return limit - Math.max(5, Math.round(limit * 0.25));
  if (tier === 'tap') return limit - Math.max(2, Math.round(limit * 0.05));
  return limit;
}

/** Claim one request from today's budget (atomically); false when this kind of check has used its share. */
async function spend(tier: Tier) {
  const cap = budgetCap(tier);
  if (cap < 1) return false;
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "ProviderUsage" ("provider", "day", "count", "updatedAt") VALUES (${usageKey()}, ${bakongDay()}, 1, now())
    ON CONFLICT ("provider", "day") DO UPDATE SET "count" = "ProviderUsage"."count" + 1, "updatedAt" = now()
    WHERE "ProviderUsage"."count" < ${cap}
    RETURNING "count"`;
  if (!rows.length) {
    logger.warn({ tier, cap }, `Bakong daily request budget reached for ${tier} checks (BAKONG_DAILY_LIMIT=${config.payments.bakong.dailyLimit})`);
    return false;
  }
  const used = Number(rows[0]!.count);
  if (used === budgetCap('auto')) logger.warn(`Bakong: ${used} of ${config.payments.bakong.dailyLimit} requests used today. Automatic checks pause; "I've paid" and expiry checks continue.`);
  return true;
}

/** Bakong said the quota is used up: stop asking until tomorrow. */
async function markExhausted() {
  const where = { provider_day: { provider: usageKey(), day: bakongDay() } };
  const limit = config.payments.bakong.dailyLimit;
  await prisma.providerUsage.upsert({ where, create: { provider: usageKey(), day: bakongDay(), count: limit }, update: { count: limit } });
}

/** Requests used today, for the back office. */
export async function bakongUsage() {
  const row = await prisma.providerUsage.findUnique({ where: { provider_day: { provider: usageKey(), day: bakongDay() } } });
  return { provider: 'bakong', day: bakongDay(), used: row?.count ?? 0, limit: config.payments.bakong.dailyLimit, autoChecksUntil: budgetCap('auto') };
}

/* ---------- When to ask ---------- */

function checksOf(p: Payment): Checks {
  const data = (p.providerData ?? {}) as { checks?: Partial<Checks> };
  return { auto: 0, taps: 0, last: 0, lastFinal: 0, ...data.checks };
}

type Plan = { tier: Tier; dueAuto?: number; tap?: boolean };

/** Whether this call should really ask Bakong, and which share of the budget it uses. */
function decide(p: Payment, reason: CheckReason, now = Date.now()): Plan | null {
  const c = checksOf(p);
  if (reason === 'final') return c.lastFinal && now - c.lastFinal < FINAL_RETRY_MS ? null : { tier: 'final' };
  if (now - c.last < TAP_GAP_MS) return null; // just asked: the answer is a few seconds old at most
  // Cancelling shares the "I've paid" budget, so cancels (anyone can place and cancel orders) can never use up the
  // share kept for expiry checks. Unchecked, the order is still cancelled: it is checked again after it expires.
  if (reason === 'cancel') return { tier: 'tap' };
  if (reason === 'confirm') return c.taps < MAX_TAPS ? { tier: 'tap', tap: true } : null;
  // A poll means the customer's page is open: run an automatic check when one is due (never more than one to catch up).
  const due = AUTO_CHECK_AT_S.filter((s) => now - p.createdAt.getTime() >= s * 1000).length;
  return due > c.auto ? { tier: 'auto', dueAuto: due } : null;
}

/* ---------- Asking ---------- */

/** Read Bakong's JSON answer into KRAMA's verdict. Exported for tests. */
export function interpretCheck(body: BakongCheck, paymentId: string): VerifiedPayment {
  const d = body.data;
  if (body.responseCode === 0 && d && d.hash) {
    const amount = Number(d.amount);
    if (!Number.isFinite(amount)) return { state: 'pending', unverified: true };
    const when = Number(d.acknowledgedDateMs ?? d.createdDateMs);
    return {
      state: 'succeeded',
      eventId: `bakong:${d.hash}`,
      amountCents: Math.round(amount * 100),
      currency: String(d.currency ?? '').toUpperCase(),
      paidAt: Number.isFinite(when) && when > 0 ? new Date(when) : new Date(),
      method: 'khqr',
    };
  }
  if (body.responseCode === 1) {
    // "Not found" (errorCode 1) or "failed" (errorCode 3): no successful payment for this QR yet.
    if (body.errorCode === 3 || /fail/i.test(body.responseMessage ?? '')) {
      logger.warn({ paymentId, bakong: body.responseMessage }, 'Bakong reports a failed attempt for this KHQR; it can still be paid until it expires');
    }
    return { state: 'pending' };
  }
  // An answer we don't recognise proves nothing either way.
  logger.warn({ paymentId, responseCode: body.responseCode }, 'Unexpected answer from Bakong');
  return { state: 'pending', unverified: true };
}

async function ask(md5: string, paymentId: string): Promise<VerifiedPayment> {
  const b = config.payments.bakong;
  const res = await fetch(`${b.apiBase}/v1/check_transaction_by_md5`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${b.token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ md5 }),
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (res.status === 401) {
    // An expired or wrong token: payments can't be confirmed until someone renews it. Never "paid", never "failed".
    logger.error('Bakong rejected the API token. Renew BAKONG_API_TOKEN at https://api-bakong.nbc.gov.kh (tokens expire every 90 days).');
    return { state: 'pending', unverified: true };
  }
  if (res.status === 429) {
    logger.error('Bakong says the daily request limit is used up; checks resume tomorrow.');
    await markExhausted();
    return { state: 'pending', unverified: true };
  }
  if (res.status === 403) {
    logger.error('Bakong refused the request (403). Its API is reported to accept only servers in Cambodia; check where the API runs.');
    return { state: 'pending', unverified: true };
  }
  if (!res.ok) throw new Error(`Bakong check_transaction_by_md5 answered HTTP ${res.status}`);
  return interpretCheck((await res.json()) as BakongCheck, paymentId);
}

/** One check at a time per payment: callers arriving meanwhile share its answer. */
const inFlight = new Map<string, Promise<VerifiedPayment>>();

async function check(p: Payment, plan: Plan): Promise<VerifiedPayment> {
  if (!(await spend(plan.tier))) return { state: 'pending', unverified: true };
  const c = checksOf(p);
  const now = Date.now();
  let result: VerifiedPayment;
  try {
    result = await ask(p.providerRef!, p.id);
  } catch (err) {
    logger.warn({ err, paymentId: p.id }, 'Bakong check failed');
    result = { state: 'pending', unverified: true };
  }
  const next: Checks = {
    ...c,
    last: now,
    taps: c.taps + (plan.tap ? 1 : 0),
    auto: plan.dueAuto ?? c.auto,
    lastFinal: plan.tier === 'final' && result.state === 'pending' && result.unverified ? now : c.lastFinal,
  };
  const data = { ...((p.providerData ?? {}) as Record<string, unknown>), checks: next };
  await prisma.payment.update({ where: { id: p.id }, data: { providerData: data as Prisma.InputJsonValue } });
  return result;
}

export const bakongProvider: PaymentProvider = {
  name: 'bakong',
  get testMode() {
    return config.payments.bakong.sandbox;
  },
  supportsRefunds: false,
  // The KHQR carries its own expiry, and a customer may have saved it: it can be paid until then, whatever KRAMA did.
  payableAfterCancel: true,

  async create(input) {
    const b = config.payments.bakong;
    if (input.currency !== 'USD' && input.currency !== 'KHR') throw new HttpError(500, `KHQR cannot charge in ${input.currency}`, 'PAYMENT_CURRENCY');
    let qr: string;
    try {
      qr = buildKhqr({
        account: account(),
        merchantName: b.merchantName,
        merchantCity: b.merchantCity,
        currency: input.currency,
        amountCents: input.amountCents,
        billNumber: input.orderNumber,
        createdAt: new Date(),
        expiresAt: input.expiresAt,
      });
    } catch (err) {
      if (err instanceof KhqrError) logger.error({ err: err.message }, 'Building the KHQR failed: check the BAKONG_* settings');
      throw err;
    }
    const md5 = khqrMd5(qr);
    // Drawn here so the browser needs no QR library; a PNG also saves to the photo library for "scan from gallery".
    const image = await QRCode.toDataURL(qr, { errorCorrectionLevel: 'M', margin: 1, width: 480, color: { dark: '#000000', light: '#ffffff' } });
    return {
      providerRef: md5,
      instructions: { type: 'khqr', qr, image, merchantName: b.merchantName },
      providerData: { md5, billNumber: input.orderNumber, accountId: b.accountId, sandbox: b.sandbox },
      method: 'khqr',
    };
  },

  async status(payment: Payment, reason: CheckReason = 'poll') {
    if (!payment.providerRef) return { state: 'pending', unverified: true };
    const running = inFlight.get(payment.id);
    if (running) return running;
    const plan = decide(payment, reason);
    if (!plan) return { state: 'pending', unverified: true };
    const pending = check(payment, plan).finally(() => inFlight.delete(payment.id));
    inFlight.set(payment.id, pending);
    return pending;
  },

  confirmState(payment: Payment): ConfirmState {
    const c = checksOf(payment);
    return {
      canConfirm: c.taps < MAX_TAPS,
      retryAfterSeconds: Math.max(0, Math.ceil((c.last + TAP_GAP_MS - Date.now()) / 1000)),
      lastCheckedAt: c.last || null,
    };
  },

  async refund() {
    throw new HttpError(409, 'Bakong KHQR payments are refunded from the bank app, then recorded here.', 'REFUND_NOT_SUPPORTED');
  },
};
