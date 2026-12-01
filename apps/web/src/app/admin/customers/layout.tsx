import { requirePagePermission } from '@/lib/session';
import { NoAccess } from '@/components/admin/NoAccess';

/** Server-side permission check for this section. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  return (await requirePagePermission('users:read', '/admin/customers')) ? children : <NoAccess />;
}
