import crypto from 'node:crypto';
import { config } from '../config.js';
import { logger } from './logger.js';
import { safeEqual } from './crypto.js';

/**
 * Sign in with Google: OpenID Connect authorization-code flow with PKCE. The browser is sent to Google with a
 * random state, nonce and code challenge; Google sends it back with a code, which this server exchanges (with
 * the client secret and the PKCE verifier) for an ID token. The token's signature is checked against Google's
 * published keys, and its issuer, audience, expiry and nonce are checked before it is trusted.
 */

export const googleEnabled = () => Boolean(testExchange) || Boolean(config.google.clientId && config.google.clientSecret);

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string; picture?: string };

const b64url = (buf: Buffer) => buf.toString('base64url');
export const pkceChallenge = (verifier: string) => b64url(crypto.createHash('sha256').update(verifier).digest());

export function googleAuthUrl({ state, nonce, verifier, loginHint }: { state: string; nonce: string; verifier: string; loginHint?: string }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.google.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return url.toString();
}

/* ---------- Google's signing keys ---------- */

let keys: { byKid: Map<string, crypto.KeyObject>; until: number } | null = null;

async function signingKey(kid: string) {
  if (!keys || keys.until < Date.now() || !keys.byKid.has(kid)) {
    const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Google keys: HTTP ${res.status}`);
    const body = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    keys = { byKid: new Map(body.keys.map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })])), until: Date.now() + maxAge * 1000 };
  }
  const key = keys.byKid.get(kid);
  if (!key) throw new Error('Google ID token signed with an unknown key');
  return key;
}

/** Verify an ID token's RS256 signature and claims; returns the person's profile. */
export async function verifyGoogleIdToken(idToken: string, nonce: string): Promise<GoogleProfile> {
  const [h, p, s] = idToken.split('.');
  if (!h || !p || !s) throw new Error('Malformed ID token');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString()) as { alg: string; kid: string };
  if (header.alg !== 'RS256') throw new Error(`Unexpected ID token algorithm ${header.alg}`);
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), await signingKey(header.kid), Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('ID token signature is invalid');
  const c = JSON.parse(Buffer.from(p, 'base64url').toString()) as {
    iss: string; aud: string; exp: number; iat: number; nonce?: string; sub: string; email?: string; email_verified?: boolean | string; name?: string; picture?: string;
  };
  const now = Math.floor(Date.now() / 1000);
  if (!ISSUERS.has(c.iss)) throw new Error('ID token issuer is not Google');
  if (c.aud !== config.google.clientId) throw new Error('ID token was issued to a different app');
  if (c.exp < now - 60) throw new Error('ID token has expired');
  if (!c.nonce || !safeEqual(c.nonce, nonce)) throw new Error('ID token nonce does not match');
  if (!c.sub || !c.email) throw new Error('ID token has no account id or email');
  return {
    sub: c.sub,
    email: c.email.toLowerCase(),
    emailVerified: c.email_verified === true || c.email_verified === 'true',
    name: c.name?.trim() || c.email.split('@')[0]!,
    picture: c.picture,
  };
}

/** Swap the authorization code (plus PKCE verifier) for tokens, then verify the ID token. */
async function exchangeWithGoogle(code: string, verifier: string, nonce: string): Promise<GoogleProfile> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: config.google.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.id_token) {
    // e.g. invalid_client (wrong secret) or redirect_uri_mismatch: worth logging, never shown to the visitor.
    logger.warn({ status: res.status, error: body.error, description: body.error_description }, 'Google token exchange failed');
    throw new Error(`Google token exchange failed: ${body.error ?? res.status}`);
  }
  return verifyGoogleIdToken(body.id_token, nonce);
}

type Exchange = (code: string, verifier: string, nonce: string) => Promise<GoogleProfile>;
let testExchange: Exchange | null = null;
/** Tests replace the call to Google with a fake that returns a profile. */
export const setGoogleExchangeForTests = (fn: Exchange | null) => {
  testExchange = fn;
};
export const exchangeGoogleCode: Exchange = (code, verifier, nonce) => (testExchange ?? exchangeWithGoogle)(code, verifier, nonce);
