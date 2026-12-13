import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { refuseDemoDataInProduction } from '../prisma/demo-guard.js';
import { loginAs, signedIn, STRONG_PASSWORD, uniqueEmail } from './helpers.js';

const app = createApp();
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const owners: string[] = [];

afterAll(async () => {
  // Other suites expect the seeded super admin to be the only one ("the last one can never be demoted").
  await prisma.user.deleteMany({ where: { email: { in: owners } } });
  await prisma.$disconnect();
});

/** Run `npm run admin:create -- …` against the test database. */
function createAdmin(args: string[], adminPassword?: string) {
  const email = args[args.indexOf('--email') + 1];
  if (args.includes('--email') && email) owners.push(email.toLowerCase());
  const env = { ...process.env };
  delete env.ADMIN_PASSWORD;
  if (adminPassword !== undefined) env.ADMIN_PASSWORD = adminPassword;
  return spawnSync(process.execPath, ['--import', 'tsx', 'prisma/create-admin.ts', ...args], { cwd: apiRoot, env, encoding: 'utf8' });
}

describe('admin:create', () => {
  it('creates a verified super admin who must set up two-factor at the first sign-in', async () => {
    const email = uniqueEmail('owner');
    const run = createAdmin(['--email', email.toUpperCase(), '--name', 'Store Owner'], STRONG_PASSWORD);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).not.toContain('Temporary password');

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({ role: 'SUPER_ADMIN', name: 'Store Owner' });
    expect(user.emailVerifiedAt).not.toBeNull();
    const { agent } = await loginAs(app, email, STRONG_PASSWORD);
    expect((await agent.get('/api/auth/me')).body.user).toMatchObject({ role: 'SUPER_ADMIN', twoFactorSetupRequired: true });
    expect(await prisma.auditLog.count({ where: { action: 'auth.register', entityId: user.id } })).toBe(1);
  });

  it('prints a random password once when ADMIN_PASSWORD is not set, and that password works', async () => {
    const email = uniqueEmail('owner');
    const run = createAdmin(['--email', email, '--name', 'Store Owner']);
    expect(run.status, run.stderr).toBe(0);
    const password = /Temporary password \(shown only now\): (\S+)/.exec(run.stdout)?.[1];
    expect(password).toBeTruthy();
    await loginAs(app, email, password!);
  });

  it('promotes an existing account and keeps its password', async () => {
    const email = uniqueEmail('customer');
    await signedIn(app, email);
    const run = createAdmin(['--email', email]);
    expect(run.status, run.stderr).toBe(0);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.role).toBe('SUPER_ADMIN');
    await loginAs(app, email, STRONG_PASSWORD);
    expect(await prisma.auditLog.count({ where: { action: 'user.role_changed', entityId: user.id } })).toBe(1);
  });

  it('refuses a missing email, a missing name and a weak password, creating nothing', async () => {
    expect(createAdmin(['--name', 'Store Owner'], STRONG_PASSWORD).status).toBe(1);

    const email = uniqueEmail('owner');
    const noName = createAdmin(['--email', email], STRONG_PASSWORD);
    expect(noName.status).toBe(1);
    expect(noName.stderr).toContain('--name');

    const weak = createAdmin(['--email', email, '--name', 'Store Owner'], 'password123');
    expect(weak.status).toBe(1);
    expect(weak.stderr).toContain('ADMIN_PASSWORD is not accepted');
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });
});

describe('demo data guard', () => {
  afterEach(() => vi.restoreAllMocks());

  const exits = (env: NodeJS.ProcessEnv) => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      refuseDemoDataInProduction('seed demo data', env);
      return false;
    } catch {
      return exit.mock.calls[0]?.[0] === 1;
    }
  };

  it('stops demo data in production', () => {
    expect(exits({ NODE_ENV: 'production' })).toBe(true);
  });

  it('allows it in development and tests, or on a public demo site that opts in', () => {
    expect(exits({ NODE_ENV: 'development' })).toBe(false);
    expect(exits({ NODE_ENV: 'test' })).toBe(false);
    expect(exits({ NODE_ENV: 'production', ALLOW_DEMO_DATA: 'true' })).toBe(false);
  });
});
