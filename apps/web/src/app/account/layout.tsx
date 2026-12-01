import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/session';
import { AccountShell } from '@/components/account/AccountShell';

/** Checked on the server (after the proxy). Nothing in /account renders for a signed-out visitor. */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login?next=/account');
  return <AccountShell initialUser={user}>{children}</AccountShell>;
}
