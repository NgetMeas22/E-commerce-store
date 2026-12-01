import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { config } from '../src/config.js';
import { browser, cookieFrom, loginAs, mailTo, ORIGIN, signedIn, STRONG_PASSWORD, tokenFrom, totp, uniqueEmail, type Agent } from './helpers.js';

const app = createApp();
const { access: AT, refresh: RT } = config.auth.cookies;
const NEW_PASSWORD = 'Saffron-Scarf-Window-7';

afterAll(async () => {
  await prisma.$disconnect();
});

/** Super admin session with two-factor on, shared by the tests below. */
type SuperAdmin = { agent: Agent; secret: string; backupCodes: string[]; enableCode: string };

describe('roles and permissions', () => {
  let staff: Agent;
  let admin: Agent;
  let customer: Agent;
  beforeAll(async () => {
    staff = (await loginAs(app, 'staff@krama.shop', 'Staff1234!')).agent;
    admin = (await loginAs(app, 'admin@krama.shop', 'Admin123!')).agent;
    customer = await signedIn(app);
  });

  it('exposes each role’s permissions on /me', async () => {
    const me = (await staff.get('/api/auth/me')).body.user;
    expect(me.role).toBe('STAFF');
    expect(me.permissions).toEqual(expect.arrayContaining(['orders:manage', 'inventory:write']));
    expect(me.permissions).not.toContain('products:write');
  });

  it('CUSTOMER gets 403 on every /admin route', async () => {
    for (const url of ['/api/admin/stats', '/api/admin/orders', '/api/admin/products', '/api/admin/inventory', '/api/admin/audit']) {
      expect((await customer.get(url)).status).toBe(403);
    }
    expect((await customer.patch('/api/admin/orders/x').send({ status: 'SHIPPED' })).status).toBe(403);
  });

  it('STAFF manages orders and stock but not prices, products, users or roles', async () => {
    const order = await prisma.order.findFirstOrThrow({ where: { status: 'PAID' } });
    expect((await staff.patch(`/api/admin/orders/${order.id}`).send({ status: 'SHIPPED' })).status).toBe(200);
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { stock: { gte: 5 } } });
    expect((await staff.patch(`/api/admin/inventory/${variant.id}`).send({ stock: variant.stock + 1 })).status).toBe(200);
    expect((await staff.get('/api/admin/orders')).status).toBe(200);
    expect((await staff.get('/api/admin/products')).status).toBe(200);

    const product = await prisma.product.findFirstOrThrow();
    expect((await staff.patch(`/api/admin/products/${product.id}`).send({ priceCents: 1 })).status).toBe(403);
    expect((await staff.post('/api/admin/products/bulk').send({ ids: [product.id], action: 'archive' })).status).toBe(403);
    expect((await staff.get('/api/admin/customers')).status).toBe(403);
    expect((await staff.get('/api/admin/audit')).status).toBe(403);
    const target = await prisma.user.findUniqueOrThrow({ where: { email: 'demo@krama.shop' } });
    expect((await staff.patch(`/api/admin/users/${target.id}/role`).send({ role: 'ADMIN' })).status).toBe(403);
    expect(await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).toMatchObject({ priceCents: product.priceCents });
  });

  it('STAFF sees the dashboard without revenue', async () => {
    const stats = await staff.get('/api/admin/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.revenue30dCents).toBeNull();
    expect((await admin.get('/api/admin/stats')).body.revenue30dCents).toEqual(expect.any(Number));
  });

  it('ADMIN cannot change roles', async () => {
    const target = await prisma.user.findUniqueOrThrow({ where: { email: 'demo@krama.shop' } });
    const res = await admin.patch(`/api/admin/users/${target.id}/role`).send({ role: 'STAFF' });
    expect(res.status).toBe(403);
  });
});

describe('super admin and two-factor', () => {
  let sa: SuperAdmin;

  it('holds a super admin without 2FA at the door, then lets them in once it is on', async () => {
    const { agent } = await loginAs(app, 'superadmin@krama.shop', 'Owner1234!');
    const me = (await agent.get('/api/auth/me')).body.user;
    expect(me).toMatchObject({ role: 'SUPER_ADMIN', twoFactorRequired: true, twoFactorSetupRequired: true });
    const blocked = await agent.get('/api/admin/stats');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('TWO_FACTOR_SETUP_REQUIRED');

    // Wrong code during setup is rejected.
    const setup = await agent.post('/api/auth/2fa/setup');
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\/KRAMA:/);
    expect((await agent.post('/api/auth/2fa/enable').send({ code: '000000' })).status).toBe(400);

    const enableCode = totp(setup.body.secret);
    const enable = await agent.post('/api/auth/2fa/enable').send({ code: enableCode });
    expect(enable.status).toBe(200);
    expect(enable.body.backupCodes).toHaveLength(10);
    expect((await agent.get('/api/admin/stats')).status).toBe(200);
    sa = { agent, secret: setup.body.secret, backupCodes: enable.body.backupCodes, enableCode };

    const stored = await prisma.user.findUniqueOrThrow({ where: { email: 'superadmin@krama.shop' } });
    expect(stored.twoFactorSecret).not.toContain(setup.body.secret); // encrypted at rest
  });

  it('requires the code at sign-in, rejects replays, and accepts each backup code once', async () => {
    const step1 = await browser(app).post('/api/auth/login').send({ email: 'superadmin@krama.shop', password: 'Owner1234!' });
    expect(step1.body).toMatchObject({ twoFactorRequired: true });
    expect(cookieFrom(step1, AT)).toBeUndefined(); // no session before the second factor

    const agent = browser(app);
    expect((await agent.post('/api/auth/login/2fa').send({ challenge: step1.body.challenge, code: '123456' })).status).toBe(400);
    // The code used to turn 2FA on was already accepted: it can't be replayed.
    expect((await agent.post('/api/auth/login/2fa').send({ challenge: step1.body.challenge, code: sa.enableCode })).status).toBe(400);
    const ok = await agent.post('/api/auth/login/2fa').send({ challenge: step1.body.challenge, code: totp(sa.secret, 1) });
    expect(ok.status).toBe(200);
    expect((await agent.get('/api/admin/audit')).status).toBe(200);

    const step2 = await browser(app).post('/api/auth/login').send({ email: 'superadmin@krama.shop', password: 'Owner1234!' });
    const backup = sa.backupCodes[0]!;
    expect((await browser(app).post('/api/auth/login/2fa').send({ challenge: step2.body.challenge, backupCode: backup.toUpperCase() })).status).toBe(200);
    expect((await browser(app).post('/api/auth/login/2fa').send({ challenge: step2.body.challenge, backupCode: backup })).status).toBe(400);
    expect((await browser(app).post('/api/auth/login/2fa').send({ challenge: 'not-a-real-challenge-token', code: '123456' })).status).toBe(401);
  });

  it('does not let a super admin turn 2FA off', async () => {
    const res = await sa.agent.post('/api/auth/2fa/disable').send({ password: 'Owner1234!', backupCode: sa.backupCodes[1] });
    expect(res.status).toBe(403);
  });

  it('only SUPER_ADMIN changes roles, and the last one can never be demoted', async () => {
    const user = await signedIn(app);
    const { id } = (await user.get('/api/auth/me')).body.user;
    const promoted = await sa.agent.patch(`/api/admin/users/${id}/role`).send({ role: 'STAFF' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.user.role).toBe('STAFF');
    // The new role applies immediately, on the user's existing session.
    expect((await user.get('/api/admin/orders')).status).toBe(200);

    const self = await prisma.user.findUniqueOrThrow({ where: { email: 'superadmin@krama.shop' } });
    const demote = await sa.agent.patch(`/api/admin/users/${self.id}/role`).send({ role: 'ADMIN' });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('LAST_SUPER_ADMIN');
    expect((await sa.agent.patch('/api/admin/users/nope/role').send({ role: 'ADMIN' })).status).toBe(404);
    expect((await sa.agent.patch(`/api/admin/users/${id}/role`).send({ role: 'OWNER' })).status).toBe(400);

    const log = await sa.agent.get(`/api/admin/audit?action=user.role_changed&entityId=${id}`);
    expect(log.body.entries[0]).toMatchObject({ actorEmail: 'superadmin@krama.shop', metadata: { from: 'CUSTOMER', to: 'STAFF' } });
  });

  it('lets an admin turn optional 2FA on and off', async () => {
    const email = uniqueEmail('a');
    const user = await signedIn(app, email);
    const me = (await user.get('/api/auth/me')).body.user;
    await prisma.user.update({ where: { id: me.id }, data: { role: 'ADMIN' } });
    const setup = await user.post('/api/auth/2fa/setup');
    const enable = await user.post('/api/auth/2fa/enable').send({ code: totp(setup.body.secret) });
    expect(enable.body.user.twoFactorEnabled).toBe(true);
    const regen = await user.post('/api/auth/2fa/backup-codes').send({ code: totp(setup.body.secret, 1) });
    expect(regen.body.backupCodes).toHaveLength(10);
    expect((await user.post('/api/auth/2fa/disable').send({ password: 'wrong-password', backupCode: regen.body.backupCodes[0] })).status).toBe(400);
    const off = await user.post('/api/auth/2fa/disable').send({ password: STRONG_PASSWORD, backupCode: regen.body.backupCodes[0] });
    expect(off.body.user.twoFactorEnabled).toBe(false);
  });
});

describe('sign-in hardening', () => {
  it('gives the same answer for an unknown email and a wrong password', async () => {
    const unknown = await browser(app).post('/api/auth/login').send({ email: uniqueEmail('ghost'), password: 'whatever-123' });
    const wrong = await browser(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'whatever-123' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('locked account cannot log in, even with the right password, until the lock expires', async () => {
    const email = uniqueEmail('lock');
    await signedIn(app, email);
    for (let i = 0; i < 5; i++) {
      expect((await browser(app).post('/api/auth/login').send({ email, password: 'Wrong-password-1' })).status).toBe(401);
    }
    const locked = await browser(app).post('/api/auth/login').send({ email, password: STRONG_PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    const actions = (await prisma.auditLog.findMany({ where: { actorId: null, metadata: { path: ['email'], equals: email } } })).map((a) => a.action);
    expect(actions).toContain('auth.locked');

    await prisma.user.update({ where: { email }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await browser(app).post('/api/auth/login').send({ email, password: STRONG_PASSWORD })).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).failedLoginCount).toBe(0);
  });

  it('enforces the password policy on new passwords', async () => {
    const tryRegister = (password: string, email = uniqueEmail()) => browser(app).post('/api/auth/register').send({ name: 'Policy Test', email, password });
    expect((await tryRegister('Short1!')).body.error.details.fields.password).toMatch(/10 characters/);
    expect((await tryRegister('password123')).body.error.details.fields.password).toMatch(/common/);
    expect((await tryRegister('1234567890')).status).toBe(400);
    expect((await tryRegister('aaaaaaaaaaaa')).status).toBe(400);
    expect((await tryRegister('policytester-2026!', 'policytester@test.dev')).body.error.details.fields.password).toMatch(/name or email/);
    expect((await tryRegister(STRONG_PASSWORD)).status).toBe(201);
  });

});

describe('sessions and tokens', () => {
  it('uses a short-lived access cookie and an httpOnly refresh cookie', async () => {
    const res = await browser(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'Demo1234!' });
    const cookies = res.headers['set-cookie'] as unknown as string[];
    const line = (name: string) => cookies.find((c) => c.startsWith(`${name}=`)) ?? '';
    expect(line(AT)).toMatch(/Max-Age=900;/);
    for (const name of [AT, RT]) {
      expect(line(name)).toMatch(/HttpOnly/);
      expect(line(name)).toMatch(/SameSite=Lax/);
    }
  });

  it('asks the client to refresh when the access token has expired, then works again', async () => {
    const login = await browser(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'Demo1234!' });
    const rt = cookieFrom(login, RT)!;
    const expired = await request(app).get('/api/auth/me').set('Cookie', `${RT}=${rt}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    // Signed-in users are never silently treated as guests (e.g. checkout).
    expect((await request(app).get('/api/products?limit=1').set('Cookie', `${RT}=${rt}`)).status).toBe(401);

    const refreshed = await request(app).post('/api/auth/refresh').set('Origin', ORIGIN).set('Cookie', `${RT}=${rt}`);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.user.email).toBe('demo@krama.shop');
    const me = await request(app).get('/api/auth/me').set('Cookie', `${AT}=${cookieFrom(refreshed, AT)}`);
    expect(me.body.user.email).toBe('demo@krama.shop');
  });

  it('refresh token rotation detects reuse and revokes the session', async () => {
    const login = await browser(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'Demo1234!' });
    const rt1 = cookieFrom(login, RT)!;
    const refresh = (rt: string) => request(app).post('/api/auth/refresh').set('Origin', ORIGIN).set('Cookie', `${RT}=${rt}`);

    const first = await refresh(rt1);
    const rt2 = cookieFrom(first, RT)!;
    expect(rt2).not.toBe(rt1);

    // Two tabs refreshing at once: the old token right after rotation is a race, not theft.
    const race = await refresh(rt1);
    expect(race.status).toBe(409);
    expect(race.body.error.code).toBe('REFRESH_RACE');

    // Later, the same old token means it was copied: the whole session is revoked.
    const sessionId = rt1.split('.')[0]!;
    await prisma.session.update({ where: { id: sessionId }, data: { rotatedAt: new Date(Date.now() - 60_000) } });
    const reused = await refresh(rt1);
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('REFRESH_REUSED');
    expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionId } })).revokedReason).toBe('refresh-token-reuse');
    expect((await refresh(rt2)).status).toBe(401); // the legitimate holder must sign in again too
    expect(await prisma.auditLog.count({ where: { action: 'auth.refresh_reuse' } })).toBeGreaterThan(0);
  });

  it('log out revokes the current session; the old access token stops working at once', async () => {
    const login = await browser(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'Demo1234!' });
    const at = cookieFrom(login, AT)!;
    const asStolen = () => request(app).get('/api/cart').set('Cookie', `${AT}=${at}`);
    expect((await asStolen()).status).toBe(200);
    await request(app).post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', `${AT}=${at}`);
    expect((await asStolen()).status).toBe(401);
  });

  it('lists sessions, revokes one, and logs out of all devices', async () => {
    const email = uniqueEmail('multi');
    const laptop = await signedIn(app, email);
    const phone = (await loginAs(app, email, STRONG_PASSWORD)).agent;
    const tablet = (await loginAs(app, email, STRONG_PASSWORD)).agent;

    const list = (await laptop.get('/api/auth/sessions')).body.sessions;
    expect(list).toHaveLength(3);
    expect(list.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const phoneId = (await phone.get('/api/auth/sessions')).body.sessions.find((s: { current: boolean }) => s.current).id;
    expect((await laptop.delete(`/api/auth/sessions/${phoneId}`)).status).toBe(200);
    expect((await phone.get('/api/auth/me')).body.user).toBeNull();

    const other = await signedIn(app);
    const otherSession = (await other.get('/api/auth/sessions')).body.sessions[0].id;
    expect((await laptop.delete(`/api/auth/sessions/${otherSession}`)).status).toBe(404); // not yours

    expect((await laptop.post('/api/auth/logout-all')).body.revoked).toBe(2);
    expect((await tablet.get('/api/auth/me')).body.user).toBeNull();
    expect((await laptop.get('/api/auth/me')).body.user).toBeNull();
  });

  it('changing the password signs out other devices but keeps this one', async () => {
    const email = uniqueEmail('pw');
    const here = await signedIn(app, email);
    const elsewhere = (await loginAs(app, email, STRONG_PASSWORD)).agent;
    expect((await here.patch('/api/auth/me').send({ currentPassword: 'nope-nope-nope', newPassword: NEW_PASSWORD })).status).toBe(400);
    expect((await here.patch('/api/auth/me').send({ currentPassword: STRONG_PASSWORD, newPassword: 'password123' })).status).toBe(400);
    const ok = await here.patch('/api/auth/me').send({ currentPassword: STRONG_PASSWORD, newPassword: NEW_PASSWORD });
    expect(ok.status).toBe(200);
    expect((await here.get('/api/auth/me')).body.user.email).toBe(email);
    expect((await elsewhere.get('/api/auth/me')).body.user).toBeNull();
    await mailTo(email, /password was changed/);
  });

  it('needs the current password to change the email, and asks to verify the new one', async () => {
    const user = await signedIn(app);
    const next = uniqueEmail('moved');
    expect((await user.patch('/api/auth/me').send({ email: next })).status).toBe(400);
    const ok = await user.patch('/api/auth/me').send({ email: next, currentPassword: STRONG_PASSWORD });
    expect(ok.body.user).toMatchObject({ email: next, emailVerified: false });
    await mailTo(next, /Confirm your email/);
  });
});

describe('password reset and email verification', () => {
  it('sends a single-use, expiring reset link without revealing whether the account exists', async () => {
    const email = uniqueEmail('reset');
    const device = await signedIn(app, email);
    const unknown = await browser(app).post('/api/auth/forgot').send({ email: uniqueEmail('nobody') });
    const known = await browser(app).post('/api/auth/forgot').send({ email });
    expect(unknown.status).toBe(200);
    expect(known.body).toEqual(unknown.body);

    const token = tokenFrom((await mailTo(email, /Reset your password/)).text);
    const stored = await prisma.authToken.findFirstOrThrow({ where: { user: { email }, type: 'PASSWORD_RESET' }, orderBy: { createdAt: 'desc' } });
    expect(stored.tokenHash).not.toBe(token); // stored hashed
    expect(Math.abs(stored.expiresAt.getTime() - stored.createdAt.getTime() - 30 * 60_000)).toBeLessThan(2000);

    expect((await browser(app).post('/api/auth/reset').send({ token, password: 'password123' })).status).toBe(400); // policy; token stays usable
    expect((await browser(app).post('/api/auth/reset').send({ token, password: NEW_PASSWORD })).status).toBe(200);
    expect((await browser(app).post('/api/auth/reset').send({ token, password: NEW_PASSWORD })).body.error.code).toBe('TOKEN_INVALID');
    expect((await device.get('/api/auth/me')).body.user).toBeNull(); // every session signed out
    expect((await browser(app).post('/api/auth/login').send({ email, password: NEW_PASSWORD })).status).toBe(200);
  });

  it('rejects expired reset links', async () => {
    const email = uniqueEmail('late');
    await signedIn(app, email);
    await browser(app).post('/api/auth/forgot').send({ email });
    const token = tokenFrom((await mailTo(email, /Reset your password/)).text);
    await prisma.authToken.updateMany({ where: { user: { email }, type: 'PASSWORD_RESET' }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await browser(app).post('/api/auth/reset').send({ token, password: NEW_PASSWORD })).status).toBe(400);
  });

  it('verifies the email from the link sent at sign-up', async () => {
    const email = uniqueEmail('verify');
    const user = await signedIn(app, email);
    expect((await user.get('/api/auth/me')).body.user.emailVerified).toBe(false);
    const token = tokenFrom((await mailTo(email, /Confirm your email/)).text);
    expect((await browser(app).post('/api/auth/verify-email').send({ token: 'x'.repeat(40) })).status).toBe(400);
    expect((await browser(app).post('/api/auth/verify-email').send({ token })).status).toBe(200);
    expect((await user.get('/api/auth/me')).body.user.emailVerified).toBe(true);
    expect((await user.post('/api/auth/verify-email/resend')).body.alreadyVerified).toBe(true);
  });
});

describe('request protection', () => {
  it('blocks cross-site state changes on cookie sessions (CSRF)', async () => {
    const login = await browser(app).post('/api/auth/login').send({ email: 'demo@krama.shop', password: 'Demo1234!' });
    const cookie = `${AT}=${cookieFrom(login, AT)}`;
    const v = await prisma.productVariant.findFirstOrThrow({ where: { stock: { gte: 3 } } });
    const add = () => request(app).post('/api/cart/items').set('Cookie', cookie).send({ variantId: v.id, quantity: 1 });

    expect((await add().set('Origin', 'https://evil.example')).body.error.code).toBe('CSRF');
    expect((await add()).status).toBe(403); // no Origin/Referer with a session cookie
    expect((await add().set('Referer', `${ORIGIN}/product/x`)).status).toBe(201);
    expect((await add().set('Origin', ORIGIN)).status).toBe(201);
    // Cookieless calls (scripts, server-to-server, guest checkout) aren't cookie-authenticated, so they pass.
    expect((await request(app).post('/api/cart/resolve').send({ items: [] })).status).toBe(200);
  });

  it('sends security headers and a request id', async () => {
    const res = await request(app).get('/api/health').set('X-Request-Id', 'trace-abc-12345');
    expect(res.headers['x-request-id']).toBe('trace-abc-12345');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['permissions-policy']).toContain('camera=()');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect((await request(app).get('/api/health')).headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects oversized bodies and validates params', async () => {
    const big = await request(app).post('/api/cart/resolve').set('Content-Type', 'application/json').send(JSON.stringify({ items: [], pad: 'x'.repeat(300_000) }));
    expect(big.status).toBe(413);
    const { agent } = await loginAs(app, 'admin@krama.shop', 'Admin123!');
    expect((await agent.get(`/api/admin/products/${'x'.repeat(80)}`)).status).toBe(400);
  });
});

describe('audit log', () => {
  it('records price, stock and order-status changes with actor and IP', async () => {
    const { agent } = await loginAs(app, 'admin@krama.shop', 'Admin123!');
    const product = await prisma.product.findFirstOrThrow({ include: { variants: true } });
    await agent.patch(`/api/admin/products/${product.id}`).send({ priceCents: product.priceCents + 500 });
    const v = product.variants[0]!;
    await agent.patch(`/api/admin/inventory/${v.id}`).send({ stock: v.stock + 3 });
    const order = await prisma.order.findFirstOrThrow({ where: { status: { in: ['PAID', 'SHIPPED'] } } });
    await agent.patch(`/api/admin/orders/${order.id}`).send({ status: 'DELIVERED' });

    const price = (await agent.get(`/api/admin/audit?action=product.price_changed&entityId=${product.id}`)).body.entries[0];
    expect(price).toMatchObject({ actorEmail: 'admin@krama.shop', actorRole: 'ADMIN', entityType: 'Product', metadata: { from: { priceCents: product.priceCents }, to: { priceCents: product.priceCents + 500 } } });
    expect(price.ip).toBeTruthy();
    expect(price.requestId).toBeTruthy();
    const stock = (await agent.get(`/api/admin/audit?action=inventory.stock_changed&entityId=${v.id}`)).body.entries[0];
    expect(stock.metadata).toMatchObject({ from: v.stock, to: v.stock + 3 });
    const status = (await agent.get(`/api/admin/audit?action=order&entityId=${order.id}`)).body;
    expect(status.entries[0].metadata).toMatchObject({ to: 'DELIVERED' });
    expect(status.actions).toContain('user.role_changed');

    const logins = await agent.get('/api/admin/audit?action=auth&actor=admin%40krama.shop&limit=5');
    expect(logins.body.entries.every((e: { action: string }) => e.action.startsWith('auth.'))).toBe(true);
    await agent.patch(`/api/admin/products/${product.id}`).send({ priceCents: product.priceCents });
  });
});
