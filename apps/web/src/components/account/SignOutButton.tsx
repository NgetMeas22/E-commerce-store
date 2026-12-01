'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

/** Sign-out with a confirmation first and a goodbye notice after. */
export function SignOutButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    await logout();
    setBusy(false);
    setOpen(false);
    toast.success('You’re signed out', { description: 'Your bag and wishlist are saved to your account. See you soon.' });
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
        title="Sign out of KRAMA?"
        body={user ? `You’re signed in as ${user.email}. Your bag and wishlist stay saved to your account.` : undefined}
        confirmLabel="Sign out"
        loading={busy}
        onConfirm={confirm}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
