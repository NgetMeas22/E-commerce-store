import { HttpError } from '../../lib/http.js';
import type { PaymentProvider } from './provider.js';

/**
 * Bakong KHQR adapter — PREPARED, NOT IMPLEMENTED. It does not take payments, and config reports checkout as
 * unavailable while PAYMENT_PROVIDER=bakong, so a store can never look like it accepts KHQR when it doesn't.
 *
 * What a working adapter has to do (verify every step against the National Bank of Cambodia's current documentation
 * and the Bakong sandbox before going live):
 *
 * 1. create(): build a dynamic, single-use KHQR (EMVCo merchant-presented QR) for the order's exact amount and currency,
 *    the merchant's Bakong account id (BAKONG_ACCOUNT_ID), merchant name/city, the order number as the bill number and
 *    an expiry matching `expiresAt`. Return `{ providerRef: md5(qrString), instructions: { type: 'khqr', qr } }`.
 *    The md5 is what Bakong's transaction lookup is keyed on.
 * 2. status(): call Bakong's Open API from the server (e.g. POST {BAKONG_API_BASE}/v1/check_transaction_by_md5 with
 *    `Authorization: Bearer BAKONG_API_TOKEN`). Map "found" to `succeeded` with the amount and currency Bakong reports
 *    (KRAMA rejects any mismatch) and a stable `eventId` such as the transaction hash; "not found" to `pending`.
 *    Handle timeouts and 401 (expired token: tokens must be renewed) as `pending` plus an alert, never as success.
 * 3. refund(): Bakong KHQR has no refund API in the merchant flow, so `supportsRefunds` stays false: staff refund
 *    through the bank and record it in the back office (Refund → "already refunded outside KRAMA").
 * 4. Tests: unit-test QR building (CRC, fields) and response mapping with recorded sandbox responses; never call
 *    the real API from the test suite.
 *
 * Bakong confirms payments by polling (no webhook), so the existing status check (GET /api/payments/:id) and the
 * expiry sweep already drive it once `status()` works.
 */
const notReady = () =>
  new HttpError(503, 'Online payment is not available yet. Please try again later.', 'PAYMENTS_UNAVAILABLE');

export const bakongProvider: PaymentProvider = {
  name: 'bakong',
  testMode: false,
  supportsRefunds: false,
  async create() {
    throw notReady();
  },
  async status() {
    // Never report success from an unimplemented adapter.
    return { state: 'pending' };
  },
  async refund() {
    throw notReady();
  },
};
