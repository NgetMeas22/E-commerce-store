import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/session';
import { can } from '@/lib/types';
import { AdminShell } from '@/components/admin/AdminShell';

/** Server-side gate for the back office (the proxy checks too; the API checks every request). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login?next=/admin');
  if (!can(user, 'admin:access')) redirect('/account');
  if (user.twoFactorSetupRequired) redirect('/account/security?setup=2fa');
  return <AdminShell user={user}>{children}</AdminShell>;
}
