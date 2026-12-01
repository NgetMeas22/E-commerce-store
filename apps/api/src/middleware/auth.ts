import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { verifySession, type SessionPayload } from '../lib/auth.js';
import { forbidden, unauthorized } from '../lib/http.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      session?: SessionPayload;
    }
  }
}

/** Reads the session cookie if present; never rejects. */
export function attachSession(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[config.cookieName];
  if (token) {
    const session = verifySession(token);
    if (session) req.session = session;
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.session) return next(unauthorized());
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.session) return next(unauthorized());
  if (req.session.role !== 'ADMIN') return next(forbidden());
  next();
}

export const userId = (req: Request) => {
  if (!req.session) throw unauthorized();
  return req.session.sub;
};
