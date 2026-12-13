/**
 * Which payment provider takes checkout payments, read from the environment.
 *
 *   PAYMENT_PROVIDER=demo    Simulated payments for development and tests. No card details, no money. Refused in
 *                            production, and while the site is reachable at a public address (WEB_ORIGIN or
 *                            EXTRA_ALLOWED_ORIGINS) unless ALLOW_DEMO_PAYMENTS=true.
 *   PAYMENT_PROVIDER=bakong  Bakong KHQR (Cambodia): the customer scans a QR with any Cambodian bank app; the API
 *                            confirms the payment with Bakong's Open API. Needs BAKONG_ACCOUNT_ID and BAKONG_API_TOKEN.
 *   PAYMENT_PROVIDER=none    Checkout is closed (browsing still works).
 *
 * Unset means `none` everywhere: a forgotten setting closes checkout rather than marking orders paid for free.
 */
import { extraOrigins, isLocalOrigin } from './env-guard.js';

export type PaymentProviderName = 'demo' | 'bakong';

export type PaymentConfig = {
  provider: PaymentProviderName | null;
  /** Why checkout cannot take payments right now (shown to customers as a generic message, logged in full). */
  unavailableReason: string | null;
  /** Minutes a customer has to pay before the order is cancelled and its stock released. */
  expiryMinutes: number;
  currency: 'USD';
  bakong: BakongConfig;
};

/**
 * Bakong KHQR settings.
 *   BAKONG_ACCOUNT_ID      The Bakong account that receives the money, e.g. krama@aclb (from your bank app's KHQR).
 *   BAKONG_API_TOKEN       Bakong Open API token (register at https://api-bakong.nbc.gov.kh; it expires every 90 days).
 *   BAKONG_API_BASE        https://api-bakong.nbc.gov.kh (default) or the SIT sandbox https://sit-api-bakong.nbc.gov.kh.
 *   BAKONG_MERCHANT_NAME   Name the customer's bank app shows (max 25 characters). Default KRAMA.
 *   BAKONG_MERCHANT_CITY   Max 15 characters. Default Phnom Penh.
 *   BAKONG_ACCOUNT_TYPE    individual (default: a personal or shop Bakong account) or merchant (a bank-issued
 *                          merchant account, which also needs BAKONG_MERCHANT_ID and BAKONG_ACQUIRING_BANK).
 *   BAKONG_DAILY_LIMIT     Requests your token may make per day (default 100). KRAMA rations its checks to stay under it.
 */
export type BakongConfig = {
  apiBase: string;
  accountId: string;
  token: string;
  merchantName: string;
  merchantCity: string;
  accountType: 'individual' | 'merchant';
  merchantId: string;
  acquiringBank: string;
  /** The SIT sandbox: no real money. */
  sandbox: boolean;
  /** Bakong API requests allowed per day for this token. */
  dailyLimit: number;
};

/** KHQR codes must not stay valid longer than this (National Bank of Cambodia guidance). */
export const BAKONG_MAX_EXPIRY_MINUTES = 10;

/** Problems that keep Bakong from taking payments, in words for the API log. Empty when it is ready. */
export function bakongProblems(b: BakongConfig): string[] {
  const problems: string[] = [];
  if (!b.accountId) problems.push('BAKONG_ACCOUNT_ID is not set');
  else if (!/^[^@\s]+@[^@\s]+$/.test(b.accountId) || b.accountId.length > 32) problems.push('BAKONG_ACCOUNT_ID must look like name@bank (max 32 characters)');
  if (!b.token) problems.push('BAKONG_API_TOKEN is not set');
  const plain = /^[\x20-\x7e]+$/;
  if (!b.merchantName || b.merchantName.length > 25 || !plain.test(b.merchantName)) problems.push('BAKONG_MERCHANT_NAME must be 1-25 plain (Latin) characters');
  if (!b.merchantCity || b.merchantCity.length > 15 || !plain.test(b.merchantCity)) problems.push('BAKONG_MERCHANT_CITY must be 1-15 plain (Latin) characters');
  if (b.accountType === 'merchant' && (!b.merchantId || !b.acquiringBank)) problems.push('BAKONG_ACCOUNT_TYPE=merchant needs BAKONG_MERCHANT_ID and BAKONG_ACQUIRING_BANK');
  let url: URL | null = null;
  try {
    url = new URL(b.apiBase);
  } catch {
    problems.push('BAKONG_API_BASE is not a valid URL');
  }
  // Plain http only for a local mock server; the token must never travel unencrypted.
  if (url && url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) problems.push('BAKONG_API_BASE must use https');
  return problems;
}

export class PaymentConfigError extends Error {}

const dailyLimit = (raw: string | undefined) => {
  const n = Number(raw || 100);
  return Number.isInteger(n) && n >= 5 && n <= 1_000_000 ? n : 100;
};

export function resolvePaymentConfig(env: Record<string, string | undefined>): PaymentConfig {
  const production = env.NODE_ENV === 'production';
  const raw = (env.PAYMENT_PROVIDER ?? '').trim().toLowerCase();
  const wanted = raw || 'none';
  const minutes = Number(env.PAYMENT_EXPIRY_MINUTES ?? 15);
  const expiryMinutes = Number.isInteger(minutes) && minutes >= 2 && minutes <= 120 ? minutes : 15;
  const apiBase = (env.BAKONG_API_BASE || 'https://api-bakong.nbc.gov.kh').trim().replace(/\/+$/, '');
  const bakong: BakongConfig = {
    apiBase,
    accountId: (env.BAKONG_ACCOUNT_ID ?? '').trim(),
    token: (env.BAKONG_API_TOKEN ?? '').trim(),
    merchantName: (env.BAKONG_MERCHANT_NAME || 'KRAMA').trim(),
    merchantCity: (env.BAKONG_MERCHANT_CITY || 'Phnom Penh').trim(),
    accountType: (env.BAKONG_ACCOUNT_TYPE ?? '').trim().toLowerCase() === 'merchant' ? 'merchant' : 'individual',
    merchantId: (env.BAKONG_MERCHANT_ID ?? '').trim(),
    acquiringBank: (env.BAKONG_ACQUIRING_BANK ?? '').trim(),
    sandbox: /\/\/sit-api-bakong\./i.test(apiBase),
    dailyLimit: dailyLimit(env.BAKONG_DAILY_LIMIT),
  };
  const base = { expiryMinutes, currency: 'USD' as const, bakong };

  if (wanted === 'demo') {
    // The demo provider marks orders paid without any money moving: it must never run in a live store.
    if (production) throw new PaymentConfigError('PAYMENT_PROVIDER=demo is for development and tests only. Configure a real payment provider (or PAYMENT_PROVIDER=none) in production.');
    // Outside production too: a store anyone can reach must not hand out free orders because NODE_ENV was left at development.
    const origins = [env.WEB_ORIGIN?.trim() || 'http://localhost:3000', ...extraOrigins(env)];
    const reachable = origins.filter((o) => !isLocalOrigin(o));
    if (reachable.length && env.ALLOW_DEMO_PAYMENTS !== 'true') {
      throw new PaymentConfigError(
        `PAYMENT_PROVIDER=demo marks orders paid without any money moving, but the site is reachable at ${reachable.join(', ')}. ` +
          'Use bakong or none, or set ALLOW_DEMO_PAYMENTS=true if this is a test site that takes no real orders.',
      );
    }
    return { ...base, provider: 'demo', unavailableReason: null };
  }
  if (wanted === 'bakong') {
    const problems = bakongProblems(bakong);
    return {
      ...base,
      // A KHQR code must expire within 10 minutes, so customers get at most that long to pay.
      expiryMinutes: Math.min(expiryMinutes, BAKONG_MAX_EXPIRY_MINUTES),
      provider: 'bakong',
      unavailableReason: problems.length ? `Bakong KHQR is selected but ${problems.join('; ')}.` : null,
    };
  }
  if (wanted === 'none') return { ...base, provider: null, unavailableReason: `No payment provider is configured (${raw ? 'PAYMENT_PROVIDER=none' : 'PAYMENT_PROVIDER is not set'}).` };
  throw new PaymentConfigError(`Unknown PAYMENT_PROVIDER "${raw}". Use demo (development only), bakong or none.`);
}
