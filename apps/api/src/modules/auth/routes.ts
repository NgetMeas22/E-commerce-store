import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { body } from '../../lib/validate.js';
import { clearSessionCookie, hashPassword, publicUser, setSessionCookie, verifyPassword } from '../../lib/auth.js';
import { badRequest, conflict, unauthorized } from '../../lib/http.js';
import { requireAuth, userId } from '../../middleware/auth.js';
import { config } from '../../config.js';

export const authRouter = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a few minutes.' } },
});

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(160);
const password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(80);

authRouter.post('/register', limiter, async (req, res) => {
  const data = body(req, z.object({ name, email, password }));
  const exists = await prisma.user.findUnique({ where: { email: data.email } });
  if (exists) throw conflict('An account with this email already exists');
  const user = await prisma.user.create({
    data: { name: data.name, email: data.email, passwordHash: await hashPassword(data.password) },
  });
  setSessionCookie(res, { sub: user.id, role: user.role });
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', limiter, async (req, res) => {
  const data = body(req, z.object({ email, password: z.string().min(1, 'Enter your password') }));
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user || !(await verifyPassword(data.password, user.passwordHash))) {
    throw unauthorized('Email or password is incorrect');
  }
  setSessionCookie(res, { sub: user.id, role: user.role });
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', async (req, res) => {
  if (!req.session) return res.json({ user: null });
  const user = await prisma.user.findUnique({ where: { id: req.session.sub } });
  if (!user) {
    clearSessionCookie(res);
    return res.json({ user: null });
  }
  res.json({ user: publicUser(user) });
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const data = body(
    req,
    z.object({
      name: name.optional(),
      email: email.optional(),
      currentPassword: z.string().optional(),
      newPassword: password.optional(),
    }),
  );
  const id = userId(req);
  const user = await prisma.user.findUniqueOrThrow({ where: { id } });
  const update: { name?: string; email?: string; passwordHash?: string } = {};
  if (data.name) update.name = data.name;
  if (data.email && data.email !== user.email) {
    if (await prisma.user.findUnique({ where: { email: data.email } })) throw conflict('That email is already in use');
    update.email = data.email;
  }
  if (data.newPassword) {
    if (!data.currentPassword || !(await verifyPassword(data.currentPassword, user.passwordHash))) {
      throw badRequest('Current password is incorrect', { fields: { currentPassword: 'Current password is incorrect' } });
    }
    update.passwordHash = await hashPassword(data.newPassword);
  }
  const updated = await prisma.user.update({ where: { id }, data: update });
  res.json({ user: publicUser(updated) });
});
