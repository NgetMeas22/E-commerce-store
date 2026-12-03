import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { prisma, type Role } from '../lib/prisma.js';
import { forbidden, HttpError, unauthorized } from '../lib/http.js';
import { can, TWO_FACTOR_REQUIRED, type Permission } from '../lib/permissions.js';
import { clearAuthCookies, isSessionLive, verifyAccessToken } from '../lib/sessions.js';

export const authUserSelect = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  role: true,
  createdAt: true,
  emailVerifiedAt: true,
  twoFactorEnabledAt: true,
} as const;

export type AuthUser = { id: string; email: string; name: string; avatarUrl: string | null; role: Role; createdAt: Date; emailVerifiedAt: Date | null; twoFactorEnabledAt: Date | null };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: { userId: string; sessionId: string; mfaVerified: boolean; user: AuthUser };
      /** The access token is missing or expired but a refresh token is present: the client should refresh. */
      authExpired?: boolean;
    }
  }
}

/**
 * Resolves the access cookie to a live session. The session row is checked on every request,
 * so sign-out, revocation and role changes apply immediately rather than when the token expires.
 */
export async function attachSession(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[config.auth.cookies.access];
  const claims = token ? verifyAccessToken(token) : null;
  if (claims) {
    const session = await prisma.session.findUnique({ where: { id: claims.sid }, include: { user: { select: authUserSelect } } });
    if (session && session.userId === claims.sub && isSessionLive(session)) {
      req.auth = { userId: session.userId, sessionId: session.id, mfaVerified: session.mfaVerified, user: session.user };
      if (Date.now() - session.lastUsedAt.getTime() > 60_000) {
        // Idle tracking without a write on every request.
        prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
      }
      return next();
    }
    // Revoked or expired session: drop the cookies and carry on as a guest.
    clearAuthCookies(res);
    return next();
  }
  if (req.cookies?.[config.auth.cookies.refresh]) req.authExpired = true;
  next();
}

/** Auth endpoints that must work while the access token is expired. */
const WORKS_WHILE_EXPIRED = new Set(['/health', '/auth/refresh', '/auth/logout', '/auth/login', '/auth/login/2fa', '/auth/register', '/auth/forgot', '/auth/reset', '/auth/verify-email']);

/**
 * With an expired access token, the caller's identity is unknown until they refresh. Answer 401 TOKEN_EXPIRED
 * instead of silently treating a signed-in user as a guest (which would e.g. turn their checkout into a guest checkout).
 */
export function requireFreshAccess(req: Request, _res: Response, next: NextFunction) {
  if (req.authExpired && !WORKS_WHILE_EXPIRED.has(req.path)) return next(new HttpError(401, 'Your session expired. Refreshing…', 'TOKEN_EXPIRED'));
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(unauthorized());
  next();
}

/** Require every listed permission. Back-office roles that need two-factor are held at the door until it's set up. */
export function requirePermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) return next(unauthorized());
    const { user } = auth;
    if (!permissions.every((p) => can(user.role, p))) return next(forbidden());
    if (TWO_FACTOR_REQUIRED.includes(user.role) && !user.twoFactorEnabledAt) {
      return next(new HttpError(403, 'Set up two-factor authentication to use the back office', 'TWO_FACTOR_SETUP_REQUIRED'));
    }
    if (user.twoFactorEnabledAt && !auth.mfaVerified) {
      return next(new HttpError(403, 'Sign in again with your two-factor code', 'TWO_FACTOR_REQUIRED'));
    }
    next();
  };
}

export const userId = (req: Request) => {
  if (!req.auth) throw unauthorized();
  return req.auth.userId;
};
