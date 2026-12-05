/**
 * Which payment provider takes checkout payments, read from the environment.
 *
 *   PAYMENT_PROVIDER=demo    Simulated payments for development and tests. No card details, no money. Refused in production.
 *   PAYMENT_PROVIDER=bakong  Bakong KHQR (Cambodia). The adapter is a prepared skeleton: until it is implemented and
 *                            tested against Bakong's sandbox, checkout reports payments as unavailable.
 *   PAYMENT_PROVIDER=none    Checkout is closed (browsing still works). The default in production.
 *
 * Unset: `demo` in development and test, `none` in production.
 */
export type PaymentProviderName = 'demo' | 'bakong';

export type PaymentConfig = {
  provider: PaymentProviderName | null;
  /** Why checkout cannot take payments right now (shown to customers as a generic message, logged in full). */
  unavailableReason: string | null;
  /** Minutes a customer has to pay before the order is cancelled and its stock released. */
  expiryMinutes: number;
  currency: 'USD';
  bakong: {
    apiBase: string;
    accountId: string;
    token: string;
    merchantName: string;
    merchantCity: string;
  };
};

export class PaymentConfigError extends Error {}

export function resolvePaymentConfig(env: Record<string, string | undefined>): PaymentConfig {
  const production = env.NODE_ENV === 'production';
  const raw = (env.PAYMENT_PROVIDER ?? '').trim().toLowerCase();
  const wanted = raw || (production ? 'none' : 'demo');
  const minutes = Number(env.PAYMENT_EXPIRY_MINUTES ?? 15);
  const expiryMinutes = Number.isInteger(minutes) && minutes >= 2 && minutes <= 120 ? minutes : 15;
  const bakong = {
    apiBase: (env.BAKONG_API_BASE ?? 'https://sit-api-bakong.nbc.gov.kh').trim().replace(/\/+$/, ''),
    accountId: (env.BAKONG_ACCOUNT_ID ?? '').trim(),
    token: (env.BAKONG_API_TOKEN ?? '').trim(),
    merchantName: (env.BAKONG_MERCHANT_NAME ?? 'KRAMA').trim(),
    merchantCity: (env.BAKONG_MERCHANT_CITY ?? 'Phnom Penh').trim(),
  };
  const base = { expiryMinutes, currency: 'USD' as const, bakong };

  if (wanted === 'demo') {
    // The demo provider marks orders paid without any money moving: it must never run in a live store.
    if (production) throw new PaymentConfigError('PAYMENT_PROVIDER=demo is for development and tests only. Configure a real payment provider (or PAYMENT_PROVIDER=none) in production.');
    return { ...base, provider: 'demo', unavailableReason: null };
  }
  if (wanted === 'bakong') {
    const missing = [!bakong.accountId && 'BAKONG_ACCOUNT_ID', !bakong.token && 'BAKONG_API_TOKEN'].filter(Boolean);
    return {
      ...base,
      provider: 'bakong',
      unavailableReason: missing.length
        ? `Bakong KHQR is selected but ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not set.`
        : 'The Bakong KHQR adapter is not implemented yet (see apps/api/src/modules/payments/bakong.ts).',
    };
  }
  if (wanted === 'none') return { ...base, provider: null, unavailableReason: 'No payment provider is configured (PAYMENT_PROVIDER=none).' };
  throw new PaymentConfigError(`Unknown PAYMENT_PROVIDER "${raw}". Use demo (development only), bakong or none.`);
}
