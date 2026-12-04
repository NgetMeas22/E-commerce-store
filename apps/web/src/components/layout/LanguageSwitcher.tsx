'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { useLocale } from '@/components/providers/LocaleProvider';
import { cn } from '@/lib/utils';

/**
 * Custom menu rather than a browser-native select, so Khmer labels remain clear and styled.
 * Position it by wrapping it (it is `relative` itself, so don't pass `absolute`/`fixed` in className).
 */
export function LanguageSwitcher({ dark = false, className, align = 'right' }: { dark?: boolean; className?: string; align?: 'left' | 'right' }) {
  const { locale, switchLocale, t } = useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => !ref.current?.contains(event.target as Node) && setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const current = locale === 'km' ? t('khmer') : t('english');
  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${t('language')}: ${current}`}
        className={cn('flex h-10 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition hover:bg-black/5', dark && 'hover:bg-white/10')}
      >
        <Languages className="h-4 w-4" />
        <span className="hidden sm:inline">{current}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-300', open && 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            className={cn(
              'absolute top-[calc(100%+8px)] z-[90] w-44 overflow-hidden rounded-2xl border border-white/70 bg-paper/95 p-1.5 text-ink shadow-[0_18px_44px_-18px_rgba(30,26,20,.35)] backdrop-blur-xl',
              align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
              dark && 'border-white/10 bg-stage/95 text-white',
            )}
          >
            {[
              { code: 'km' as const, flag: '🇰🇭', label: t('khmer') },
              { code: 'en' as const, flag: '🇬🇧', label: t('english') },
            ].map((option) => (
              <button
                key={option.code}
                type="button"
                role="menuitemradio"
                aria-checked={locale === option.code}
                onClick={() => {
                  setOpen(false);
                  if (option.code !== locale) switchLocale(option.code);
                }}
                className={cn(
                  'flex h-10 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px] transition hover:bg-black/5',
                  dark && 'hover:bg-white/10',
                  locale === option.code && (dark ? 'bg-white/10' : 'bg-sage/10'),
                )}
              >
                <span>{option.flag}</span>
                <span className="flex-1">{option.label}</span>
                {locale === option.code && <Check className="h-3.5 w-3.5 text-sage-deep" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
