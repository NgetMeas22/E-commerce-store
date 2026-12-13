import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EnvConfigError, isLocalHost, isLocalOrigin, resolveJwtSecret, resolveMode, resolveWebOrigin } from '../src/lib/env-guard.js';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(48).toString('base64url');

describe('startup settings', () => {
  it('needs NODE_ENV, spelt exactly', () => {
    expect(resolveMode({ NODE_ENV: 'production' })).toBe('production');
    expect(resolveMode({ NODE_ENV: 'development' })).toBe('development');
    expect(resolveMode({ NODE_ENV: 'test' })).toBe('test');
    expect(() => resolveMode({})).toThrow(/NODE_ENV is not set/);
    expect(() => resolveMode({ NODE_ENV: '' })).toThrow(/NODE_ENV is not set/);
    for (const typo of ['prod', 'Production', 'staging']) expect(() => resolveMode({ NODE_ENV: typo })).toThrow(EnvConfigError);
  });

  it('has no built-in signing key and refuses the example ones', () => {
    for (const mode of ['development', 'production'] as const) {
      expect(() => resolveJwtSecret({}, mode)).toThrow(/JWT_SECRET is not set/);
      expect(() => resolveJwtSecret({ JWT_SECRET: 'replace-with-a-long-random-string' }, mode)).toThrow(/example value/);
      expect(() => resolveJwtSecret({ JWT_SECRET: 'dev-only-secret' }, mode)).toThrow(/example value/);
      expect(resolveJwtSecret({ JWT_SECRET: SECRET }, mode)).toBe(SECRET);
    }
    expect(() => resolveJwtSecret({ JWT_SECRET: 'short-but-unique' }, 'production')).toThrow(/at least 32 characters/);
    expect(resolveJwtSecret({ JWT_SECRET: 'short-but-unique' }, 'development')).toBe('short-but-unique');
  });

  it('needs the https store address in production, and defaults to localhost elsewhere', () => {
    expect(resolveWebOrigin({}, 'development')).toBe('http://localhost:3000');
    expect(resolveWebOrigin({ WEB_ORIGIN: 'http://192.168.1.31:3000' }, 'development')).toBe('http://192.168.1.31:3000');
    expect(() => resolveWebOrigin({}, 'production')).toThrow(/WEB_ORIGIN is not set/);
    expect(() => resolveWebOrigin({ WEB_ORIGIN: 'krama.shop' }, 'production')).toThrow(/not a valid address/);
    expect(() => resolveWebOrigin({ WEB_ORIGIN: 'http://krama.shop' }, 'production')).toThrow(/must use https/);
    expect(resolveWebOrigin({ WEB_ORIGIN: ' https://krama.shop ' }, 'production')).toBe('https://krama.shop');
    // A production build tried out on your own computer.
    expect(resolveWebOrigin({ WEB_ORIGIN: 'http://localhost:3000' }, 'production')).toBe('http://localhost:3000');
  });

  it('tells local addresses from public ones', () => {
    for (const host of ['localhost', 'shop.localhost', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.110.211', '169.254.1.1', '[::1]', 'fd12::1', 'fe80::1', 'krama.local', 'krama.test', 'nas.lan']) {
      expect(isLocalHost(host), host).toBe(true);
    }
    for (const host of ['krama.shop', '8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.0.1', '2001:db8::1', 'localhost.krama.shop', 'abc.trycloudflare.com']) {
      expect(isLocalHost(host), host).toBe(false);
    }
    expect(isLocalOrigin('http://192.168.1.31:3000')).toBe(true);
    expect(isLocalOrigin('https://krama.shop')).toBe(false);
    expect(isLocalOrigin('not a url')).toBe(false);
  });
});

describe('API start-up', () => {
  /** Load src/config.ts the way the API and every script do, with these settings over apps/api/.env. */
  const load = (env: Record<string, string>) =>
    spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', "const { config } = await import('./src/config.ts'); console.log(JSON.stringify({ isProd: config.isProd, provider: config.payments.provider }))"], {
      cwd: apiRoot,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    });
  const live = { NODE_ENV: 'production', JWT_SECRET: SECRET, WEB_ORIGIN: 'https://krama.shop', DATA_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'), PAYMENT_PROVIDER: 'none' };

  it('refuses to start without safe production settings', () => {
    const typo = load({ ...live, NODE_ENV: 'prod' });
    expect(typo.status).not.toBe(0);
    expect(typo.stderr).toMatch(/NODE_ENV="prod" is not recognised/);
    const example = load({ ...live, JWT_SECRET: 'replace-with-a-long-random-string' });
    expect(example.status).not.toBe(0);
    expect(example.stderr).toMatch(/JWT_SECRET is still an example value/);
    const demo = load({ ...live, PAYMENT_PROVIDER: 'demo' });
    expect(demo.status).not.toBe(0);
    expect(demo.stderr).toMatch(/PAYMENT_PROVIDER=demo is for development and tests only/);
  });

  it('starts in production when everything is set', () => {
    const ok = load(live);
    expect(ok.stderr).toBe('');
    expect(JSON.parse(ok.stdout)).toEqual({ isProd: true, provider: null });
  });
});
