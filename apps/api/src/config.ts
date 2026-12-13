import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAiConfig } from './lib/ai-config.js';
import { resolvePaymentConfig } from './lib/payment-config.js';
import { resolveAssistantConfig } from './lib/assistant-config.js';
import { extraOrigins, resolveJwtSecret, resolveMode, resolveWebOrigin } from './lib/env-guard.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

// Missing or unsafe settings stop the API here instead of falling back to a guess (see lib/env-guard.ts).
const mode = resolveMode(process.env);
const isProd = mode === 'production';
const isTest = mode === 'test';
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jwtSecret = resolveJwtSecret(process.env, mode);
const webOrigin = resolveWebOrigin(process.env, mode);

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
  allowedOrigins: [webOrigin, ...extraOrigins(process.env)],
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
    /** Gmail rewrites the sender to the signed-in account, so with SMTP_EMAIL the From address is that account. */
    from: process.env.MAIL_FROM || (process.env.SMTP_EMAIL ? `KRAMA <${process.env.SMTP_EMAIL}>` : 'KRAMA <no-reply@krama.shop>'),
    /** e.g. smtps://user:pass@smtp.resend.com:465. Takes priority over SMTP_EMAIL. */
    smtpUrl: process.env.SMTP_URL ?? '',
    /** A Gmail address and its 16-character app password (Google Account → Security → App passwords). */
    smtpEmail: (process.env.SMTP_EMAIL ?? '').trim(),
    /** Google shows app passwords in groups of four ("abcd efgh ijkl mnop"); the spaces are dropped. */
    smtpAppPassword: (process.env.SMTP_APP_PASSWORD ?? '').replace(/\s+/g, ''),
  },
  /** Sign in with Google (OpenID Connect, authorization-code flow with PKCE). Off unless both values are set. */
  google: {
    clientId: (process.env.GOOGLE_CLIENT_ID ?? '').trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET ?? '').trim(),
    /** Must match an "Authorized redirect URI" on the OAuth client exactly. */
    redirectUri: process.env.GOOGLE_REDIRECT_URI || `${webOrigin}/api/auth/callback/google`,
  },
  /** One-time email sign-in codes. */
  loginCode: { minutes: 5, digits: 6, maxAttempts: 5, resendSeconds: 60 },
  /** Checkout payments: provider, expiry and currency (see lib/payment-config.ts). Throws on a demo provider in a live store. */
  payments: resolvePaymentConfig(process.env),
  shipping: { flatCents: 0, freeOverCents: 0 },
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
  /** Krama, the customer shopping assistant (Gemini). */
  assistant: resolveAssistantConfig(process.env),
  /**
   * Background removal for product photos. Runs an open-source segmentation model on this server
   * (no API key, nothing leaves the machine). The model file is downloaded once into `models/`.
   */
  cutout: {
    enabled: process.env.BG_REMOVAL !== 'off',
    /**
     * The everyday model: isnet-general-use (~180 MB, 2-3 s a photo; default), birefnet-lite (~225 MB, strongest on
     * plaid and checks but 5-10x slower on a laptop CPU) or u2netp (~5 MB, fastest, softer edges).
     * "Redo" on a cut-out always uses birefnet-lite once it's downloaded, as a second opinion.
     */
    model: (['u2netp', 'birefnet-lite'] as const).find((m) => m === process.env.BG_MODEL) ?? ('isnet-general-use' as 'birefnet-lite' | 'isnet-general-use' | 'u2netp'),
    dir: path.resolve(apiRoot, process.env.MODEL_DIR ?? 'models'),
  },
} as const;
