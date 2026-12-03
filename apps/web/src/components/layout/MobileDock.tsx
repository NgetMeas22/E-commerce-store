'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { Heart, Home, Search, ShoppingBag, LayoutGrid } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useBag } from '@/components/providers/BagProvider';
import { useUI } from '@/components/providers/UIProvider';
import { useWishlist } from '@/components/providers/WishlistProvider';

/** Thumb-reachable glass dock on phones (reference: FIT's vertical icon bar, turned horizontal). */
export function MobileDock() {
  const pathname = usePathname();
  const bag = useBag();
  const wishlist = useWishlist();
  const { setSearchOpen } = useUI();
  if (pathname.startsWith('/checkout') || pathname.startsWith('/admin') || pathname === '/login' || pathname === '/register' || pathname === '/forgot-password' || pathname === '/reset-password') return null;

  const items = [
    { key: 'home', label: 'Home', icon: Home, href: '/', active: pathname === '/' },
    { key: 'shop', label: 'Shop', icon: LayoutGrid, href: '/shop', active: pathname.startsWith('/shop') || pathname.startsWith('/category') || pathname.startsWith('/product') },
    { key: 'search', label: 'Search', icon: Search, onClick: () => setSearchOpen(true), active: false },
    { key: 'wishlist', label: 'Saved', icon: Heart, href: '/wishlist', active: pathname === '/wishlist', badge: wishlist.ids.size },
    { key: 'bag', label: 'Bag', icon: ShoppingBag, onClick: () => bag.setOpen(true), active: pathname === '/bag', badge: bag.count, target: true },
  ];

  return (
    <nav aria-label="Quick" className="glass fixed inset-x-3 bottom-3 z-50 mx-auto flex h-16 max-w-sm items-center justify-around rounded-full px-2 md:hidden">
      {items.map((it) => {
        const Icon = it.icon;
        const inner = (
          <>
            {it.active && <motion.span layoutId="dock-active" className="absolute inset-1 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span className="relative flex flex-col items-center gap-0.5">
              <Icon className={cn('h-5 w-5', it.active ? 'text-paper' : 'text-ink')} />
              <span className={cn('text-[10px] font-medium', it.active ? 'text-paper' : 'text-ink/70')}>{it.label}</span>
            </span>
            {!!it.badge && (
              <motion.span key={it.badge} initial={{ scale: 0.4 }} animate={{ scale: 1 }} className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sage px-1 text-[9px] font-bold text-white">
                {it.badge}
              </motion.span>
            )}
          </>
        );
        const cls = 'relative flex h-14 w-14 items-center justify-center rounded-full active:scale-90 transition-transform';
        return it.href ? (
          <Link key={it.key} href={it.href} className={cls} aria-current={it.active ? 'page' : undefined}>
            {inner}
          </Link>
        ) : (
          <button key={it.key} onClick={it.onClick} className={cls} {...(it.target ? { 'data-bag-target': true } : {})}>
            {inner}
          </button>
        );
      })}
    </nav>
  );
}
