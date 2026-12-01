import crypto from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { keyedHash } from './crypto.js';

export const newTotpSecret = () => generateSecret();

export async function totpSetupPayload(email: string, secret: string) {
  const otpauthUrl = generateURI({ issuer: config.auth.issuer, label: email, secret });
  return { otpauthUrl, qrDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 240 }), secret };
}

/**
 * Check a 6-digit code, allowing one 30-second step of clock drift either way.
 * Codes from a time step at or before `lastStep` were already used and are rejected (no replay).
 */
export function checkTotp(secret: string, code: string, lastStep: number | null) {
  const token = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return null;
  try {
    const result = verifySync({ secret, token, epochTolerance: 30 });
    if (!result.valid || !('timeStep' in result)) return null;
    if (lastStep !== null && result.timeStep <= lastStep) return null;
    return { step: result.timeStep };
  } catch {
    return null;
  }
}

/* ---------- Backup codes ---------- */

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i
export const BACKUP_CODE_COUNT = 10;

/** 10 codes like "k7rm-q2xp", each usable once. Stored as keyed hashes. */
export function newBackupCodes() {
  return Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const chars = Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
}

export const normalizeBackupCode = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');
export const hashBackupCode = (code: string) => keyedHash(normalizeBackupCode(code));
