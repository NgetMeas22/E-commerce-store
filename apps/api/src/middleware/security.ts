import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { config } from '../config.js';
import { HttpError } from '../lib/http.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function sourceOrigin(req: Request) {
  const origin = req.get('origin');
  if (origin) return origin;
  const referer = req.get('referer');
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return 'invalid';
  }
}

/**
 * CSRF protection for cookie-authenticated requests: a state-changing request must come from our own web origin.
 * Requests with no Origin/Referer are allowed only when they carry no session cookies (scripts, server-to-server).
 */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  const source = sourceOrigin(req);
  if (source) return config.allowedOrigins.includes(source) ? next() : next(new HttpError(403, 'Cross-site request blocked', 'CSRF'));
  const hasSession = req.cookies?.[config.auth.cookies.access] || req.cookies?.[config.auth.cookies.refresh];
  next(hasSession ? new HttpError(403, 'Cross-site request blocked', 'CSRF') : undefined);
}

/** Use a well-formed incoming X-Request-Id (from a proxy) or mint one. Echoed back on every response. */
export function requestId(req: Request) {
  const incoming = req.get('x-request-id');
  return incoming && /^[\w.-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
}

/** Extra headers helmet doesn't set. */
export function permissionsPolicy(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  next();
}

/* ---------- Rate limits ---------- */

const TOO_MANY = 'Too many attempts. Wait 15 minutes and try again, or reset your password.';
const limit = (n: number) => (config.isTest ? 1000 : n);
const common = { standardHeaders: 'draft-8' as const, legacyHeaders: false };

/** Per IP: sign-in, sign-up, password reset and 2FA endpoints. */
export const authIpLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: limit(40),
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
  message: { error: { code: 'RATE_LIMITED', message: TOO_MANY } },
});

const emailKey = (req: Request) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
  return email ? `email:${email}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
};

/**
 * Per email, counting only failures. Mirrors the account lockout (5 in 15 min) for emails with no account,
 * so the response can't be used to discover which emails are registered.
 */
export const loginEmailLimiter = rateLimit({
  ...common,
  windowMs: config.auth.lockMinutes * 60_000,
  limit: limit(config.auth.maxFailedLogins),
  skipSuccessfulRequests: true,
  keyGenerator: emailKey,
  message: { error: { code: 'TOO_MANY_ATTEMPTS', message: TOO_MANY } },
});

/** Per email: password-reset emails. */
export const forgotEmailLimiter = rateLimit({
  ...common,
  windowMs: 60 * 60_000,
  limit: limit(3),
  keyGenerator: emailKey,
  // Same response as a normal request, so the limit doesn't reveal anything either.
  handler: (_req, res) => {
    res.json({ ok: true });
  },
});

/** Per email: one-time sign-in codes (5 requests per 15 minutes). */
export const otpEmailLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: limit(5),
  keyGenerator: emailKey,
  message: { error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many sign-in codes requested. Wait a few minutes and try again.' } },
});

/* Placing orders and checking payments. Every order reserves stock until it is paid or expires, and checks of a
 * payment can call the provider, whose requests are rationed per day (Bakong), so a script must not be able to
 * empty the shelves or use up the day's checks. Ordinary shoppers stay far below these numbers. */

const ipKey = (req: Request) => `ip:${ipKeyGenerator(req.ip ?? '')}`;

/** Per IP: placing orders (10 per 15 minutes). */
export const checkoutIpLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: limit(10),
  keyGenerator: ipKey,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many orders from this network in a short time. Wait a few minutes and try again.' } },
});

/** Per buyer (the account, or the email for guests): placing orders (10 per hour). */
export const checkoutBuyerLimiter = rateLimit({
  ...common,
  windowMs: 60 * 60_000,
  limit: limit(10),
  keyGenerator: (req) => (req.auth?.userId ? `user:${req.auth.userId}` : emailKey(req)),
  message: { error: { code: 'RATE_LIMITED', message: 'Too many orders in a short time. Wait a while and try again.' } },
});

/** Per IP: "I've paid" checks and cancelling unpaid orders (30 per 15 minutes). */
export const paymentActionLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: limit(30),
  keyGenerator: ipKey,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many payment checks in a short time. Wait a few minutes and try again.' } },
});

export const tooManyAttempts = () => new HttpError(429, TOO_MANY, 'TOO_MANY_ATTEMPTS');
