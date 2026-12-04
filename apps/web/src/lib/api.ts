/** Browser-side API client. Requests go to /api (proxied to Express by Next rewrites). */
import { refreshCatalog } from '@/app/actions/catalog';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
    public fields: Record<string, string> = {},
    /** Extra error details from the API (e.g. a free `suggestion` slug on SLUG_TAKEN). */
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type Options = Omit<RequestInit, 'body'> & { body?: unknown; params?: Record<string, string | number | undefined | null> };

/** Fired when the session can't be refreshed (signed out elsewhere, revoked, expired). AuthProvider listens. */
export const SESSION_ENDED = 'krama:session-ended';

let refreshing: Promise<boolean> | null = null;

/**
 * Trade the refresh cookie for a new access token. Concurrent callers share one request.
 * A 409 means another tab refreshed a moment ago; its new cookies are already in the jar.
 */
export function refreshSession() {
  refreshing ??= (async () => {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
      if (res.ok) return true;
      if (res.status === 409) {
        await new Promise((r) => setTimeout(r, 250));
        return true;
      }
      window.dispatchEvent(new Event(SESSION_ENDED));
      return false;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

/** Send once; if the access token expired, refresh and send again (as a guest if the refresh failed). */
async function withRefresh(send: () => Promise<Response>) {
  const res = await send();
  if (res.status !== 401) return res;
  const data = await res.clone().json().catch(() => ({}));
  if (data?.error?.code !== 'TOKEN_EXPIRED') return res;
  await refreshSession();
  return send();
}

async function parse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.message ?? 'Something went wrong', err.code ?? 'ERROR', err.details?.fields ?? {}, err.details ?? {});
  }
  return data as T;
}

export async function api<T>(path: string, { body, params, headers, ...init }: Options = {}): Promise<T> {
  const qs = params
    ? '?' +
      new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '') as [string, string][],
      ).toString()
    : '';
  let res: Response;
  try {
    res = await withRefresh(() =>
      fetch(`/api${path}${qs}`, {
        ...init,
        credentials: 'include',
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
    );
  } catch {
    throw new ApiError(0, 'Can’t reach the store right now. Check your connection and try again.', 'NETWORK');
  }
  const data = await parse<T>(res);
  // Back-office changes to products or stock: expire the shop's cached catalogue so it shows them at once.
  if ((init.method ?? 'GET') !== 'GET' && CATALOG_WRITE.test(path)) void refreshCatalog().catch(() => undefined);
  return data;
}

const CATALOG_WRITE = /^\/admin\/(products|inventory|categories|looks)(\/|$)/;

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Multipart upload (field "files"). Used for product photos. */
export async function uploadFiles<T>(path: string, files: File[], field = 'files'): Promise<T> {
  const form = new FormData();
  for (const f of files) form.append(field, f);
  let res: Response;
  try {
    res = await withRefresh(() => fetch(`/api${path}`, { method: 'POST', body: form, credentials: 'include' }));
  } catch {
    throw new ApiError(0, 'Upload failed. Check your connection and try again.', 'NETWORK');
  }
  return parse<T>(res);
}
