import { createRequire } from 'node:module';
import { promises as dns } from 'node:dns';
import { HttpError } from './http.js';
import { logger } from './logger.js';

/**
 * Is this an email address a real person can receive mail at? Used before sending a sign-in code:
 * 1. not a throwaway inbox (the `disposable-email-domains` list, ~120k domains, plus its wildcard roots), and
 * 2. the domain publishes mail servers (DNS MX records), so the code can actually arrive.
 */

const require = createRequire(import.meta.url);
const DISPOSABLE = new Set<string>((require('disposable-email-domains') as string[]).map((d) => d.toLowerCase()));
/** Roots where every subdomain is disposable too (e.g. anything.33mail.com). */
const DISPOSABLE_ROOTS = new Set<string>((require('disposable-email-domains/wildcard.json') as string[]).map((d) => d.toLowerCase()));

export function isDisposableDomain(domain: string) {
  const parts = domain.toLowerCase().split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join('.');
    if (DISPOSABLE.has(candidate) || DISPOSABLE_ROOTS.has(candidate)) return true;
  }
  return false;
}

export type MxResolver = (domain: string) => Promise<{ exchange: string; priority: number }[]>;
let resolver: MxResolver = (domain) => dns.resolveMx(domain);
/** Tests swap in a fake resolver so they never touch the network. */
export const setMxResolverForTests = (r: MxResolver | null) => {
  resolver = r ?? ((domain) => dns.resolveMx(domain));
  cache.clear();
};

const cache = new Map<string, { ok: boolean; until: number }>();
const TIMEOUT_MS = 5000;

/** True when the domain has at least one usable mail server. Null MX ("." per RFC 7505) means "accepts no mail". */
async function hasMailServers(domain: string): Promise<boolean> {
  const hit = cache.get(domain);
  if (hit && hit.until > Date.now()) return hit.ok;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      resolver(domain),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('MX lookup timed out'), { code: 'ETIMEOUT' })), TIMEOUT_MS);
      }),
    ]);
    const ok = records.some((r) => r.exchange && r.exchange !== '.' && r.exchange.includes('.'));
    cache.set(domain, { ok, until: Date.now() + (ok ? 6 : 1) * 3600_000 });
    return ok;
  } catch (e) {
    const code = (e as { code?: string }).code;
    // The domain or its MX records don't exist: a definite no.
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NXDOMAIN') {
      cache.set(domain, { ok: false, until: Date.now() + 3600_000 });
      return false;
    }
    // DNS itself failed (offline, timeout): we can't vouch for the address, so we don't send.
    logger.warn({ domain, code }, 'MX lookup failed');
    throw new HttpError(503, 'We couldn’t check that email address right now. Please try again in a moment.', 'EMAIL_CHECK_UNAVAILABLE', {
      fields: { email: 'We couldn’t check this address right now. Try again in a moment.' },
    });
  }
}

/** Throws a clear 400 for throwaway or undeliverable addresses; resolves for a real inbox. */
export async function assertDeliverableEmail(email: string) {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (!domain || !domain.includes('.')) {
    throw new HttpError(400, 'Enter a valid email address.', 'EMAIL_INVALID', { fields: { email: 'Enter a valid email address' } });
  }
  if (isDisposableDomain(domain)) {
    throw new HttpError(400, 'Temporary or disposable email addresses can’t be used. Please use your real email.', 'EMAIL_DISPOSABLE', {
      fields: { email: 'Disposable email addresses aren’t allowed. Use your real email.' },
    });
  }
  if (!(await hasMailServers(domain))) {
    throw new HttpError(400, `“${domain}” can’t receive email. Check the address for typos.`, 'EMAIL_DOMAIN_INVALID', {
      fields: { email: `${domain} doesn’t accept email. Check for typos.` },
    });
  }
}
