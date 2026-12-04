'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from 'motion/react';
import { Heart, Menu, Search, ShoppingBag, User } from 'lucide-react';
import { cn, formatPrice } from '@/lib/utils';
import { useBag } from '@/components/providers/BagProvider';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { useUI } from '@/components/providers/UIProvider';
import { AnimatedNumber } from '@/components/ui/Misc';
import { NAV_LINKS, isActive } from './nav-data';
import { Avatar } from '@/components/account/Avatar';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useLocale } from '@/components/providers/LocaleProvider';
import { stripLocale } from '@/lib/i18n';

/** Detects whether the navbar sits over a dark section (data-nav-theme="dark"). */
function useNavTheme(pathname: string) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const check = () => {
      const els = document.elementsFromPoint(window.innerWidth / 2, 36);
      const section = els.find((el) => (el as HTMLElement).dataset?.navTheme);
      setDark((section as HTMLElement | undefined)?.dataset.navTheme === 'dark');
    };
    check();
    const t = setTimeout(check, 400);
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      clearTimeout(t);
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [pathname]);
  return dark;
}

export function Navbar() {
  const pathname = usePathname();
  const pagePath = stripLocale(pathname);
  const { scrollY } = useScroll();
  const [hidden, setHidden] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const dark = useNavTheme(pagePath);
  const bag = useBag();
  const wishlist = useWishlist();
  const { user } = useAuth();
  const { setSearchOpen, setMenuOpen } = useUI();
  const { t } = useLocale();
  const inBackOffice = pagePath.startsWith('/admin');

  // Something is flying into the bag: bring the bar back so the bag pill is there to catch it.
  useEffect(() => {
    const reveal = () => setHidden(false);
    window.addEventListener('krama:bag-flight', reveal);
    return () => window.removeEventListener('krama:bag-flight', reveal);
  }, []);

  useMotionValueEvent(scrollY, 'change', (y) => {
    const prev = scrollY.getPrevious() ?? 0;
    setHidden(y > 160 && y > prev + 2);
    if (y < prev - 2) setHidden(false);
  });

  // Auth screens own their two-column layout. A floating shop navbar over it caused the sign-in form
  // to be visually cut off at laptop/tablet widths.
  if (pagePath.startsWith('/checkout') || pagePath === '/login' || pagePath === '/register' || pagePath === '/forgot-password' || pagePath === '/reset-password') return null;

  const pill = dark ? 'glass-dark text-white' : 'glass text-ink';

  return (
    <motion.header
      className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5"
      animate={{ y: hidden ? -96 : 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 40 }}
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
        {/* Wordmark */}
        <Link
          href="/"
          className={cn('pointer-events-auto flex h-12 items-center rounded-full px-5 text-[19px] font-extrabold tracking-[-0.06em] transition-colors', pill)}
          aria-label={t('krama')}
        >
          KRAMA<span className="text-sage">.</span>
        </Link>

        {/* Centre pill navigation (reference: FIT category tabs) */}
        {inBackOffice ? (
          <div className={cn('pointer-events-auto hidden h-12 items-center rounded-full px-5 text-[13px] font-semibold sm:flex', pill)}>
            {t('backOffice')} <span className="ml-2 h-1.5 w-1.5 rounded-full bg-sage" />
          </div>
        ) : <nav aria-label={t('menu')} className={cn('pointer-events-auto hidden h-12 items-center rounded-full p-1 xl:flex', pill)} onMouseLeave={() => setHovered(null)}>
          {NAV_LINKS.map((l) => {
            const active = isActive(pagePath, l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                onMouseEnter={() => setHovered(l.href)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-10 items-center rounded-full px-4 text-[13px] font-medium transition-colors duration-300',
                  active ? (dark ? 'text-ink' : 'text-ink') : dark ? 'text-white/75 hover:text-white' : 'text-ink/70 hover:text-ink',
                )}
              >
                {hovered === l.href && !active && (
                  <motion.span layoutId="nav-hover" className={cn('absolute inset-0 rounded-full', dark ? 'bg-white/10' : 'bg-black/[0.05]')} transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
                )}
                {active && (
                  <motion.span
                    layoutId="nav-active"
                    className="absolute inset-0 rounded-full bg-white shadow-[0_4px_14px_-4px_rgba(0,0,0,.25)]"
                    transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                  />
                )}
                <span className="relative">{t(l.key)}</span>
              </Link>
            );
          })}
        </nav>}

        {/* Actions */}
        <div className={cn('pointer-events-auto flex h-12 items-center gap-0.5 rounded-full p-1', pill)}>
          <LanguageSwitcher dark={dark} className="hidden sm:flex" />
          {!inBackOffice && <button
            onClick={() => setSearchOpen(true)}
            className={cn('flex h-10 items-center gap-2 rounded-full px-3 text-[13px] transition', dark ? 'hover:bg-white/10' : 'hover:bg-black/5')}
            aria-label={t('searchShortcut')}
          >
            <Search className="h-[18px] w-[18px]" />
            <kbd className={cn('hidden rounded-md px-1.5 py-0.5 font-mono text-[10px] lg:inline', dark ? 'bg-white/10' : 'bg-black/5')}>⌘K</kbd>
          </button>}
          {!inBackOffice && <Link
            href="/wishlist"
            className={cn('relative hidden h-10 w-10 items-center justify-center rounded-full transition sm:flex', dark ? 'hover:bg-white/10' : 'hover:bg-black/5')}
            aria-label={t('wishlistCount', { count: wishlist.ids.size })}
          >
            <Heart className={cn('h-[18px] w-[18px]', wishlist.ids.size > 0 && 'fill-current')} />
            <AnimatePresence>
              {wishlist.ids.size > 0 && (
                <motion.span
                  key={wishlist.ids.size}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  exit={{ scale: 0 }}
                  className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sage px-1 text-[9px] font-bold text-white"
                >
                  {wishlist.ids.size}
                </motion.span>
              )}
            </AnimatePresence>
          </Link>}
          <Link
            href={user ? '/account' : '/login'}
            className={cn('hidden h-10 w-10 items-center justify-center rounded-full transition sm:flex', dark ? 'hover:bg-white/10' : 'hover:bg-black/5')}
            aria-label={user ? t('yourAccount') : t('signIn')}
          >
            {user ? (
              <Avatar name={user.name} url={user.avatarUrl} className={cn('h-7 w-7 ring-2', dark ? 'ring-white/60' : 'ring-ink/15')} />
            ) : (
              <User className="h-[18px] w-[18px]" />
            )}
          </Link>
          {/* Bag pill with running total (reference: THE RACK cart pill) */}
          {!inBackOffice && <motion.button
            key={bag.bump}
            data-bag-target
            onClick={() => bag.setOpen(true)}
            initial={bag.bump ? { scale: 1 } : false}
            animate={bag.bump ? { scale: [1, 1.14, 0.96, 1] } : undefined}
            transition={{ duration: 0.55, delay: 0.75 }}
            className={cn('relative flex h-10 items-center gap-2 rounded-full pl-3 pr-1.5 text-[13px] font-medium', dark ? 'bg-white text-ink' : 'bg-ink text-paper')}
            aria-label={t('openBag', { count: bag.count })}
          >
            {/* Landing: a ring pulses out and "+1" floats up when a flying item arrives */}
            {bag.bump > 0 && (
              <>
                <motion.span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-sage"
                  initial={{ opacity: 0, scale: 1 }}
                  animate={{ opacity: [0, 0.9, 0], scale: [1, 1.25, 1.5] }}
                  transition={{ duration: 0.7, delay: 0.78, ease: 'easeOut' }}
                />
                <motion.span
                  aria-hidden
                  className="pointer-events-none absolute -top-1 right-2 rounded-full bg-sage px-1.5 text-[10px] font-bold leading-4 text-white shadow"
                  initial={{ opacity: 0, y: 6, scale: 0.6 }}
                  animate={{ opacity: [0, 1, 1, 0], y: [6, -10, -16, -24], scale: [0.6, 1, 1, 0.9] }}
                  transition={{ duration: 1.1, delay: 0.8, times: [0, 0.2, 0.7, 1] }}
                >
                  +1
                </motion.span>
              </>
            )}
            <ShoppingBag className="h-[17px] w-[17px]" />
            <span className="hidden min-w-[3.2ch] sm:inline">
              <AnimatedNumber value={bag.totals.subtotalCents} format={(n) => formatPrice(n, { compact: true })} />
            </span>
            <span className={cn('flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[11px] font-bold', dark ? 'bg-ink text-white' : 'bg-white text-ink')}>
              {bag.count}
            </span>
          </motion.button>}
          <button
            onClick={() => setMenuOpen(true)}
            aria-label={t('openMenu')}
            className={cn('flex h-10 w-10 items-center justify-center rounded-full xl:hidden', dark ? 'hover:bg-white/10' : 'hover:bg-black/5')}
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    </motion.header>
  );
}
