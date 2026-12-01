import { HttpError } from '../../lib/http.js';

/**
 * Simulated payment processor. No card data is ever stored – only brand + last 4.
 * Test cards: any Luhn-valid number succeeds, except 4000 0000 0000 0002 which is declined.
 */
export function luhnValid(num: string) {
  let sum = 0;
  let dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = Number(num[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return num.length >= 12 && sum % 10 === 0;
}

export function cardBrand(num: string) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  if (/^3[47]/.test(num)) return 'Amex';
  if (/^6(011|5)/.test(num)) return 'Discover';
  return 'Card';
}

export function chargeCard(card: { number: string; expiry: string; cvc: string }) {
  const number = card.number.replace(/\D/g, '');
  const fields: Record<string, string> = {};
  if (!luhnValid(number)) fields['payment.number'] = 'Card number is invalid';
  const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(card.expiry.trim());
  if (!m) fields['payment.expiry'] = 'Use MM/YY';
  else {
    const month = Number(m[1]);
    const year = 2000 + Number(m[2]);
    const now = new Date();
    if (month < 1 || month > 12) fields['payment.expiry'] = 'Invalid month';
    else if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) fields['payment.expiry'] = 'Card has expired';
  }
  if (!/^\d{3,4}$/.test(card.cvc.trim())) fields['payment.cvc'] = 'Invalid security code';
  if (Object.keys(fields).length) throw new HttpError(400, Object.values(fields)[0]!, 'PAYMENT_INVALID', { fields });
  if (number === '4000000000000002') throw new HttpError(402, 'Your card was declined. Try another card.', 'PAYMENT_DECLINED');
  return { brand: cardBrand(number), last4: number.slice(-4) };
}
