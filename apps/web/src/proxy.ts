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
type Locale = 'km' | 'en';

const localePath = (pathname: string, locale: Locale) => (locale === 'en' ? (pathname === '/' ? '/en' : `${pathname}/en`) : pathname);
const localeOf = (pathname: string): { locale: Locale; pathname: string } => {
  if (pathname === '/en') return { locale: 'en', pathname: '/' };
  if (pathname.endsWith('/en')) return { locale: 'en', pathname: pathname.slice(0, -3) || '/' };
  return { locale: 'km', pathname };
};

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
  const { pathname: visiblePath, search } = request.nextUrl;
  const parsed = localeOf(visiblePath);
  const pathname = parsed.pathname;
  const requestedLocale = parsed.locale;
  const cookieLocale = request.cookies.get('krama_locale')?.value;
  const preferredLocale: Locale = cookieLocale ? (cookieLocale === 'en' ? 'en' : 'km') : requestedLocale;
  const requestHeaders = new Headers(request.headers);
  let setCookies: string[] = [];

  // Persist the selection and keep all ordinary links in the selected language. English always has
  // `/en` at the very end; Khmer retains the existing URL with no prefix/suffix.
  if (visiblePath !== localePath(pathname, preferredLocale)) {
    const target = new URL(request.url);
    target.pathname = localePath(pathname, preferredLocale);
    return NextResponse.redirect(target);
  }

  // Server-side gate for private areas. Server components check permissions again per page.
  if (pathname.startsWith('/account') || pathname.startsWith('/admin')) {
    const session = await resolveSession(request);
    setCookies = session.setCookies;
    requestHeaders.set('cookie', session.cookieHeader);
    let target: string | null = null;
    if (!session.user) target = `${localePath('/login', requestedLocale)}?next=${encodeURIComponent(localePath(pathname, requestedLocale) + search)}`;
    else if (pathname.startsWith('/admin')) {
      if (!session.user.permissions.includes('admin:access')) target = localePath('/account', requestedLocale);
      else if (session.user.twoFactorSetupRequired) target = `${localePath('/account/security', requestedLocale)}?setup=2fa`;
    }
    if (target) {
      const res = NextResponse.redirect(new URL(target, request.url));
      for (const c of setCookies) res.headers.append('set-cookie', c);
      if (!cookieLocale) res.cookies.set('krama_locale', requestedLocale, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
      return res;
    }
  }

  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-krama-locale', requestedLocale);
  requestHeaders.set('content-security-policy', csp);
  // Render the existing route internally; the browser keeps the public trailing `/en` URL.
  const internal = request.nextUrl.clone();
  internal.pathname = pathname;
  const res = requestedLocale === 'en' ? NextResponse.rewrite(internal, { request: { headers: requestHeaders } }) : NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('content-security-policy', csp);
  if (!cookieLocale) res.cookies.set('krama_locale', requestedLocale, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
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
