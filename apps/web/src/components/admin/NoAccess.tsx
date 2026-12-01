import Link from 'next/link';
import { Lock } from 'lucide-react';
import { EmptyState } from '@/components/ui/Misc';

/** Shown by a section layout when the signed-in role lacks that section's permission. */
export function NoAccess() {
  return (
    <EmptyState
      icon={<Lock className="h-7 w-7" />}
      title="You don’t have access to this section"
      body="Your role can’t open this part of the back office. Ask a super admin if you need it."
      action={
        <Link href="/admin" className="font-medium underline underline-offset-2">
          Back to the dashboard
        </Link>
      }
    />
  );
}
