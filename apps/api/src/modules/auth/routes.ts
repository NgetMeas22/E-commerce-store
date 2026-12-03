import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma, type Prisma, type User } from '../../lib/prisma.js';
import { body, idParam } from '../../lib/validate.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../lib/http.js';
import { burnPasswordCheck, hashPassword, needsRehash, passwordProblem, publicUser, verifyPassword } from '../../lib/auth.js';
import { decrypt, encrypt, randomToken, sha256 } from '../../lib/crypto.js';
import { emails, sendMail } from '../../lib/mailer.js';
import { audit } from '../../lib/audit.js';
import { logger } from '../../lib/logger.js';
import { TWO_FACTOR_REQUIRED } from '../../lib/permissions.js';
import { checkTotp, hashBackupCode, newBackupCodes, newTotpSecret, totpSetupPayload } from '../../lib/totp.js';
import {
  clearAuthCookies, createSession, isSessionLive, RefreshError, revokeSession, revokeUserSessions, rotateSession, sessionFromRefreshCookie,
  signMfaChallenge, verifyMfaChallenge,
} from '../../lib/sessions.js';
import { authUserSelect, requireAuth, userId, type AuthUser } from '../../middleware/auth.js';
import { authIpLimiter, forgotEmailLimiter, loginEmailLimiter, tooManyAttempts } from '../../middleware/security.js';
import { config } from '../../config.js';
import { processImage } from '../../lib/images.js';
import { registerSocialAndOtpRoutes } from './social-otp.js';

export const authRouter = Router();

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(160);
const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(80);
const password = z.string().max(128, 'Use 128 characters or fewer');
const token = z.string().trim().min(20).max(200);
const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.uploads.maxFileBytes, files: 1 } });

const invalidCredentials = () => new HttpError(401, 'Email or password is incorrect', 'INVALID_CREDENTIALS');
const firstName = (n: string) => n.split(' ')[0] ?? n;

function assertStrongPassword(pw: string, context: { email?: string; name?: string }, field = 'password') {
  const problem = passwordProblem(pw, context);
  if (problem) throw badRequest(problem, { fields: { [field]: problem } });
}

/* ---------- Helpers ---------- */

type UserRow = User;
export const isLocked = (u: UserRow) => !!u.lockedUntil && u.lockedUntil > new Date();

/** Short-lived cookie holding a two-factor challenge when sign-in arrived by redirect (Google). */
export const MFA_COOKIE = config.isProd ? '__Host-krama_mfa' : 'krama_mfa';

/** Count a failed sign-in step; the 5th in a row locks the account for 15 minutes. */
export async function recordFailure(req: Request, user: UserRow, what: string) {
  const { failedLoginCount } = await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: { increment: 1 } }, select: { failedLoginCount: true } });
  const lock = failedLoginCount >= config.auth.maxFailedLogins;
  if (lock) {
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + config.auth.lockMinutes * 60_000) } });
  }
  // The person trying is not necessarily the account owner, so the actor stays empty.
  await audit(req, {
    action: lock ? 'auth.locked' : 'auth.login_failed',
    summary: lock ? `${user.email} locked for ${config.auth.lockMinutes} minutes after ${config.auth.maxFailedLogins} failed attempts` : `Failed ${what} for ${user.email}`,
    entityType: 'User',
    entityId: user.id,
    actor: null,
    metadata: { email: user.email, step: what },
  });
}

/** Create the session and record the sign-in; returns the user as the web app sees it. */
export async function startSession(req: Request, res: Response, user: { id: string; email: string }, opts: { mfaVerified: boolean; method: string }) {
  await createSession(req, res, user.id, { mfaVerified: opts.mfaVerified });
  const updated = await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null }, select: authUserSelect });
  await audit(req, { action: 'auth.login', summary: `${updated.email} signed in (${opts.method})`, entityType: 'User', entityId: updated.id, actor: updated, metadata: { method: opts.method } });
  return publicUser(updated);
}

export async function completeLogin(req: Request, res: Response, user: { id: string; email: string }, opts: { mfaVerified: boolean; method: string }) {
  res.json({ user: await startSession(req, res, user, opts) });
}

/** Verify a TOTP code (no replay) or burn a one-time backup code. Returns how the user proved it, or null. */
async function verifySecondFactor(user: UserRow, input: { code?: string; backupCode?: string }) {
  if (!user.twoFactorSecret) return null;
  if (input.code) {
    const ok = checkTotp(decrypt(user.twoFactorSecret), input.code, user.twoFactorLastStep);
    if (!ok) return null;
    // Atomic: two requests with the same code can't both win.
    const r = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ twoFactorLastStep: null }, { twoFactorLastStep: { lt: ok.step } }] },
      data: { twoFactorLastStep: ok.step },
    });
    return r.count === 1 ? 'authenticator code' : null;
  }
  if (input.backupCode) {
    const r = await prisma.backupCode.updateMany({ where: { userId: user.id, codeHash: hashBackupCode(input.backupCode), usedAt: null }, data: { usedAt: new Date() } });
    return r.count === 1 ? 'backup code' : null;
  }
  return null;
}

async function issueToken(userId: string, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET', minutes: number) {
  const raw = randomToken();
  await prisma.$transaction(async (tx) => {
    // Only the newest link works.
    await tx.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
    await tx.authToken.create({ data: { userId, type, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + minutes * 60_000) } });
  });
  return raw;
}

async function sendVerification(user: { id: string; email: string; name: string }) {
  const raw = await issueToken(user.id, 'EMAIL_VERIFY', config.auth.verifyTokenHours * 60);
  await sendMail(emails.verify(user.email, firstName(user.name), `${config.webOrigin}/verify-email?token=${raw}`));
}

/** A valid, unused, unexpired token of this type, or a generic error (never says which check failed). */
async function consumeToken(raw: string, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET', tx: Prisma.TransactionClient) {
  const record = await tx.authToken.findUnique({ where: { tokenHash: sha256(raw) } });
  const invalid = () =>
    new HttpError(400, type === 'PASSWORD_RESET' ? 'This reset link is invalid or has expired. Request a new one.' : 'This confirmation link is invalid or has expired.', 'TOKEN_INVALID');
  if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) throw invalid();
  const used = await tx.authToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count !== 1) throw invalid();
  return record;
}

/* ---------- Register & sign in ---------- */

authRouter.post('/register', authIpLimiter, async (req, res) => {
  const data = body(req, z.object({ name, email, password }));
  assertStrongPassword(data.password, data);
  if (await prisma.user.findUnique({ where: { email: data.email } })) throw conflict('An account with this email already exists');
  const user = await prisma.user.create({
    data: { name: data.name, email: data.email, passwordHash: await hashPassword(data.password), passwordChangedAt: new Date() },
    select: authUserSelect,
  });
  await createSession(req, res, user.id, { mfaVerified: false });
  await sendVerification(user);
  await audit(req, { action: 'auth.register', summary: `${user.email} created an account`, entityType: 'User', entityId: user.id, actor: user });
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', authIpLimiter, loginEmailLimiter, async (req, res) => {
  const data = body(req, z.object({ email, password: z.string().min(1, 'Enter your password').max(128) }));
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user) {
    await burnPasswordCheck(data.password);
    await audit(req, { action: 'auth.login_failed', summary: `Failed sign-in for unknown email ${data.email}`, actor: null, metadata: { email: data.email, step: 'password' } });
    throw invalidCredentials();
  }
  if (isLocked(user)) {
    await burnPasswordCheck(data.password);
    throw tooManyAttempts();
  }
  if (!(await verifyPassword(data.password, user.passwordHash))) {
    await recordFailure(req, user, 'sign-in');
    throw invalidCredentials();
  }
  if (needsRehash(user.passwordHash)) await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(data.password) } });
  if (user.twoFactorEnabledAt) {
    // Password is right; no session until the second factor is checked.
    return res.json({ twoFactorRequired: true, challenge: signMfaChallenge(user.id) });
  }
  await completeLogin(req, res, user, { mfaVerified: false, method: 'password' });
});

authRouter.post('/login/2fa', authIpLimiter, async (req, res) => {
  const data = body(
    req,
    z
      // The challenge comes in the body (password and email-code sign-in) or in a cookie (Google sign-in redirect).
      .object({ challenge: z.string().min(20).max(2000).optional(), code: z.string().trim().max(12).optional(), backupCode: z.string().trim().max(24).optional() })
      .refine((v) => v.code || v.backupCode, { path: ['code'], message: 'Enter the 6-digit code' }),
  );
  const raw = data.challenge ?? (req.cookies?.[MFA_COOKIE] as string | undefined);
  const claims = raw ? verifyMfaChallenge(raw) : null;
  const user = claims ? await prisma.user.findUnique({ where: { id: claims.sub } }) : null;
  if (!user?.twoFactorEnabledAt) throw new HttpError(401, 'That sign-in took too long. Please start again.', 'MFA_CHALLENGE_EXPIRED');
  if (isLocked(user)) throw tooManyAttempts();
  const method = await verifySecondFactor(user, data);
  if (!method) {
    await recordFailure(req, user, 'two-factor code');
    throw badRequest('That code isn’t right. Try again.', { fields: { [data.backupCode ? 'backupCode' : 'code']: 'That code isn’t right' } });
  }
  res.clearCookie(MFA_COOKIE, { path: '/' });
  await completeLogin(req, res, user, { mfaVerified: true, method });
});

/* ---------- Session lifecycle ---------- */

authRouter.post('/refresh', async (req, res) => {
  try {
    const session = await rotateSession(req, res);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: session.userId }, select: authUserSelect });
    res.json({ user: publicUser(user) });
  } catch (e) {
    if (e instanceof RefreshError && e.code !== 'REFRESH_RACE') clearAuthCookies(res);
    if (e instanceof RefreshError && e.code === 'REFRESH_REUSED' && e.userId) {
      const owner = await prisma.user.findUnique({ where: { id: e.userId }, select: { id: true, email: true } });
      await audit(req, {
        action: 'auth.refresh_reuse',
        summary: `A rotated refresh token for ${owner?.email ?? 'a user'} was reused; the session was revoked`,
        entityType: 'User',
        entityId: e.userId,
        actor: null,
      });
    }
    throw e;
  }
});

authRouter.post('/logout', async (req, res) => {
  const sessionId = req.auth?.sessionId ?? (await sessionFromRefreshCookie(req))?.id;
  if (sessionId) await revokeSession(sessionId, 'logout');
  if (req.auth) await audit(req, { action: 'auth.logout', summary: `${req.auth.user.email} signed out`, entityType: 'Session', entityId: sessionId });
  clearAuthCookies(res);
  res.json({ ok: true });
});

authRouter.post('/logout-all', requireAuth, async (req, res) => {
  const { count } = await revokeUserSessions(userId(req), 'logout-all');
  await audit(req, { action: 'auth.logout_all', summary: `${req.auth!.user.email} signed out of all devices (${count})`, entityType: 'User', entityId: userId(req) });
  clearAuthCookies(res);
  res.json({ ok: true, revoked: count });
});

authRouter.get('/sessions', requireAuth, async (req, res) => {
  const sessions = await prisma.session.findMany({ where: { userId: userId(req), revokedAt: null }, orderBy: { lastUsedAt: 'desc' } });
  res.json({
    sessions: sessions.filter(isSessionLive).map((s) => ({
      id: s.id,
      device: s.device,
      ip: s.ip,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      current: s.id === req.auth!.sessionId,
    })),
  });
});

authRouter.delete('/sessions/:id', requireAuth, async (req, res) => {
  const sid = idParam(req.params.id);
  const session = await prisma.session.findFirst({ where: { id: sid, userId: userId(req), revokedAt: null } });
  if (!session) throw notFound('Session');
  await revokeSession(sid, 'revoked-by-user');
  await audit(req, { action: 'auth.session_revoked', summary: `${req.auth!.user.email} signed out ${session.device ?? 'a device'}`, entityType: 'Session', entityId: sid });
  if (sid === req.auth!.sessionId) clearAuthCookies(res);
  res.json({ ok: true, current: sid === req.auth!.sessionId });
});

/* ---------- Profile ---------- */

authRouter.get('/me', (req, res) => {
  res.json({ user: req.auth ? publicUser(req.auth.user) : null });
});

authRouter.patch('/me', requireAuth, authIpLimiter, async (req, res) => {
  const data = body(req, z.object({ name: name.optional(), email: email.optional(), currentPassword: z.string().max(128).optional(), newPassword: password.optional() }));
  const uid = userId(req);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: uid } });
  const update: Prisma.UserUpdateInput = {};
  const emailChanging = !!data.email && data.email !== user.email;

  if ((emailChanging || data.newPassword) && !(data.currentPassword && (await verifyPassword(data.currentPassword, user.passwordHash)))) {
    const message = data.currentPassword ? 'Current password is incorrect' : 'Enter your current password';
    throw badRequest(message, { fields: { currentPassword: message } });
  }
  if (data.name) update.name = data.name;
  if (emailChanging) {
    if (await prisma.user.findUnique({ where: { email: data.email! } })) throw conflict('That email is already in use');
    update.email = data.email;
    update.emailVerifiedAt = null;
  }
  if (data.newPassword) {
    assertStrongPassword(data.newPassword, { email: data.email ?? user.email, name: data.name ?? user.name }, 'newPassword');
    update.passwordHash = await hashPassword(data.newPassword);
    update.passwordChangedAt = new Date();
  }
  const updated = await prisma.user.update({ where: { id: uid }, data: update, select: authUserSelect });

  if (data.newPassword) {
    // Anyone else signed in with the old password is signed out; this device stays signed in.
    await revokeUserSessions(uid, 'password-changed', req.auth!.sessionId);
    await sendMail(emails.passwordChanged(updated.email, firstName(updated.name)));
    await audit(req, { action: 'auth.password_changed', summary: `${updated.email} changed their password`, entityType: 'User', entityId: uid });
  }
  if (emailChanging) await sendVerification(updated);
  res.json({ user: publicUser(updated) });
});

/** Store a safe, resized avatar. The original is never kept, so profile uploads get the same EXIF/GPS stripping as product photos. */
authRouter.post('/me/avatar', requireAuth, authIpLimiter, avatarUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a profile image');
  if (!req.file.mimetype.startsWith('image/')) throw badRequest('Choose an image file');
  const image = await processImage(req.file.buffer);
  const updated = await prisma.user.update({ where: { id: userId(req) }, data: { avatarUrl: image.url }, select: authUserSelect });
  res.status(201).json({ user: publicUser(updated) });
});

/* ---------- Password reset ---------- */

authRouter.post('/forgot', authIpLimiter, forgotEmailLimiter, async (req, res) => {
  const data = body(req, z.object({ email }));
  // Same answer, same speed, whether or not the account exists: the work happens after responding.
  res.json({ ok: true });
  try {
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    if (!user) return;
    const raw = await issueToken(user.id, 'PASSWORD_RESET', config.auth.resetTokenMinutes);
    await sendMail(emails.resetPassword(user.email, firstName(user.name), `${config.webOrigin}/reset-password?token=${raw}`));
    await audit(req, { action: 'auth.password_reset_requested', summary: `Password reset requested for ${user.email}`, entityType: 'User', entityId: user.id, actor: null });
  } catch (err) {
    logger.error({ err }, 'Password reset request failed');
  }
});

authRouter.post('/reset', authIpLimiter, async (req, res) => {
  const data = body(req, z.object({ token, password }));
  const user = await prisma.$transaction(async (tx) => {
    const record = await consumeToken(data.token, 'PASSWORD_RESET', tx);
    const owner = await tx.user.findUniqueOrThrow({ where: { id: record.userId } });
    assertStrongPassword(data.password, owner);
    const updated = await tx.user.update({
      where: { id: owner.id },
      data: {
        passwordHash: await hashPassword(data.password),
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
        // Following the emailed link proves the address.
        emailVerifiedAt: owner.emailVerifiedAt ?? new Date(),
      },
      select: authUserSelect,
    });
    await revokeUserSessions(owner.id, 'password-reset', undefined, tx);
    return updated;
  });
  await sendMail(emails.passwordChanged(user.email, firstName(user.name)));
  await audit(req, { action: 'auth.password_reset', summary: `${user.email} reset their password; all sessions signed out`, entityType: 'User', entityId: user.id, actor: user });
  clearAuthCookies(res);
  res.json({ ok: true });
});

/* ---------- Email verification ---------- */

authRouter.post('/verify-email', authIpLimiter, async (req, res) => {
  const data = body(req, z.object({ token }));
  const user = await prisma.$transaction(async (tx) => {
    const record = await consumeToken(data.token, 'EMAIL_VERIFY', tx);
    return tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() }, select: authUserSelect });
  });
  await audit(req, { action: 'auth.email_verified', summary: `${user.email} confirmed their email`, entityType: 'User', entityId: user.id, actor: user });
  res.json({ ok: true });
});

authRouter.post('/verify-email/resend', requireAuth, authIpLimiter, async (req, res) => {
  const user = req.auth!.user;
  if (user.emailVerifiedAt) return res.json({ ok: true, alreadyVerified: true });
  await sendVerification(user);
  res.json({ ok: true });
});

/* ---------- Two-factor ---------- */

async function fullUser(req: Request) {
  return prisma.user.findUniqueOrThrow({ where: { id: userId(req) } });
}

authRouter.get('/2fa', requireAuth, async (req, res) => {
  const user: AuthUser = req.auth!.user;
  const remaining = await prisma.backupCode.count({ where: { userId: user.id, usedAt: null } });
  res.json({ enabled: !!user.twoFactorEnabledAt, required: TWO_FACTOR_REQUIRED.includes(user.role), backupCodesRemaining: user.twoFactorEnabledAt ? remaining : 0 });
});

authRouter.post('/2fa/setup', requireAuth, authIpLimiter, async (req, res) => {
  const user = await fullUser(req);
  if (user.twoFactorEnabledAt) throw conflict('Two-factor authentication is already on');
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { twoFactorPendingSecret: encrypt(secret) } });
  res.json(await totpSetupPayload(user.email, secret));
});

authRouter.post('/2fa/enable', requireAuth, authIpLimiter, async (req, res) => {
  const { code } = body(req, z.object({ code: z.string().trim().max(12) }));
  const user = await fullUser(req);
  if (user.twoFactorEnabledAt) throw conflict('Two-factor authentication is already on');
  if (!user.twoFactorPendingSecret) throw new HttpError(400, 'Start the setup again', 'SETUP_EXPIRED');
  const ok = checkTotp(decrypt(user.twoFactorPendingSecret), code, null);
  if (!ok) throw badRequest('That code isn’t right. Check the time on your phone and try again.', { fields: { code: 'That code isn’t right' } });
  const codes = newBackupCodes();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.backupCode.deleteMany({ where: { userId: user.id } });
    await tx.backupCode.createMany({ data: codes.map((c) => ({ userId: user.id, codeHash: hashBackupCode(c) })) });
    // This session just proved possession of the authenticator.
    await tx.session.update({ where: { id: req.auth!.sessionId }, data: { mfaVerified: true } });
    return tx.user.update({
      where: { id: user.id },
      data: { twoFactorSecret: user.twoFactorPendingSecret, twoFactorPendingSecret: null, twoFactorEnabledAt: new Date(), twoFactorLastStep: ok.step },
      select: authUserSelect,
    });
  });
  await audit(req, { action: 'auth.2fa_enabled', summary: `${updated.email} turned on two-factor authentication`, entityType: 'User', entityId: user.id });
  res.json({ user: publicUser(updated), backupCodes: codes });
});

const secondFactorInput = z
  .object({ code: z.string().trim().max(12).optional(), backupCode: z.string().trim().max(24).optional() })
  .refine((v) => v.code || v.backupCode, { path: ['code'], message: 'Enter the 6-digit code' });

authRouter.post('/2fa/disable', requireAuth, authIpLimiter, async (req, res) => {
  const data = body(req, secondFactorInput.and(z.object({ password: z.string().min(1, 'Enter your password').max(128) })));
  const user = await fullUser(req);
  if (TWO_FACTOR_REQUIRED.includes(user.role)) throw forbidden('Two-factor authentication is required for your role');
  if (!user.twoFactorEnabledAt) return res.json({ user: publicUser(user) });
  if (!(await verifyPassword(data.password, user.passwordHash))) throw badRequest('Password is incorrect', { fields: { password: 'Password is incorrect' } });
  if (!(await verifySecondFactor(user, data))) throw badRequest('That code isn’t right', { fields: { code: 'That code isn’t right' } });
  const updated = await prisma.$transaction(async (tx) => {
    await tx.backupCode.deleteMany({ where: { userId: user.id } });
    return tx.user.update({
      where: { id: user.id },
      data: { twoFactorSecret: null, twoFactorPendingSecret: null, twoFactorEnabledAt: null, twoFactorLastStep: null },
      select: authUserSelect,
    });
  });
  await audit(req, { action: 'auth.2fa_disabled', summary: `${updated.email} turned off two-factor authentication`, entityType: 'User', entityId: user.id });
  res.json({ user: publicUser(updated) });
});

authRouter.post('/2fa/backup-codes', requireAuth, authIpLimiter, async (req, res) => {
  const data = body(req, secondFactorInput);
  const user = await fullUser(req);
  if (!user.twoFactorEnabledAt) throw badRequest('Turn on two-factor authentication first');
  if (!(await verifySecondFactor(user, data))) throw badRequest('That code isn’t right', { fields: { code: 'That code isn’t right' } });
  const codes = newBackupCodes();
  await prisma.$transaction(async (tx) => {
    await tx.backupCode.deleteMany({ where: { userId: user.id } });
    await tx.backupCode.createMany({ data: codes.map((c) => ({ userId: user.id, codeHash: hashBackupCode(c) })) });
  });
  await audit(req, { action: 'auth.backup_codes_regenerated', summary: `${user.email} generated new backup codes`, entityType: 'User', entityId: user.id });
  res.json({ backupCodes: codes });
});

registerSocialAndOtpRoutes(authRouter);
