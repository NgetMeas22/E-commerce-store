import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAiConfig } from './lib/ai-config.js';

function required(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jwtSecret = required('JWT_SECRET', isProd ? undefined : 'dev-only-secret');
const webOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';

/** 32-byte key for encrypting 2FA secrets and keying backup-code hashes. Required in production. */
function dataKey() {
  const raw = process.env.DATA_ENCRYPTION_KEY;
  if (raw) {
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
    return key;
  }
  if (isProd) throw new Error('Missing required environment variable DATA_ENCRYPTION_KEY');
  return Buffer.from(crypto.hkdfSync('sha256', jwtSecret, 'krama', 'data-encryption-key', 32));
}

export const config = {
  isProd,
  isTest,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  jwtSecret,
  dataKey: dataKey(),
  webOrigin,
  /** Origins allowed to make cookie-authenticated, state-changing requests (CSRF check). */
  allowedOrigins: [webOrigin, ...(process.env.EXTRA_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)],
  logLevel: process.env.LOG_LEVEL ?? (isTest ? 'silent' : 'info'),
  auth: {
    accessTtlSeconds: 15 * 60,
    refreshTtlDays: 30,
    /** A session unused for this long must sign in again. */
    idleDays: 14,
    /** Two tabs refreshing at once: the loser presents the just-rotated token. Within this window that's a race, not theft. */
    refreshRaceGraceMs: 15_000,
    bcryptCost: isTest ? 4 : 12,
    maxFailedLogins: 5,
    lockMinutes: 15,
    resetTokenMinutes: 30,
    verifyTokenHours: 48,
    mfaChallengeMinutes: 5,
    cookies: {
      // __Host- cookies must be Secure, path=/ and host-only: the strictest scoping browsers offer.
      access: isProd ? '__Host-krama_at' : 'krama_at',
      refresh: isProd ? '__Host-krama_rt' : 'krama_rt',
    },
    issuer: 'KRAMA',
  },
  mail: {
    from: process.env.MAIL_FROM ?? 'KRAMA <no-reply@krama.shop>',
    /** e.g. smtps://user:pass@smtp.resend.com:465. Unset = emails are logged to the console (dev). */
    smtpUrl: process.env.SMTP_URL ?? '',
  },
  shipping: { flatCents: 800, freeOverCents: 15000 },
  taxRate: 0.07,
  uploads: {
    /** Where processed product photos are written. Served at /api/uploads. */
    dir: path.resolve(apiRoot, process.env.UPLOAD_DIR ?? 'uploads'),
    publicPath: '/api/uploads',
    maxFileBytes: 12 * 1024 * 1024,
    maxFiles: 8,
  },
  /** AI product drafts: Claude (ANTHROPIC_API_KEY) or Gemini (GEMINI_API_KEY); off when neither is set. */
  ai: resolveAiConfig(process.env),
  /**
   * Background removal for product photos. Runs an open-source segmentation model on this server
   * (no API key, nothing leaves the machine). The model file is downloaded once into `models/`.
   */
  cutout: {
    enabled: process.env.BG_REMOVAL !== 'off',
    /** isnet-general-use (~180 MB, best edges) or u2netp (~5 MB, faster, softer edges). */
    model: process.env.BG_MODEL === 'u2netp' ? ('u2netp' as const) : ('isnet-general-use' as const),
    dir: path.resolve(apiRoot, process.env.MODEL_DIR ?? 'models'),
  },
} as const;
