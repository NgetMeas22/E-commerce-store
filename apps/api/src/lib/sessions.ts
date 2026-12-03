import jwt from 'jsonwebtoken';
import type { CookieOptions, Request, Response } from 'express';
import { config } from '../config.js';
import { prisma, type Prisma } from './prisma.js';
import { randomToken, safeEqual, sha256 } from './crypto.js';
import { HttpError } from './http.js';

const { auth } = config;

/* ---------- Tokens ---------- */

type AccessClaims = { sub: string; sid: string; typ: 'access' };
type ChallengeClaims = { sub: string; typ: 'mfa' };
type OAuthStateClaims = { state: string; nonce: string; verifier: string; next: string; typ: 'oauth' };

const sign = (claims: object, seconds: number) => jwt.sign(claims, config.jwtSecret, { algorithm: 'HS256', expiresIn: seconds, issuer: auth.issuer });

function verify<T extends { typ: string }>(token: string, typ: T['typ']): T | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], issuer: auth.issuer });
    return typeof decoded === 'object' && decoded && decoded.typ === typ ? (decoded as unknown as T) : null;
  } catch {
    return null;
  }
}

export const verifyAccessToken = (token: string) => verify<AccessClaims>(token, 'access');

/** Short-lived proof that the password step passed; exchanged for a session with a 2FA code. */
export const signMfaChallenge = (userId: string) => sign({ sub: userId, typ: 'mfa' }, auth.mfaChallengeMinutes * 60);
export const verifyMfaChallenge = (token: string) => verify<ChallengeClaims>(token, 'mfa');

/** Short-lived signed OAuth state + PKCE verifier cookie payload. */
export const signOAuthState = (claims: Omit<OAuthStateClaims, 'typ'>) => sign({ ...claims, typ: 'oauth' }, 10 * 60);
export const verifyOAuthState = (token: string) => verify<OAuthStateClaims>(token, 'oauth');

/** Refresh token = "<sessionId>.<secret>". Only sha256(secret) is stored. */
function splitRefresh(token: string | undefined) {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot < 1) return null;
  return { sessionId: token.slice(0, dot), secret: token.slice(dot + 1) };
}

/* ---------- Cookies ---------- */

const base: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/' };

function setAuthCookies(res: Response, sessionId: string, userId: string, refreshSecret: string) {
  res.cookie(auth.cookies.access, sign({ sub: userId, sid: sessionId, typ: 'access' }, auth.accessTtlSeconds), {
    ...base,
    maxAge: auth.accessTtlSeconds * 1000,
  });
  res.cookie(auth.cookies.refresh, `${sessionId}.${refreshSecret}`, { ...base, maxAge: auth.refreshTtlDays * 86400_000 });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(auth.cookies.access, base);
  res.clearCookie(auth.cookies.refresh, base);
}

export const readRefreshCookie = (req: Request) => splitRefresh(req.cookies?.[auth.cookies.refresh]);

/* ---------- Device label ---------- */

export function describeDevice(ua: string | undefined) {
  if (!ua) return 'Unknown device';
  const browser =
    /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  const os =
    /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Unknown device';
}

/* ---------- Sessions ---------- */

export async function createSession(req: Request, res: Response, userId: string, opts: { mfaVerified: boolean }) {
  const secret = randomToken();
  const userAgent = req.get('user-agent')?.slice(0, 400) ?? null;
  const session = await prisma.session.create({
    data: {
      userId,
      refreshTokenHash: sha256(secret),
      userAgent,
      device: describeDevice(userAgent ?? undefined),
      ip: req.ip ?? null,
      mfaVerified: opts.mfaVerified,
      expiresAt: new Date(Date.now() + auth.refreshTtlDays * 86400_000),
    },
  });
  setAuthCookies(res, session.id, userId, secret);
  return session;
}

export const isSessionLive = (s: { revokedAt: Date | null; expiresAt: Date; lastUsedAt: Date }) =>
  !s.revokedAt && s.expiresAt > new Date() && s.lastUsedAt > new Date(Date.now() - auth.idleDays * 86400_000);

export class RefreshError extends HttpError {
  constructor(
    code: 'REFRESH_INVALID' | 'REFRESH_REUSED' | 'REFRESH_RACE',
    message: string,
    /** Set on reuse, so the incident can be audited against the account. */
    public userId?: string,
  ) {
    super(code === 'REFRESH_RACE' ? 409 : 401, message, code);
  }
}

/** The session named by the refresh cookie, only if the cookie's secret is the current one. */
export async function sessionFromRefreshCookie(req: Request) {
  const parsed = readRefreshCookie(req);
  if (!parsed) return null;
  const session = await prisma.session.findUnique({ where: { id: parsed.sessionId } });
  return session && safeEqual(sha256(parsed.secret), session.refreshTokenHash) ? session : null;
}

/**
 * Exchange the refresh cookie for a fresh access token and a new refresh token.
 * Presenting a token that was already rotated away means it was copied: the session is revoked.
 */
export async function rotateSession(req: Request, res: Response) {
  const parsed = readRefreshCookie(req);
  if (!parsed) throw new RefreshError('REFRESH_INVALID', 'Please sign in again');
  const session = await prisma.session.findUnique({ where: { id: parsed.sessionId } });
  if (!session || !isSessionLive(session)) throw new RefreshError('REFRESH_INVALID', 'Your session has ended. Please sign in again');

  const presented = sha256(parsed.secret);
  if (!safeEqual(presented, session.refreshTokenHash)) {
    const recentRace =
      !!session.previousTokenHash &&
      safeEqual(presented, session.previousTokenHash) &&
      !!session.rotatedAt &&
      Date.now() - session.rotatedAt.getTime() < auth.refreshRaceGraceMs;
    if (recentRace) throw new RefreshError('REFRESH_RACE', 'Session was just refreshed. Retry the request');
    await revokeSession(session.id, 'refresh-token-reuse');
    throw new RefreshError('REFRESH_REUSED', 'This sign-in was used from somewhere else, so we signed it out. Please sign in again', session.userId);
  }

  const secret = randomToken();
  const updated = await prisma.session.update({
    where: { id: session.id },
    data: { refreshTokenHash: sha256(secret), previousTokenHash: session.refreshTokenHash, rotatedAt: new Date(), lastUsedAt: new Date(), ip: req.ip ?? session.ip },
  });
  setAuthCookies(res, updated.id, updated.userId, secret);
  return updated;
}

export function revokeSession(id: string, reason: string) {
  return prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}

export function revokeUserSessions(userId: string, reason: string, exceptSessionId?: string, tx: Prisma.TransactionClient = prisma) {
  return tx.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
}
