import crypto from 'node:crypto';

/**
 * KHQR, Cambodia's EMVCo merchant-presented QR code, built exactly the way the National Bank of Cambodia's official
 * JavaScript SDK (`bakong-khqr` 1.0.20) builds it. Tests compare the output with strings the SDK itself produced.
 * Written out here instead of installing the SDK because the SDK pulls in an old axios with known vulnerabilities,
 * and the payment server needs only this small, offline part of it.
 *
 * Layout (tag, two-digit length, value), in this order:
 *   00 payload format "01" · 01 "12" dynamic (has an amount) · 29 individual / 30 merchant account
 *   (00 Bakong account id, 01 merchant id, 02 acquiring bank) · 52 category "5999" · 53 currency 840/116 ·
 *   54 amount · 58 "KH" · 59 merchant name · 60 city · 62 additional data (01 bill number, 02 mobile number, 03 store label,
 *   07 terminal label) · 99 timestamps (00 created ms, 01 expires ms) · 63 CRC-16/CCITT-FALSE over everything before it.
 * A payment's md5 is the md5 of the whole string; Bakong's transaction lookup is keyed on it.
 */

export type KhqrAccount =
  | { type: 'individual'; accountId: string; acquiringBank?: string }
  | { type: 'merchant'; accountId: string; merchantId: string; acquiringBank: string };

export type KhqrInput = {
  account: KhqrAccount;
  merchantName: string;
  merchantCity: string;
  currency: 'USD' | 'KHR';
  /** USD in cents; KHR in riel × 100 (KHQR carries whole riel only). */
  amountCents: number;
  billNumber?: string;
  mobileNumber?: string;
  storeLabel?: string;
  terminalLabel?: string;
  createdAt: Date;
  expiresAt: Date;
};

export class KhqrError extends Error {}

const CURRENCY = { USD: '840', KHR: '116' } as const;
/** Field limits from the SDK (characters). */
export const KHQR_LIMITS = { accountId: 32, merchantId: 32, acquiringBank: 32, merchantName: 25, merchantCity: 15, label: 25 } as const;

function tlv(tag: string, value: string) {
  if (value.length > 99) throw new KhqrError(`KHQR field ${tag} is too long`);
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

function limited(name: keyof typeof KHQR_LIMITS, value: string | undefined, required = false) {
  const v = value ?? '';
  if (!v) {
    if (required) throw new KhqrError(`KHQR ${name} is required`);
    return '';
  }
  if (v.length > KHQR_LIMITS[name]) throw new KhqrError(`KHQR ${name} must be at most ${KHQR_LIMITS[name]} characters`);
  return v;
}

/** The amount as the SDK writes it: USD "45" or "45.50" (two decimals only when there are cents); KHR whole riel. */
function amountText(currency: 'USD' | 'KHR', cents: number) {
  if (!Number.isInteger(cents) || cents <= 0) throw new KhqrError('KHQR amount must be a positive whole number of cents');
  if (currency === 'KHR') {
    if (cents % 100 !== 0) throw new KhqrError('KHQR amounts in riel must be whole riel');
    return String(cents / 100);
  }
  const text = cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
  if (text.length > 13) throw new KhqrError('KHQR amount is too large');
  return text;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, start 0xFFFF) over the UTF-8 bytes, as four upper-case hex digits. */
export function crc16(text: string) {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export const khqrMd5 = (qr: string) => crypto.createHash('md5').update(qr, 'utf8').digest('hex');

/** A dynamic (single-amount, expiring) KHQR string. Throws KhqrError on anything the SDK would reject. */
export function buildKhqr(input: KhqrInput): string {
  const { account } = input;
  const accountId = limited('accountId', account.accountId, true);
  if (!/^[^@\s]+@[^@\s]+$/.test(accountId)) throw new KhqrError('KHQR Bakong account id must look like name@bank');

  let accountInfo = tlv('00', accountId);
  if (account.type === 'merchant') {
    accountInfo += tlv('01', limited('merchantId', account.merchantId, true));
    accountInfo += tlv('02', limited('acquiringBank', account.acquiringBank, true));
  } else if (account.acquiringBank) {
    accountInfo += tlv('02', limited('acquiringBank', account.acquiringBank));
  }

  const created = input.createdAt.getTime();
  const expires = input.expiresAt.getTime();
  if (String(expires).length !== 13 || String(created).length !== 13) throw new KhqrError('KHQR timestamps must be 13-digit milliseconds');
  if (expires <= created) throw new KhqrError('KHQR must expire after it is created');

  const additional =
    (input.billNumber ? tlv('01', limited('label', input.billNumber)) : '') +
    (input.mobileNumber ? tlv('02', limited('label', input.mobileNumber)) : '') +
    (input.storeLabel ? tlv('03', limited('label', input.storeLabel)) : '') +
    (input.terminalLabel ? tlv('07', limited('label', input.terminalLabel)) : '');

  const body =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv(account.type === 'merchant' ? '30' : '29', accountInfo) +
    tlv('52', '5999') +
    tlv('53', CURRENCY[input.currency]) +
    tlv('54', amountText(input.currency, input.amountCents)) +
    tlv('58', 'KH') +
    tlv('59', limited('merchantName', input.merchantName, true)) +
    tlv('60', limited('merchantCity', input.merchantCity, true)) +
    (additional ? tlv('62', additional) : '') +
    tlv('99', tlv('00', String(created)) + tlv('01', String(expires))) +
    '6304';
  return body + crc16(body);
}

/** Top-level fields of a KHQR string (nested ones under `${tag}.${sub}`), after checking its CRC. For tests and checks. */
export function readKhqr(qr: string): Record<string, string> {
  if (qr.length < 12 || crc16(qr.slice(0, -4)) !== qr.slice(-4)) throw new KhqrError('KHQR checksum does not match');
  const out: Record<string, string> = {};
  const walk = (text: string, prefix: string, nested: boolean) => {
    let i = 0;
    while (i < text.length) {
      const tag = text.slice(i, i + 2);
      const len = Number(text.slice(i + 2, i + 4));
      if (!/^\d{2}$/.test(tag) || !Number.isInteger(len)) throw new KhqrError('KHQR is malformed');
      const value = text.slice(i + 4, i + 4 + len);
      out[prefix + tag] = value;
      if (nested && ['29', '30', '62', '99'].includes(tag)) walk(value, `${tag}.`, false);
      i += 4 + len;
    }
  };
  walk(qr, '', true);
  return out;
}
