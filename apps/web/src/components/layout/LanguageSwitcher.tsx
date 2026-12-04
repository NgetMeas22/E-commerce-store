'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { useLocale } from '@/components/providers/LocaleProvider';
import { cn } from '@/lib/utils';

/** Custom menu rather than a browser-native select, so Khmer labels remain clear and styled. */
export function LanguageSwitcher({ dark = false, className }: { dark?: boolean; className?: string }) {
  const { locale, switchLocale, t } = useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => !ref.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const current = locale === 'km' ? t('khmer') : t('english');
  return (
    <div ref={ref} className={cn('relative', className)}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="menu" className={cn('flex h-10 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition hover:bg-black/5', dark && 'hover:bg-white/10')}>
        <Languages className="h-4 w-4" /><span className="hidden sm:inline">{current}</span><ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" className={cn('absolute right-0 top-[calc(100%+8px)] z-[90] w-40 overflow-hidden rounded-2xl border border-white/70 bg-paper/95 p-1.5 shadow-[0_18px_44px_-18px_rgba(30,26,20,.35)] backdrop-blur-xl', dark && 'border-white/10 bg-stage/95 text-white')}>
          {([
            { code: 'km' as const, flag: '🇰🇭', label: t('khmer') },
            { code: 'en' as const, flag: '🇬🇧', label: t('english') },
          ]).map((option) => (
            <button key={option.code} role="menuitemradio" aria-checked={locale === option.code} onClick={() => { setOpen(false); switchLocale(option.code); }} className={cn('flex h-10 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px] transition hover:bg-black/5', dark && 'hover:bg-white/10', locale === option.code && (dark ? 'bg-white/10' : 'bg-sage/10'))}>
              <span>{option.flag}</span><span className="flex-1">{option.label}</span>{locale === option.code && <Check className="h-3.5 w-3.5 text-sage-deep" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
