import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import { config } from '../../config.js';
import { audit } from '../../lib/audit.js';
import { hashPassword } from '../../lib/auth.js';
import { keyedHash, randomToken, safeEqual } from '../../lib/crypto.js';
import { assertDeliverableEmail } from '../../lib/email-domain.js';
import { exchangeGoogleCode, googleAuthUrl, googleEnabled } from '../../lib/google.js';
import { badRequest, HttpError } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { emails, mailConfigured, mailer } from '../../lib/mailer.js';
import { ROLE_PERMISSIONS } from '../../lib/permissions.js';
import { prisma, type User } from '../../lib/prisma.js';
import { revokeUserSessions, signMfaChallenge, signOAuthState, verifyOAuthState } from '../../lib/sessions.js';
import { body } from '../../lib/validate.js';
import { authIpLimiter, loginEmailLimiter, otpEmailLimiter, tooManyAttempts } from '../../middleware/security.js';
import { completeLogin, isLocked, MFA_COOKIE, recordFailure, startSession } from './routes.js';

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(160);
const otpCode = z
  .string()
  .trim()
  .transform((s) => s.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'));

const OAUTH_COOKIE = config.isProd ? '__Host-krama_oauth' : 'krama_oauth';
const cookieOpts = { httpOnly: true, sameSite: 'lax' as const, secure: config.isProd, path: '/' };

const safeNext = (next: unknown) => (typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/account');

function nameFromEmail(addr: string) {
  const local = addr.split('@')[0] ?? '';
  const cleaned = local.replace(/[._+-]+/g, ' ').replace(/\d+/g, '').trim();
  if (cleaned.length >= 2) {
    return cleaned
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
      .slice(0, 80);
  }
  return 'KRAMA Member';
}

function redirectError(res: Response, code: string) {
  return res.redirect(`${config.webOrigin}/login?error=${encodeURIComponent(code)}`);
}

/**
 * Someone just proved they own this account's email (with Google, or a code sent to it). If the account was never
 * verified, whoever set it up never proved that: it may be someone else who registered the address first and is waiting
 * for its owner to arrive (pre-account takeover). So the proven owner takes it over clean: the password, two-factor and
 * every session set up before now stop working. A verified account is returned unchanged.
 */
async function claimUnverifiedAccount(req: Request, user: User, how: 'Google' | 'email code'): Promise<User> {
  if (user.emailVerifiedAt) return user;
  const passwordHash = await hashPassword(randomToken(32));
  const claimed = await prisma.$transaction(async (tx) => {
    await revokeUserSessions(user.id, 'email-claimed', undefined, tx);
    await tx.backupCode.deleteMany({ where: { userId: user.id } });
    return tx.user.update({
      where: { id: user.id },
      data: {
        emailVerifiedAt: new Date(),
        passwordHash,
        passwordChangedAt: new Date(),
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorEnabledAt: null,
        twoFactorLastStep: null,
      },
    });
  });
  await audit(req, {
    action: 'auth.email_claimed',
    summary: `${user.email} proved their email with ${how}; the unverified account's password, two-factor and sessions were reset`,
    entityType: 'User',
    entityId: user.id,
    actor: claimed,
  });
  return claimed;
}

export function registerSocialAndOtpRoutes(router: Router) {
  /* ---------- Auth capabilities ---------- */

  router.get('/methods', (_req, res) => {
    res.json({
      google: googleEnabled(),
      emailOtp: true,
      mailConfigured: mailConfigured(),
    });
  });

  /* ---------- Google OAuth (OIDC + PKCE) ---------- */

  router.get('/google', authIpLimiter, (req, res) => {
    if (!googleEnabled()) {
      return redirectError(res, 'google_not_configured');
    }
    const next = safeNext(req.query.next);
    const state = randomToken(24);
    const nonce = randomToken(24);
    const verifier = randomToken(32);
    const loginHint = typeof req.query.email === 'string' && req.query.email.includes('@') ? req.query.email.trim().slice(0, 160) : undefined;

    res.cookie(OAUTH_COOKIE, signOAuthState({ state, nonce, verifier, next }), { ...cookieOpts, maxAge: 10 * 60_000 });
    res.redirect(googleAuthUrl({ state, nonce, verifier, loginHint }));
  });

  router.get('/callback/google', authIpLimiter, async (req, res) => {
    const rawCookie = req.cookies?.[OAUTH_COOKIE] as string | undefined;
    res.clearCookie(OAUTH_COOKIE, cookieOpts);

    if (req.query.error) {
      return redirectError(res, req.query.error === 'access_denied' ? 'google_cancelled' : 'google_failed');
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const claims = rawCookie ? verifyOAuthState(rawCookie) : null;
    if (!claims || !code || !state || !safeEqual(claims.state, state)) {
      return redirectError(res, 'google_expired');
    }

    let profile;
    try {
      profile = await exchangeGoogleCode(code, claims.verifier, claims.nonce);
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'Google OAuth callback exchange failed');
      return redirectError(res, 'google_failed');
    }

    if (!profile.emailVerified) {
      await audit(req, {
        action: 'auth.login_failed',
        summary: `Blocked Google sign-in for unverified email ${profile.email}`,
        actor: null,
        metadata: { email: profile.email, step: 'google_unverified' },
      });
      return redirectError(res, 'google_unverified');
    }

    try {
      await assertDeliverableEmail(profile.email);
    } catch (err) {
      await audit(req, {
        action: 'auth.login_failed',
        summary: `Blocked Google sign-in for fake/disposable email ${profile.email}`,
        actor: null,
        metadata: { email: profile.email, step: 'google_email_rejected' },
      });
      const code = err instanceof HttpError && err.code === 'EMAIL_DISPOSABLE' ? 'email_disposable' : 'email_invalid';
      return redirectError(res, code);
    }

    let user = await prisma.user.findUnique({ where: { googleId: profile.sub } });
    if (!user) {
      const byEmail = await prisma.user.findUnique({ where: { email: profile.email } });
      if (byEmail) {
        if (byEmail.googleId && byEmail.googleId !== profile.sub) {
          return redirectError(res, 'google_conflict');
        }
        user = await claimUnverifiedAccount(req, byEmail, 'Google');
        user = await prisma.user.update({ where: { id: user.id }, data: { googleId: profile.sub } });
        await audit(req, {
          action: 'auth.google_linked',
          summary: `${user.email} linked their Google account`,
          entityType: 'User',
          entityId: user.id,
          actor: user,
        });
      } else {
        user = await prisma.user.create({
          data: {
            email: profile.email,
            name: profile.name.slice(0, 80) || nameFromEmail(profile.email),
            passwordHash: await hashPassword(randomToken(32)),
            googleId: profile.sub,
            emailVerifiedAt: new Date(),
          },
        });
        await audit(req, {
          action: 'auth.register',
          summary: `${user.email} created an account with Google`,
          entityType: 'User',
          entityId: user.id,
          actor: user,
        });
      }
    } else if (!user.emailVerifiedAt && user.email === profile.email) {
      // Only the address Google vouched for: after an email change, the new address still needs its own proof.
      user = await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    }

    if (isLocked(user)) {
      return redirectError(res, 'account_locked');
    }

    if (user.twoFactorEnabledAt) {
      res.cookie(MFA_COOKIE, signMfaChallenge(user.id), { ...cookieOpts, maxAge: config.auth.mfaChallengeMinutes * 60_000 });
      return res.redirect(`${config.webOrigin}/login?twoFactor=1&next=${encodeURIComponent(claims.next)}`);
    }

    const pub = await startSession(req, res, user, { mfaVerified: false, method: 'google' });
    const dest = pub.twoFactorSetupRequired
      ? '/account/security?setup=2fa'
      : ROLE_PERMISSIONS[pub.role].includes('admin:access') && claims.next === '/account'
        ? '/admin'
        : claims.next;
    return res.redirect(`${config.webOrigin}${dest}`);
  });

  /* ---------- Email OTP (6-digit code, disposable + MX blocked) ---------- */

  router.post('/otp/send', authIpLimiter, otpEmailLimiter, async (req: Request, res: Response) => {
    const data = body(req, z.object({ email }));

    // Strictly reject disposable or undeliverable domains before creating/sending any code.
    await assertDeliverableEmail(data.email);

    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing && isLocked(existing)) throw tooManyAttempts();

    const recent = await prisma.loginCode.findFirst({
      where: { email: data.email, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (recent) {
      const elapsedMs = Date.now() - recent.createdAt.getTime();
      const waitSec = Math.ceil((config.loginCode.resendSeconds * 1000 - elapsedMs) / 1000);
      if (waitSec > 0) {
        throw new HttpError(429, `Please wait ${waitSec}s before requesting another code.`, 'OTP_COOLDOWN', { retryAfter: waitSec });
      }
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(config.loginCode.digits, '0');
    const record = await prisma.$transaction(async (tx) => {
      await tx.loginCode.updateMany({ where: { email: data.email, usedAt: null }, data: { usedAt: new Date() } });
      return tx.loginCode.create({
        data: {
          email: data.email,
          codeHash: keyedHash(`${data.email}:${code}`),
          expiresAt: new Date(Date.now() + config.loginCode.minutes * 60_000),
          ip: req.ip ?? null,
        },
      });
    });

    try {
      await mailer.send(emails.loginCode(data.email, code, config.loginCode.minutes));
    } catch (err) {
      logger.error({ err, to: data.email }, 'Failed to send OTP email');
      await prisma.loginCode.update({ where: { id: record.id }, data: { usedAt: new Date() } }).catch(() => undefined);
      throw new HttpError(503, 'We couldn’t send the verification code right now. Please try again.', 'MAIL_SEND_FAILED');
    }

    await audit(req, {
      action: 'auth.login_code_sent',
      summary: `Sign-in code sent to ${data.email}`,
      entityType: 'User',
      entityId: existing?.id,
      actor: existing ?? null,
      metadata: { email: data.email },
    });

    res.json({
      ok: true,
      expiresInSeconds: config.loginCode.minutes * 60,
      resendAfterSeconds: config.loginCode.resendSeconds,
    });
  });

  router.post('/otp/verify', authIpLimiter, loginEmailLimiter, async (req: Request, res: Response) => {
    const data = body(req, z.object({ email, code: otpCode }));

    await assertDeliverableEmail(data.email);

    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing && isLocked(existing)) throw tooManyAttempts();

    const record = await prisma.loginCode.findFirst({
      where: { email: data.email, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    const invalidCode = (msg = 'This code is invalid or has expired. Request a new one.') =>
      badRequest(msg, { fields: { code: msg } });

    if (!record || record.attempts >= config.loginCode.maxAttempts) {
      throw invalidCode();
    }

    const expectedHash = keyedHash(`${data.email}:${data.code}`);
    if (!safeEqual(expectedHash, record.codeHash)) {
      const updated = await prisma.loginCode.update({
        where: { id: record.id },
        data: {
          attempts: { increment: 1 },
          ...(record.attempts + 1 >= config.loginCode.maxAttempts ? { usedAt: new Date() } : {}),
        },
      });
      if (existing) await recordFailure(req, existing, 'email code');
      if (updated.attempts >= config.loginCode.maxAttempts) {
        throw invalidCode('Too many wrong codes. Please request a new one.');
      }
      throw invalidCode('That code isn’t right. Check your email and try again.');
    }

    const burned = await prisma.loginCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (burned.count !== 1) throw invalidCode();

    let user = existing;
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: data.email,
          name: nameFromEmail(data.email),
          passwordHash: await hashPassword(randomToken(32)),
          emailVerifiedAt: new Date(),
        },
      });
      await audit(req, {
        action: 'auth.register',
        summary: `${user.email} created an account with email code`,
        entityType: 'User',
        entityId: user.id,
        actor: user,
      });
    } else {
      user = await claimUnverifiedAccount(req, user, 'email code');
    }

    if (user.twoFactorEnabledAt) {
      return res.json({ twoFactorRequired: true, challenge: signMfaChallenge(user.id) });
    }

    await completeLogin(req, res, user, { mfaVerified: false, method: 'email_otp' });
  });
}
