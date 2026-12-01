import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_ORIGIN } from './auth-cookies';
import { can, type Permission, type User } from './types';

/**
 * The signed-in user for this request, asked of the API (which checks the session is still live).
 * The proxy has already refreshed an expired access token, so the cookies here are current.
 */
export const getSessionUser = cache(async (): Promise<User | null> => {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  try {
    const res = await fetch(`${API_ORIGIN}/api/auth/me`, { headers: { cookie }, cache: 'no-store' });
    if (!res.ok) return null;
    return ((await res.json()) as { user: User | null }).user;
  } catch {
    return null;
  }
});

/** Server-side gate for a page: sign in first, then the permission. Returns the user or null (no access). */
export async function requirePagePermission(permission: Permission, path: string) {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  return can(user, permission) ? user : null;
}
