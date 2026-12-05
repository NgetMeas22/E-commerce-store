import type { Translate } from '@/lib/i18n';
import type { Order } from '@/lib/types';

/** "Test payment", "KHQR", "Visa ···· 4242"… for an order's payment. Never more than brand and last 4. */
export function paymentMethodLabel(p: Order['payment'], t: Translate) {
  if (p.testMode) return t('account.testPayment');
  const name = p.brand ?? (p.provider === 'bakong' ? 'KHQR' : p.provider) ?? t('cart.card');
  return p.last4 ? `${name} ···· ${p.last4}` : name;
}
