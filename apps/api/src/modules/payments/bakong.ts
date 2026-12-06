import QRCode from 'qrcode';
import { config } from '../../config.js';
import { HttpError } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import type { Payment } from '../../lib/prisma.js';
import { buildKhqr, KhqrError, khqrMd5, type KhqrAccount } from './khqr.js';
import type { PaymentProvider, VerifiedPayment } from './provider.js';

/**
 * Bakong KHQR (National Bank of Cambodia). The customer scans a dynamic KHQR with any Cambodian bank app (ABA, ACLEDA,
 * Wing, Bakong…); the money goes straight to BAKONG_ACCOUNT_ID.
 *
 * - create(): builds a single-use KHQR for the order's exact amount, with the order number as bill number and the
 *   payment's expiry inside the code, so bank apps refuse it once time is up. Its md5 is the payment's providerRef.
 * - status(): asks Bakong's Open API, server to server, whether a transaction with that md5 exists
 *   (POST /v1/check_transaction_by_md5, Bearer token). Found → succeeded with the amount and currency Bakong reports
 *   (KRAMA rejects any mismatch). Not found → pending. Bakong's "failed" answer is also treated as pending: the same QR
 *   can still be paid until it expires, and calling it failed could miss money that arrives a moment later.
 *   Expired payments get one last check before they are closed (service.refreshPayment).
 * - refund(): Bakong has no refund API for merchants. Staff send the money back from the bank app and record it in the
 *   back office ("already refunded outside KRAMA").
 *
 * Bakong has no webhooks: the checkout page polls GET /api/payments/:id, which calls status(); the API's expiry sweep
 * covers customers who closed the page.
 */

/** Calls closer together than this for one payment reuse the last answer (several tabs, fast polling). */
const MIN_CHECK_GAP_MS = 2500;
const CHECK_TIMEOUT_MS = 8000;
const lastCheck = new Map<string, { at: number; result: VerifiedPayment }>();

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

/** Read Bakong's JSON answer into KRAMA's verdict. Exported for tests. */
export function interpretCheck(body: BakongCheck, paymentId: string): VerifiedPayment {
  const d = body.data;
  if (body.responseCode === 0 && d && d.hash) {
    const amount = Number(d.amount);
    if (!Number.isFinite(amount)) return { state: 'pending' };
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
  if (body.responseCode === 1 && /fail/i.test(body.responseMessage ?? '')) {
    logger.warn({ paymentId, bakong: body.responseMessage }, 'Bakong reports a failed attempt for this KHQR; still waiting until it expires');
  }
  return { state: 'pending' };
}

export const bakongProvider: PaymentProvider = {
  name: 'bakong',
  get testMode() {
    return config.payments.bakong.sandbox;
  },
  supportsRefunds: false,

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

  async status(payment: Payment) {
    const md5 = payment.providerRef;
    if (!md5) return { state: 'pending' };
    const recent = lastCheck.get(payment.id);
    if (recent && Date.now() - recent.at < MIN_CHECK_GAP_MS) return recent.result;

    const b = config.payments.bakong;
    const res = await fetch(`${b.apiBase}/v1/check_transaction_by_md5`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${b.token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ md5 }),
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      // An expired or wrong token: payments can't be confirmed until someone renews it. Never "paid", never "failed".
      logger.error({ status: res.status }, 'Bakong rejected the API token. Renew BAKONG_API_TOKEN at https://api-bakong.nbc.gov.kh (tokens expire every 90 days).');
      return { state: 'pending' };
    }
    if (!res.ok) throw new Error(`Bakong check_transaction_by_md5 answered HTTP ${res.status}`);
    const result = interpretCheck((await res.json()) as BakongCheck, payment.id);
    lastCheck.set(payment.id, { at: Date.now(), result });
    if (lastCheck.size > 2000) lastCheck.delete(lastCheck.keys().next().value!);
    return result;
  },

  async refund() {
    throw new HttpError(409, 'Bakong KHQR payments are refunded from the bank app, then recorded here.', 'REFUND_NOT_SUPPORTED');
  },
};

/** Tests: forget the per-payment check cache. */
export const resetBakongChecksForTests = () => lastCheck.clear();
