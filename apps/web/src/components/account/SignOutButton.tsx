'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

/** Sign-out with a confirmation first and a goodbye notice after. */
export function SignOutButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    await logout();
    setBusy(false);
    setOpen(false);
    toast.success(t('account.signedOut'), { description: t('account.signedOutBody') });
    router.push('/');
    router.refresh();
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      <ConfirmDialog
        open={open}
        icon={<LogOut className="h-5 w-5" />}
        title={t('account.signOutTitle')}
        body={user ? t('account.signOutBody', { email: user.email }) : undefined}
        confirmLabel={t('signOut')}
        loading={busy}
        onConfirm={confirm}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
