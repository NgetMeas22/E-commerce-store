'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ChevronRight, Heart, LayoutDashboard, Sparkles, User, X } from 'lucide-react';
import { useUI, useScrollLock } from '@/components/providers/UIProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { useMounted } from '@/hooks/useMounted';
import { ProductArt, type ArtKind } from '@/components/product/ProductArt';
import { can } from '@/lib/types';
import { stripLocale, type TranslationKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { NAV_LINKS, isActive } from './nav-data';
import { LanguageSwitcher } from './LanguageSwitcher';

/** A small drawing per category tile, so the menu reads at a glance instead of as a wall of big words. */
const TILE_ART: Record<string, { art: ArtKind; color: string }> = {
  '/outfits': { art: 'jacket', color: '#8B9A7A' },
  '/category/tops': { art: 'tee', color: '#EDEAE3' },
  '/category/bottoms': { art: 'jeans', color: '#2D4A7C' },
  '/category/outerwear': { art: 'coat', color: '#C9A37D' },
  '/category/shoes': { art: 'sneaker', color: '#F2F0E9' },
  '/category/bags': { art: 'tote', color: '#DDD3BC' },
  '/category/watches': { art: 'watch', color: '#7D8C6E' },
  '/category/accessories': { art: 'cap', color: '#D8C7A6' },
  '/shop?new=true': { art: 'runner', color: '#232426' },
};

const EASE = [0.16, 1, 0.3, 1] as const;

export function MobileMenu() {
  const { menuOpen, setMenuOpen } = useUI();
  const { user } = useAuth();
  const wishlist = useWishlist();
  const pathname = usePathname();
  const pagePath = stripLocale(pathname);
  const { t } = useLocale();
  const mounted = useMounted();
  useScrollLock(menuOpen);
  useEffect(() => setMenuOpen(false), [pathname, setMenuOpen]);
  if (!mounted) return null;

  const [shopAll, ...categories] = NAV_LINKS;
  const tiles: { href: string; key: TranslationKey }[] = [...categories, { href: '/shop?new=true', key: 'newIn' }];
  const rows = [
    { href: '/wishlist', label: t('wishlist'), icon: Heart, badge: wishlist.ids.size || undefined },
    { href: user ? '/account' : '/login', label: user ? t('yourAccount') : t('signIn'), icon: User },
    ...(user && can(user, 'admin:access') ? [{ href: '/admin', label: t('backOffice'), icon: LayoutDashboard }] : []),
  ];

  return createPortal(
    <AnimatePresence>
      {menuOpen && (
        <motion.div
          className="fixed inset-0 z-[70] bg-paper/85 backdrop-blur-2xl"
          initial={{ clipPath: 'circle(0% at calc(100% - 40px) 36px)' }}
          animate={{ clipPath: 'circle(150% at calc(100% - 40px) 36px)' }}
          exit={{ clipPath: 'circle(0% at calc(100% - 40px) 36px)' }}
          transition={{ duration: 0.55, ease: [0.76, 0, 0.24, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label={t('menu')}
          data-lenis-prevent
        >
          <div className="mx-auto flex h-full max-w-lg flex-col px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 sm:px-6">
            <div className="flex h-12 items-center justify-between">
              <Link href="/" className="pl-1 text-[18px] font-extrabold tracking-[-0.06em]">
                KRAMA<span className="text-sage">.</span>
              </Link>
              <div className="flex items-center gap-1">
                <LanguageSwitcher />
                <button onClick={() => setMenuOpen(false)} className="glass flex h-10 w-10 items-center justify-center rounded-full transition active:scale-90" aria-label={t('closeMenu')}>
                  <X className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            <nav aria-label={t('menu')} className="no-scrollbar mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
              {shopAll && (
                <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12, duration: 0.5, ease: EASE }}>
                  <Link href={shopAll.href} className="group flex h-12 items-center justify-between rounded-2xl bg-ink px-4 text-[15px] font-semibold text-paper shadow-[0_12px_28px_-18px_rgba(0,0,0,.6)] active:scale-[0.99]">
                    <span className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-sage" /> {t(shopAll.key)}
                    </span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </motion.div>
              )}

              <div className="mt-2 grid grid-cols-2 gap-2">
                {tiles.map((l, i) => {
                  const art = TILE_ART[l.href];
                  const active = isActive(pagePath, l.href);
                  return (
                    <motion.div key={l.href} className={l.href === '/outfits' ? 'col-span-2' : undefined} initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: 0.16 + i * 0.035, duration: 0.5, ease: EASE }}>
                      <Link
                        href={l.href}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'group relative flex h-[76px] items-end overflow-hidden rounded-2xl p-3 text-[14px] font-semibold transition active:scale-[0.98]',
                          active ? 'bg-white shadow-[0_10px_24px_-16px_rgba(30,26,20,.5)] ring-1 ring-ink/80' : 'bg-white/60 hover:bg-white',
                        )}
                      >
                        <span className="relative z-10 max-w-[62%] leading-tight">{t(l.key)}</span>
                        {art && (
                          <motion.span
                            aria-hidden
                            className="absolute -right-1 top-1/2 w-[46%] -translate-y-1/2 drop-shadow-[0_8px_8px_rgba(30,26,20,.18)] transition-transform duration-500 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-110"
                            animate={{ y: [0, -3, 0] }}
                            transition={{ duration: 3 + (i % 3) * 0.6, repeat: Infinity, ease: 'easeInOut', delay: i * 0.2 }}
                          >
                            <ProductArt kind={art.art} color={art.color} shadow={false} />
                          </motion.span>
                        )}
                      </Link>
                    </motion.div>
                  );
                })}
              </div>

              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.16 + tiles.length * 0.035, duration: 0.5, ease: EASE }}
                className="mt-3 overflow-hidden rounded-2xl bg-white/50"
              >
                {rows.map((r) => (
                  <Link key={r.href} href={r.href} className="group flex h-12 items-center gap-3 border-b border-ink/5 px-4 text-[14px] font-medium last:border-0 hover:bg-white/70">
                    <r.icon className="h-[18px] w-[18px] text-ink/70" />
                    <span className="flex-1">{r.label}</span>
                    {r.badge && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-sage px-1.5 text-[10px] font-bold text-white">{r.badge}</span>}
                    <ChevronRight className="h-4 w-4 text-stone transition-transform group-hover:translate-x-0.5" />
                  </Link>
                ))}
              </motion.div>
            </nav>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
