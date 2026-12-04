'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { Boxes, LayoutDashboard, LogOut, Package, ScrollText, Shirt, Store, Users } from 'lucide-react';
import { SignOutButton } from '@/components/account/SignOutButton';
import { useAuth } from '@/components/providers/AuthProvider';
import { can, ROLE_LABEL, type Permission, type User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/account/Avatar';

const LINKS: { href: string; label: string; icon: typeof Store; permission: Permission }[] = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, permission: 'admin:access' },
  { href: '/admin/products', label: 'Products', icon: Shirt, permission: 'products:read' },
  { href: '/admin/orders', label: 'Orders', icon: Package, permission: 'orders:read' },
  { href: '/admin/customers', label: 'Customers', icon: Users, permission: 'users:read' },
  { href: '/admin/inventory', label: 'Inventory', icon: Boxes, permission: 'products:read' },
  { href: '/admin/audit', label: 'Audit log', icon: ScrollText, permission: 'audit:view' },
];

/** Back-office chrome. The server layout already checked access; the nav only shows sections this role can open. */
export function AdminShell({ user: initialUser, children }: { user: User; children: React.ReactNode }) {
  const pathname = usePathname();
  const user = useAuth().user ?? initialUser;
  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-24 sm:px-8 md:pt-28">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav aria-label="Admin" className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto lg:sticky lg:top-28 lg:max-h-[calc(100dvh-8rem)] lg:w-56 lg:flex-col lg:overflow-y-auto">
          <p className="eyebrow hidden px-4 pb-3 text-stone lg:block">Back office</p>
          {LINKS.filter((l) => can(user, l.permission)).map((l) => {
            const active = l.href === '/admin' ? pathname === '/admin' : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  'group relative flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium transition-colors duration-200',
                  active ? 'text-paper' : 'text-ink/70 hover:bg-white/70 hover:text-ink',
                )}
              >
                {active && <motion.span layoutId="admin-nav" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                <l.icon className="relative h-4 w-4 transition-transform duration-300 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-110" />
                <span className="relative transition-transform duration-300 ease-[var(--ease-out-expo)] motion-safe:group-hover:translate-x-0.5">{l.label}</span>
              </Link>
            );
          })}
          <Link href="/" className="group flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-ink/70 transition-colors duration-200 hover:bg-white/70 hover:text-ink lg:mt-4">
            <Store className="h-4 w-4 transition-transform duration-300 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-110" /> View store
          </Link>
          <SignOutButton className="group flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-ink/70 transition-colors duration-200 hover:bg-white/70 hover:text-ink">
            <LogOut className="h-4 w-4 transition-transform duration-300 ease-[var(--ease-out-expo)] motion-safe:group-hover:translate-x-0.5" /> Sign out
          </SignOutButton>
          <Link
            href="/account/security"
            className="mt-2 hidden items-center gap-3 rounded-2xl bg-white/60 p-3 transition-[background-color,translate,box-shadow] duration-300 ease-[var(--ease-out-expo)] hover:bg-white hover:shadow-[0_14px_30px_-20px_rgba(30,26,20,.45)] motion-safe:hover:-translate-y-0.5 lg:flex"
          >
            <Avatar name={user.name} url={user.avatarUrl} className="h-9 w-9 ring-2 ring-white" />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium">{user.name}</span>
              <span className="block text-[11px] text-stone">
                {ROLE_LABEL[user.role]}
                {user.twoFactorEnabled ? ' · 2FA on' : ''}
              </span>
            </span>
          </Link>
        </nav>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
