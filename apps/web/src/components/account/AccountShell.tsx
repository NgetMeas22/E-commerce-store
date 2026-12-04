'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { ArrowRight, LogOut, MailWarning, MapPin, Package, ShieldCheck, User as UserIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { api, errorMessage } from '@/lib/api';
import { stripLocale, type TranslationKey } from '@/lib/i18n';
import { can, type User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ButtonLink } from '@/components/ui/Button';
import { SignOutButton } from './SignOutButton';
import { rich } from './rich';
import { TwoFactorRequired } from './TwoFactorSteps';

const LINKS: { href: string; label: TranslationKey; icon: typeof UserIcon }[] = [
  { href: '/account', label: 'account.navProfile', icon: UserIcon },
  { href: '/account/orders', label: 'account.navOrders', icon: Package },
  { href: '/account/addresses', label: 'account.navAddresses', icon: MapPin },
  { href: '/account/security', label: 'account.navSecurity', icon: ShieldCheck },
];

/** Account chrome. The server layout has already confirmed there is a signed-in user. */
export function AccountShell({ initialUser, children }: { initialUser: User; children: React.ReactNode }) {
  // English URLs end in `/en`; compare against the route without it.
  const pathname = stripLocale(usePathname());
  const t = useT();
  const { user: live } = useAuth();
  const user = live ?? initialUser;
  const [resending, setResending] = useState(false);
  const onSecurity = pathname.startsWith('/account/security');

  const resend = async () => {
    setResending(true);
    try {
      await api('/auth/verify-email/resend', { method: 'POST' });
      toast.success(t('account.sentCheck', { email: user.email }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-28 sm:px-8 md:pt-32">
      <p className="eyebrow text-stone">{t('account')}</p>
      <h1 className="mt-2 break-words text-[clamp(32px,5vw,64px)] font-semibold leading-none tracking-[-0.05em]">{t('account.hi', { name: user.name.split(' ')[0] ?? '' })}</h1>

      {/* Super admins can't open the back office until two-step verification is on (the proxy sends them here). */}
      {user.twoFactorSetupRequired && !onSecurity && (
        <TwoFactorRequired className="mt-6">
          <ButtonLink href="/account/security?setup=2fa" variant="light" className="mt-5 w-full sm:w-auto">
            {t('account.tfaSetUpNow')} <ArrowRight className="h-4 w-4" />
          </ButtonLink>
        </TwoFactorRequired>
      )}
      {!user.emailVerified && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-amber-50 px-5 py-4 text-[14px] text-amber-900"
        >
          <MailWarning className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1 basis-56">
            {rich(t('account.confirmEmail'), { email: <strong className="break-all">{user.email}</strong> })}
          </span>
          <button onClick={resend} disabled={resending} className="min-h-9 font-semibold underline underline-offset-2 disabled:opacity-50">
            {resending ? t('account.sending') : t('account.resendLink')}
          </button>
        </motion.div>
      )}

      <div className="mt-8 grid gap-6 md:mt-10 md:grid-cols-[220px_1fr] md:gap-8">
        <nav aria-label={t('account')} className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:flex-col md:px-0">
          {LINKS.map((l) => {
            const active = l.href === '/account' ? pathname === '/account' : pathname.startsWith(l.href);
            const flag = l.href === '/account/security' && user.twoFactorSetupRequired;
            return (
              <Link key={l.href} href={l.href} className={cn('relative flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium transition-colors', active ? 'text-paper' : 'text-ink/70 hover:bg-white/60 hover:text-ink')}>
                {active && <motion.span layoutId="account-nav" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                <l.icon className="relative h-4 w-4" />
                <span className="relative">{t(l.label)}</span>
                {flag && <span className="relative h-2 w-2 rounded-full bg-amber-500" aria-hidden />}
              </Link>
            );
          })}
          {can(user, 'admin:access') && (
            <Link href="/admin" className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-sage-deep hover:bg-white/60">
              {t('backOffice')} →
            </Link>
          )}
          <SignOutButton className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-ink/70 hover:bg-white/60 hover:text-ink md:mt-4">
            <LogOut className="h-4 w-4" /> {t('signOut')}
          </SignOutButton>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
