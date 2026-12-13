/**
 * Startup checks for settings that used to fall back to an unsafe default when they were missing.
 * Each problem throws EnvConfigError with the fix in its message, so the API (and every script that loads
 * src/config.ts) refuses to start instead of guessing.
 */
import net from 'node:net';

export class EnvConfigError extends Error {}

type Env = Record<string, string | undefined>;
export type RunMode = 'production' | 'development' | 'test';
const MODES: readonly string[] = ['production', 'development', 'test'];

/**
 * NODE_ENV decides cookie security, HSTS and which keys are required. An unset or misspelt value
 * ("prod", "Production") used to mean development mode, so a live store could run with none of that.
 */
export function resolveMode(env: Env): RunMode {
  const raw = env.NODE_ENV ?? '';
  if (MODES.includes(raw)) return raw as RunMode;
  throw new EnvConfigError(
    raw
      ? `NODE_ENV="${raw}" is not recognised. Use production (a live store), development (your own computer) or test.`
      : 'NODE_ENV is not set. Use NODE_ENV=production for a live store, or NODE_ENV=development on your own computer (apps/api/.env).',
  );
}

/** Example values and old built-in defaults: anyone who has read this code could sign tokens with them. */
const KNOWN_SECRETS = new Set(['replace-with-a-long-random-string', 'dev-only-secret', 'changeme', 'change-me', 'secret']);
export const MIN_PRODUCTION_SECRET_LENGTH = 32;
const MAKE_SECRET = `Make one with: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`;

/** The key that signs access tokens. There is no built-in fallback: a known key lets anyone sign in as anyone. */
export function resolveJwtSecret(env: Env, mode: RunMode): string {
  const secret = env.JWT_SECRET ?? '';
  if (!secret) throw new EnvConfigError(`JWT_SECRET is not set. ${MAKE_SECRET}`);
  if (KNOWN_SECRETS.has(secret.trim().toLowerCase())) {
    throw new EnvConfigError(`JWT_SECRET is still an example value, so anyone could sign in as any user. ${MAKE_SECRET}`);
  }
  if (mode === 'production' && secret.length < MIN_PRODUCTION_SECRET_LENGTH) {
    throw new EnvConfigError(`JWT_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production. ${MAKE_SECRET}`);
  }
  return secret;
}

/**
 * The address customers open. It is the CSRF allowlist, the Google redirect and the base of every emailed link,
 * so production must name it (the localhost default would break all of those) and serve it over https.
 */
export function resolveWebOrigin(env: Env, mode: RunMode): string {
  const raw = (env.WEB_ORIGIN ?? '').trim();
  if (mode !== 'production') return raw || 'http://localhost:3000';
  if (!raw) throw new EnvConfigError('WEB_ORIGIN is not set. In production it must be the address customers open, e.g. https://krama.shop.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EnvConfigError(`WEB_ORIGIN "${raw}" is not a valid address, e.g. https://krama.shop.`);
  }
  if (url.protocol !== 'https:' && !isLocalHost(url.hostname)) {
    throw new EnvConfigError(`WEB_ORIGIN must use https in production (got ${raw}): sign-in cookies are only sent over https.`);
  }
  return raw;
}

/** EXTRA_ALLOWED_ORIGINS, comma-separated. */
export function extraOrigins(env: Env): string[] {
  return (env.EXTRA_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Hosts only reachable from this computer or its own network: loopback, private ranges and reserved local names. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || /\.(localhost|local|test|internal|lan|home\.arpa)$/.test(host)) return true;
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }
  // Loopback, unique local (fc00::/7) and link-local (fe80::/10).
  if (net.isIPv6(host)) return host === '::1' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host);
  return false;
}

/** False for anything that doesn't parse, so a malformed origin is never treated as safe. */
export function isLocalOrigin(origin: string): boolean {
  try {
    return isLocalHost(new URL(origin).hostname);
  } catch {
    return false;
  }
}
