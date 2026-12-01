'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/components/providers/AuthProvider';
import { Skeleton } from '@/components/ui/Misc';

/** Client-side guard. The API enforces access; this just routes the user to sign in. */
export function RequireAuth({ children, role }: { children: React.ReactNode; role?: 'ADMIN' }) {
  const { user, ready } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const allowed = !!user && (!role || user.role === role);

  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (role && user.role !== role) router.replace('/account');
  }, [ready, user, role, router, pathname]);

  if (!ready || !allowed) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-4 px-4 pt-32 sm:px-8">
        <Skeleton className="h-12 w-64 rounded-full" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  return <>{children}</>;
}
