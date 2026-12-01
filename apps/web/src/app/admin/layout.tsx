'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { Boxes, LayoutDashboard, Package, Shirt, Store, Users } from 'lucide-react';
import { RequireAuth } from '@/components/account/RequireAuth';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/products', label: 'Products', icon: Shirt },
  { href: '/admin/orders', label: 'Orders', icon: Package },
  { href: '/admin/customers', label: 'Customers', icon: Users },
  { href: '/admin/inventory', label: 'Inventory', icon: Boxes },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <RequireAuth role="ADMIN">
      <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-24 sm:px-8 md:pt-28">
        <div className="flex flex-col gap-6 lg:flex-row">
          <nav aria-label="Admin" className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto lg:w-56 lg:flex-col">
            <p className="eyebrow hidden px-4 pb-3 text-stone lg:block">Admin</p>
            {LINKS.map((l) => {
              const active = l.href === '/admin' ? pathname === '/admin' : pathname.startsWith(l.href);
              return (
                <Link key={l.href} href={l.href} className={cn('relative flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium', active ? 'text-paper' : 'text-ink/70 hover:bg-white/60')}>
                  {active && <motion.span layoutId="admin-nav" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                  <l.icon className="relative h-4 w-4" />
                  <span className="relative">{l.label}</span>
                </Link>
              );
            })}
            <Link href="/" className="flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium text-ink/70 hover:bg-white/60 lg:mt-4">
              <Store className="h-4 w-4" /> View store
            </Link>
          </nav>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </RequireAuth>
  );
}
