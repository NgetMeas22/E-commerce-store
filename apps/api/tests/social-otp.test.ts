import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { setMxResolverForTests } from '../src/lib/email-domain.js';
import { setGoogleExchangeForTests } from '../src/lib/google.js';
import { outbox } from '../src/lib/mailer.js';
import { prisma } from '../src/lib/prisma.js';
import { browser, cookieFrom, mailTo, ORIGIN, STRONG_PASSWORD, tokenFrom, totp, type Agent } from './helpers.js';

const app = createApp();
const { access: AT, refresh: RT } = config.auth.cookies;

const otpFrom = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? '';

/** Someone registers another person's address with their own password and two-factor, and stays signed in. */
async function squat(prefix: string) {
  const email = `${prefix}.${Date.now()}@realmail.example`;
  const squatter = browser(app);
  expect((await squatter.post('/api/auth/register').send({ name: 'Squatter', email, password: STRONG_PASSWORD })).status).toBe(201);
  const setup = await squatter.post('/api/auth/2fa/setup');
  expect((await squatter.post('/api/auth/2fa/enable').send({ code: totp(setup.body.secret) })).status).toBe(200);
  return { email, squatter };
}

/** The squatter's session, password and two-factor no longer work, and the takeover is in the audit log. */
async function expectLockedOut(email: string, squatter: Agent) {
  expect((await squatter.get('/api/auth/me')).body.user).toBeNull();
  const login = await browser(app).post('/api/auth/login').send({ email, password: STRONG_PASSWORD });
  expect(login.status).toBe(401);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  expect(user.twoFactorEnabledAt).toBeNull();
  expect(await prisma.backupCode.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.auditLog.count({ where: { action: 'auth.email_claimed', entityId: user.id } })).toBe(1);
}

beforeEach(() => {
  setMxResolverForTests(async (domain) => {
    if (domain === 'no-mx.invalid') throw Object.assign(new Error('No MX'), { code: 'ENODATA' });
    if (domain === 'null-mx.invalid') return [{ exchange: '.', priority: 0 }];
    if (domain === 'dns-down.invalid') throw Object.assign(new Error('Timeout'), { code: 'ETIMEOUT' });
    return [{ exchange: `mx.${domain}`, priority: 10 }];
  });
});

afterEach(() => {
  setMxResolverForTests(null);
  setGoogleExchangeForTests(null);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('email OTP sign-in and disposable domain protection', () => {
  it('blocks disposable domains and domains without valid MX records', async () => {
    const mailCountBefore = outbox.length;

    const disposable = await browser(app).post('/api/auth/otp/send').send({ email: 'throwaway@mailinator.com' });
    expect(disposable.status).toBe(400);
    expect(disposable.body.error.code).toBe('EMAIL_DISPOSABLE');

    const wildcard = await browser(app).post('/api/auth/otp/send').send({ email: 'alias@sub.33mail.com' });
    expect(wildcard.status).toBe(400);
    expect(wildcard.body.error.code).toBe('EMAIL_DISPOSABLE');

    const noMx = await browser(app).post('/api/auth/otp/send').send({ email: 'user@no-mx.invalid' });
    expect(noMx.status).toBe(400);
    expect(noMx.body.error.code).toBe('EMAIL_DOMAIN_INVALID');

    const nullMx = await browser(app).post('/api/auth/otp/send').send({ email: 'user@null-mx.invalid' });
    expect(nullMx.status).toBe(400);
    expect(nullMx.body.error.code).toBe('EMAIL_DOMAIN_INVALID');

    const dnsDown = await browser(app).post('/api/auth/otp/send').send({ email: 'user@dns-down.invalid' });
    expect(dnsDown.status).toBe(503);
    expect(dnsDown.body.error.code).toBe('EMAIL_CHECK_UNAVAILABLE');

    expect(outbox.length).toBe(mailCountBefore);
  });

  it('sends a 6-digit OTP valid for 5 minutes, enforces cooldown, verifies once, and creates a session', async () => {
    const email = `otp.${Date.now()}@realmail.example`;
    const send = await browser(app).post('/api/auth/otp/send').send({ email });
    expect(send.status).toBe(200);
    expect(send.body).toMatchObject({ ok: true, expiresInSeconds: 300, resendAfterSeconds: 60 });

    const mail = await mailTo(email, /sign-in code/i);
    const code = otpFrom(mail.text);
    expect(code).toMatch(/^\d{6}$/);

    // Stored hashed, never plaintext, with 5-minute TTL.
    const row = await prisma.loginCode.findFirstOrThrow({ where: { email }, orderBy: { createdAt: 'desc' } });
    expect(row.codeHash).not.toBe(code);
    expect(Math.abs(row.expiresAt.getTime() - row.createdAt.getTime() - 5 * 60_000)).toBeLessThan(2000);

    // Resend cooldown prevents rapid spam.
    const tooSoon = await browser(app).post('/api/auth/otp/send').send({ email });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.error.code).toBe('OTP_COOLDOWN');

    // Wrong code is rejected and increments attempts.
    const wrong = await browser(app).post('/api/auth/otp/verify').send({ email, code: code === '000000' ? '111111' : '000000' });
    expect(wrong.status).toBe(400);
    expect((await prisma.loginCode.findUniqueOrThrow({ where: { id: row.id } })).attempts).toBe(1);

    // Correct code signs in and marks email verified.
    const agent = browser(app);
    const verify = await agent.post('/api/auth/otp/verify').send({ email, code });
    expect(verify.status).toBe(200);
    expect(verify.body.user).toMatchObject({ email, emailVerified: true, role: 'CUSTOMER' });
    expect(cookieFrom(verify, AT)).toBeTruthy();
    expect(cookieFrom(verify, RT)).toBeTruthy();
    expect((await agent.get('/api/auth/me')).body.user.email).toBe(email);

    // Replay is rejected.
    const replay = await browser(app).post('/api/auth/otp/verify').send({ email, code });
    expect(replay.status).toBe(400);
  });

  it('rejects expired OTPs and invalidates after 5 wrong guesses', async () => {
    const email = `otp.expire.${Date.now()}@realmail.example`;
    await browser(app).post('/api/auth/otp/send').send({ email });
    const row = await prisma.loginCode.findFirstOrThrow({ where: { email }, orderBy: { createdAt: 'desc' } });

    await prisma.loginCode.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await browser(app).post('/api/auth/otp/verify').send({ email, code: '123456' });
    expect(expired.status).toBe(400);

    // Request a fresh code and exhaust 5 attempts.
    await browser(app).post('/api/auth/otp/send').send({ email });
    const mail = await mailTo(email, /sign-in code/i);
    const code = otpFrom(mail.text);
    const wrongCode = code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) {
      expect((await browser(app).post('/api/auth/otp/verify').send({ email, code: wrongCode })).status).toBe(400);
    }
    // Even the real code can no longer be used after 5 failed guesses.
    expect((await browser(app).post('/api/auth/otp/verify').send({ email, code })).status).toBe(400);
  });
});

describe('Google OAuth sign-in', () => {
  it('initiates OAuth with PKCE + state and completes sign-in for verified real emails', async () => {
    const email = `google.${Date.now()}@gmail.com`;
    setGoogleExchangeForTests(async () => ({
      sub: `sub-${Date.now()}`,
      email,
      emailVerified: true,
      name: 'Google Shopper',
    }));

    const agent = browser(app);
    const start = await agent.get('/api/auth/google?next=/shop');
    expect(start.status).toBe(302);
    const authUrl = new URL(start.headers.location!);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback/google`);
    const state = authUrl.searchParams.get('state')!;
    expect(state).toBeTruthy();

    // Bad state is rejected.
    const badState = await agent.get('/api/auth/callback/google?code=abc&state=wrong-state');
    expect(badState.status).toBe(302);
    expect(badState.headers.location).toContain('/login?error=google_expired');

    // Re-initiate and complete with matching state.
    const start2 = await agent.get('/api/auth/google?next=/shop');
    const state2 = new URL(start2.headers.location!).searchParams.get('state')!;
    const cb = await agent.get(`/api/auth/callback/google?code=valid-code&state=${encodeURIComponent(state2)}`);
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe(`${ORIGIN}/shop`);
    expect(cookieFrom(cb, AT)).toBeTruthy();
    expect(cookieFrom(cb, RT)).toBeTruthy();

    const me = await agent.get('/api/auth/me');
    expect(me.body.user).toMatchObject({ email, name: 'Google Shopper', emailVerified: true });
  });

  it('blocks unverified and fake/disposable emails during Google callback', async () => {
    setGoogleExchangeForTests(async () => ({
      sub: 'sub-unverified',
      email: 'unverified@gmail.com',
      emailVerified: false,
      name: 'Unverified',
    }));
    const agent1 = browser(app);
    const s1 = await agent1.get('/api/auth/google');
    const st1 = new URL(s1.headers.location!).searchParams.get('state')!;
    const cb1 = await agent1.get(`/api/auth/callback/google?code=c&state=${encodeURIComponent(st1)}`);
    expect(cb1.status).toBe(302);
    expect(cb1.headers.location).toContain('/login?error=google_unverified');
    expect((await agent1.get('/api/auth/me')).body.user).toBeNull();

    setGoogleExchangeForTests(async () => ({
      sub: 'sub-disposable',
      email: 'fake@mailinator.com',
      emailVerified: true,
      name: 'Fake User',
    }));
    const agent2 = browser(app);
    const s2 = await agent2.get('/api/auth/google');
    const st2 = new URL(s2.headers.location!).searchParams.get('state')!;
    const cb2 = await agent2.get(`/api/auth/callback/google?code=c&state=${encodeURIComponent(st2)}`);
    expect(cb2.status).toBe(302);
    expect(cb2.headers.location).toContain('/login?error=email_disposable');
    expect((await agent2.get('/api/auth/me')).body.user).toBeNull();
  });

  it('links an existing verified user and enforces 2FA challenge cookie when enabled', async () => {
    const email = `twofa.google.${Date.now()}@gmail.com`;
    const agent = browser(app);
    await agent.post('/api/auth/register').send({ name: 'Two Factor User', email, password: STRONG_PASSWORD });
    const confirm = await mailTo(email, /confirm your email/i);
    expect((await browser(app).post('/api/auth/verify-email').send({ token: tokenFrom(confirm.text) })).status).toBe(200);
    const setup = await agent.post('/api/auth/2fa/setup');
    await agent.post('/api/auth/2fa/enable').send({ code: totp(setup.body.secret) });

    setGoogleExchangeForTests(async () => ({
      sub: `sub-2fa-${Date.now()}`,
      email,
      emailVerified: true,
      name: 'Two Factor User',
    }));

    const gAgent = browser(app);
    const start = await gAgent.get('/api/auth/google?next=/account');
    const state = new URL(start.headers.location!).searchParams.get('state')!;
    const cb = await gAgent.get(`/api/auth/callback/google?code=c&state=${encodeURIComponent(state)}`);
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toContain('/login?twoFactor=1');
    expect(cookieFrom(cb, AT)).toBeUndefined();

    const finish = await gAgent.post('/api/auth/login/2fa').send({ code: totp(setup.body.secret, 1) });
    expect(finish.status).toBe(200);
    expect(finish.body.user.email).toBe(email);
    expect(cookieFrom(finish, AT)).toBeTruthy();
  });

  it('resets an unverified account when its email owner arrives with Google, so whoever registered it first is locked out', async () => {
    const { email, squatter } = await squat('pre.google');
    setGoogleExchangeForTests(async () => ({ sub: `sub-owner-${Date.now()}`, email, emailVerified: true, name: 'Real Owner' }));

    const owner = browser(app);
    const start = await owner.get('/api/auth/google?next=/account');
    const state = new URL(start.headers.location!).searchParams.get('state')!;
    const cb = await owner.get(`/api/auth/callback/google?code=c&state=${encodeURIComponent(state)}`);
    expect(cb.headers.location).toBe(`${ORIGIN}/account`);
    expect((await owner.get('/api/auth/me')).body.user).toMatchObject({ email, emailVerified: true, twoFactorEnabled: false });

    await expectLockedOut(email, squatter);
  });

  it('resets an unverified account when its email owner signs in with an email code', async () => {
    const { email, squatter } = await squat('pre.otp');
    const owner = browser(app);
    expect((await owner.post('/api/auth/otp/send').send({ email })).status).toBe(200);
    const code = otpFrom((await mailTo(email, /sign-in code/i)).text);
    const verify = await owner.post('/api/auth/otp/verify').send({ email, code });
    expect(verify.status).toBe(200);
    expect(verify.body.twoFactorRequired).toBeUndefined();
    expect((await owner.get('/api/auth/me')).body.user).toMatchObject({ email, emailVerified: true });

    await expectLockedOut(email, squatter);
  });

  it('keeps a verified account as it is when its owner signs in with an email code', async () => {
    const email = `kept.${Date.now()}@realmail.example`;
    const agent = browser(app);
    await agent.post('/api/auth/register').send({ name: 'Kept Owner', email, password: STRONG_PASSWORD });
    const confirm = await mailTo(email, /confirm your email/i);
    await browser(app).post('/api/auth/verify-email').send({ token: tokenFrom(confirm.text) });

    await browser(app).post('/api/auth/otp/send').send({ email });
    const code = otpFrom((await mailTo(email, /sign-in code/i)).text);
    expect((await browser(app).post('/api/auth/otp/verify').send({ email, code })).status).toBe(200);

    expect((await agent.get('/api/auth/me')).body.user?.email).toBe(email);
    expect((await browser(app).post('/api/auth/login').send({ email, password: STRONG_PASSWORD })).status).toBe(200);
  });

  it('verifies only the address Google vouched for, not a newer unconfirmed one', async () => {
    const first = `linked.${Date.now()}@gmail.com`;
    const sub = `sub-linked-${Date.now()}`;
    setGoogleExchangeForTests(async () => ({ sub, email: first, emailVerified: true, name: 'Linked User' }));
    const agent = browser(app);
    const s1 = await agent.get('/api/auth/google');
    await agent.get(`/api/auth/callback/google?code=c&state=${encodeURIComponent(new URL(s1.headers.location!).searchParams.get('state')!)}`);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: first } });
    // Their email changes to an address nobody has confirmed (set directly: the account has no password they know).
    const changed = `unconfirmed.${Date.now()}@realmail.example`;
    await prisma.user.update({ where: { id: user.id }, data: { email: changed, emailVerifiedAt: null } });

    const again = browser(app);
    const s2 = await again.get('/api/auth/google');
    await again.get(`/api/auth/callback/google?code=c&state=${encodeURIComponent(new URL(s2.headers.location!).searchParams.get('state')!)}`);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerifiedAt).toBeNull();
  });

  it('reports /api/auth/methods cleanly', async () => {
    const res = await request(app).get('/api/auth/methods');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ emailOtp: true });
    expect(typeof res.body.google).toBe('boolean');
  });
});
