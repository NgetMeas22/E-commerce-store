import Link from 'next/link';
import { Lock } from 'lucide-react';
import { EmptyState } from '@/components/ui/Misc';
import { getT } from '@/lib/i18n-server';

/** Shown by a section layout (a server component) when the signed-in role lacks that section's permission. */
export async function NoAccess() {
  const { t } = await getT();
  return (
    <EmptyState
      icon={<Lock className="h-7 w-7" />}
      title={t('admin.noAccess.title')}
      body={t('admin.noAccess.body')}
      action={
        <Link href="/admin" className="font-medium underline underline-offset-2">
          {t('admin.noAccess.back')}
        </Link>
      }
    />
  );
}
