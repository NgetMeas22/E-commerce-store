'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { LogOut, MailWarning, MapPin, Package, ShieldAlert, ShieldCheck, User as UserIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import { can, type User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { SignOutButton } from './SignOutButton';

const LINKS = [
  { href: '/account', label: 'Profile', icon: UserIcon },
  { href: '/account/orders', label: 'Orders', icon: Package },
  { href: '/account/addresses', label: 'Addresses', icon: MapPin },
  { href: '/account/security', label: 'Security', icon: ShieldCheck },
];

/** Account chrome. The server layout has already confirmed there is a signed-in user. */
export function AccountShell({ initialUser, children }: { initialUser: User; children: React.ReactNode }) {
  const pathname = usePathname();
  const { user: live } = useAuth();
  const user = live ?? initialUser;
  const [resending, setResending] = useState(false);

  const resend = async () => {
    setResending(true);
    try {
      await api('/auth/verify-email/resend', { method: 'POST' });
      toast.success(`Sent. Check ${user.email}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-28 sm:px-8 md:pt-32">
      <p className="eyebrow text-stone">Account</p>
      <h1 className="mt-2 text-[clamp(36px,5vw,64px)] font-semibold leading-none tracking-[-0.05em]">Hi, {user.name.split(' ')[0]}</h1>

      {user.twoFactorSetupRequired && !pathname.startsWith('/account/security') && (
        <Link href="/account/security?setup=2fa" className="mt-6 flex items-center gap-3 rounded-2xl bg-ink px-5 py-4 text-[14px] text-paper">
          <ShieldAlert className="h-5 w-5 shrink-0 text-tag" />
          <span>
            <strong>Set up two-factor authentication.</strong> It’s required for your role before you can open the back office.
          </span>
        </Link>
      )}
      {!user.emailVerified && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-5 py-4 text-[14px] text-amber-900">
          <MailWarning className="h-5 w-5 shrink-0" />
          <span className="flex-1">
            Confirm your email. We sent a link to <strong>{user.email}</strong>.
          </span>
          <button onClick={resend} disabled={resending} className="font-semibold underline underline-offset-2 disabled:opacity-50">
            {resending ? 'Sending…' : 'Resend link'}
          </button>
        </div>
      )}

      <div className="mt-10 grid gap-8 md:grid-cols-[220px_1fr]">
        <nav aria-label="Account" className="no-scrollbar flex gap-1 overflow-x-auto md:flex-col">
          {LINKS.map((l) => {
            const active = l.href === '/account' ? pathname === '/account' : pathname.startsWith(l.href);
            return (
              <Link key={l.href} href={l.href} className={cn('relative flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium transition-colors', active ? 'text-paper' : 'text-ink/70 hover:bg-white/60 hover:text-ink')}>
                {active && <motion.span layoutId="account-nav" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                <l.icon className="relative h-4 w-4" />
                <span className="relative">{l.label}</span>
              </Link>
            );
          })}
          {can(user, 'admin:access') && (
            <Link href="/admin" className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-sage-deep hover:bg-white/60">
              Back office →
            </Link>
          )}
          <SignOutButton className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-ink/70 hover:bg-white/60 hover:text-ink md:mt-4">
            <LogOut className="h-4 w-4" /> Sign out
          </SignOutButton>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
