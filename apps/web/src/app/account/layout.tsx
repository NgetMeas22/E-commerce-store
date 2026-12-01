'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { LogOut, MapPin, Package, User } from 'lucide-react';
import { toast } from 'sonner';
import { RequireAuth } from '@/components/account/RequireAuth';
import { useAuth } from '@/components/providers/AuthProvider';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/account', label: 'Profile', icon: User },
  { href: '/account/orders', label: 'Orders', icon: Package },
  { href: '/account/addresses', label: 'Addresses', icon: MapPin },
];

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const router = useRouter();
  return (
    <RequireAuth>
      <div className="mx-auto max-w-[1200px] px-4 pt-28 sm:px-8 md:pt-32">
        <p className="eyebrow text-stone">Account</p>
        <h1 className="mt-2 text-[clamp(36px,5vw,64px)] font-semibold leading-none tracking-[-0.05em]">Hi, {user?.name.split(' ')[0]}</h1>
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
            {user?.role === 'ADMIN' && (
              <Link href="/admin" className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-sage-deep hover:bg-white/60">
                Admin dashboard →
              </Link>
            )}
            <button
              onClick={async () => {
                await logout();
                toast('Signed out');
                router.push('/');
              }}
              className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-ink/70 hover:bg-white/60 hover:text-ink md:mt-4"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </nav>
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </RequireAuth>
  );
}
