'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, X } from 'lucide-react';
import { useUI, useScrollLock } from '@/components/providers/UIProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { useMounted } from '@/hooks/useMounted';
import { NAV_LINKS } from './nav-data';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useLocale } from '@/components/providers/LocaleProvider';

export function MobileMenu() {
  const { menuOpen, setMenuOpen } = useUI();
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useLocale();
  const mounted = useMounted();
  useScrollLock(menuOpen);
  useEffect(() => setMenuOpen(false), [pathname, setMenuOpen]);
  if (!mounted) return null;

  const links = [...NAV_LINKS, { href: '/wishlist', label: 'Wishlist' }, { href: user ? '/account' : '/login', label: user ? 'Account' : 'Sign in' }];

  return createPortal(
    <AnimatePresence>
      {menuOpen && (
        <motion.div
          className="fixed inset-0 z-[70] bg-paper/80 backdrop-blur-2xl"
          initial={{ clipPath: 'circle(0% at calc(100% - 40px) 36px)' }}
          animate={{ clipPath: 'circle(150% at calc(100% - 40px) 36px)' }}
          exit={{ clipPath: 'circle(0% at calc(100% - 40px) 36px)' }}
          transition={{ duration: 0.6, ease: [0.76, 0, 0.24, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div className="flex h-full flex-col px-6 pb-24 pt-5">
            <div className="flex items-center justify-between">
              <span className="text-[19px] font-extrabold tracking-[-0.06em]">
                KRAMA<span className="text-sage">.</span>
              </span>
              <div className="flex items-center gap-1"><LanguageSwitcher /><button onClick={() => setMenuOpen(false)} className="glass flex h-11 w-11 items-center justify-center rounded-full" aria-label="Close menu"><X className="h-5 w-5" /></button></div>
            </div>
            {/* Never let the last categories hide behind the phone dock: smaller rows and a safe scroll area. */}
            <nav className="no-scrollbar mt-5 flex min-h-0 flex-1 flex-col overflow-y-auto pb-2">
              {links.map((l, i) => (
                <motion.div key={l.href} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.04, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
                  <Link href={l.href} className="group flex items-center justify-between border-b border-ink/5 py-2.5 text-[clamp(24px,6vw,34px)] font-semibold tracking-[-0.04em]">
                    {'key' in l ? t(l.key) : l.label}
                    <ArrowUpRight className="h-6 w-6 text-stone transition group-hover:rotate-45 group-hover:text-ink" />
                  </Link>
                </motion.div>
              ))}
            </nav>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
