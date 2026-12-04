import { requirePagePermission } from '@/lib/session';
import { NoAccess } from '@/components/admin/NoAccess';

/** Server-side permission check for this section (staff can look; changing outfits needs products:write). */
export default async function Layout({ children }: { children: React.ReactNode }) {
  return (await requirePagePermission('products:read', '/admin/looks')) ? children : <NoAccess />;
}
