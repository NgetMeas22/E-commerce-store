import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, API_ORIGIN, REFRESH_COOKIE } from './lib/auth-cookies';

const isDev = process.env.NODE_ENV === 'development';

/**
 * Strict CSP: scripts only with this request's nonce ('strict-dynamic' lets them load their own chunks).
 * Styles allow inline because server-rendered style attributes (swatch colours, motion's first frame)
 * would otherwise be dropped. No framing, no plugins, no foreign form targets.
 */
function contentSecurityPolicy(nonce: string) {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data: https:`,
    `font-src 'self' data:`,
    `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
    `media-src 'self'`,
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

type SessionUser = { permissions: string[]; twoFactorSetupRequired: boolean };

/** Apply Set-Cookie headers to a Cookie header string, so this same request sees the refreshed session. */
function mergeCookies(cookieHeader: string, setCookies: string[]) {
  const jar = new Map(
    cookieHeader
      .split(';')
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)] as const),
  );
  for (const sc of setCookies) {
    const [pair = '', ...attrs] = sc.split(';');
    const name = pair.slice(0, pair.indexOf('='));
    const cleared = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a) || /^\s*expires=thu, 01 jan 1970/i.test(a));
    if (cleared) jar.delete(name);
    else jar.set(name, pair.slice(pair.indexOf('=') + 1));
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

/** Who is signed in? Asks the API, refreshing an expired access token on the way. */
async function resolveSession(request: NextRequest) {
  let cookieHeader = request.headers.get('cookie') ?? '';
  const setCookies: string[] = [];
  if (!request.cookies.has(ACCESS_COOKIE) && !request.cookies.has(REFRESH_COOKIE)) return { user: null, cookieHeader, setCookies };

  const forward = {
    'user-agent': request.headers.get('user-agent') ?? '',
    'x-forwarded-for': request.headers.get('x-forwarded-for') ?? '127.0.0.1',
  };
  try {
    if (request.cookies.has(ACCESS_COOKIE)) {
      const me = await fetch(`${API_ORIGIN}/api/auth/me`, { headers: { ...forward, cookie: cookieHeader }, cache: 'no-store' });
      setCookies.push(...me.headers.getSetCookie());
      if (me.ok) {
        const { user } = (await me.json()) as { user: SessionUser | null };
        if (user) return { user, cookieHeader: mergeCookies(cookieHeader, setCookies), setCookies };
      }
    }
    if (request.cookies.has(REFRESH_COOKIE)) {
      const refreshed = await fetch(`${API_ORIGIN}/api/auth/refresh`, {
        method: 'POST',
        headers: { ...forward, cookie: cookieHeader, origin: request.nextUrl.origin },
        cache: 'no-store',
      });
      setCookies.push(...refreshed.headers.getSetCookie());
      cookieHeader = mergeCookies(cookieHeader, setCookies);
      if (refreshed.ok) return { user: ((await refreshed.json()) as { user: SessionUser }).user, cookieHeader, setCookies };
    }
  } catch {
    // API unreachable: treat as signed out; the page shows the sign-in screen.
  }
  return { user: null, cookieHeader: mergeCookies(cookieHeader, setCookies), setCookies };
}

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = contentSecurityPolicy(nonce);
  const { pathname, search } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  let setCookies: string[] = [];

  // Server-side gate for private areas. Server components check permissions again per page.
  if (pathname.startsWith('/account') || pathname.startsWith('/admin')) {
    const session = await resolveSession(request);
    setCookies = session.setCookies;
    requestHeaders.set('cookie', session.cookieHeader);
    let target: string | null = null;
    if (!session.user) target = `/login?next=${encodeURIComponent(pathname + search)}`;
    else if (pathname.startsWith('/admin')) {
      if (!session.user.permissions.includes('admin:access')) target = '/account';
      else if (session.user.twoFactorSetupRequired) target = '/account/security?setup=2fa';
    }
    if (target) {
      const res = NextResponse.redirect(new URL(target, request.url));
      for (const c of setCookies) res.headers.append('set-cookie', c);
      return res;
    }
  }

  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('content-security-policy', csp);
  for (const c of setCookies) res.headers.append('set-cookie', c);
  return res;
}

export const config = {
  matcher: [
    {
      // Pages only: not the API proxy, build assets, images or the favicon. Prefetches skip it too.
      source: '/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
