import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Response, CookieOptions } from 'express';
import { config } from '../config.js';

export type SessionPayload = { sub: string; role: 'CUSTOMER' | 'ADMIN' };

export const hashPassword = (password: string) => bcrypt.hash(password, config.isTest ? 4 : 11);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

export function signSession(payload: SessionPayload) {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: `${config.sessionDays}d` });
}

export function verifySession(token: string): SessionPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === 'object' && decoded && 'sub' in decoded) return decoded as SessionPayload;
    return null;
  } catch {
    return null;
  }
}

const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.isProd,
  path: '/',
};

export function setSessionCookie(res: Response, payload: SessionPayload) {
  res.cookie(config.cookieName, signSession(payload), {
    ...cookieOptions,
    maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(config.cookieName, cookieOptions);
}

export function publicUser(u: { id: string; email: string; name: string; role: string; createdAt: Date }) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, createdAt: u.createdAt };
}
