'use client';

import { createContext, useContext, useMemo } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { localeFromPath, messages, pathForLocale, type Locale, type TranslationKey } from '@/lib/i18n';

type LocaleContext = { locale: Locale; t: (key: TranslationKey) => string; switchLocale: (locale: Locale) => void };
const Ctx = createContext<LocaleContext | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const locale = localeFromPath(pathname);
  const value = useMemo<LocaleContext>(() => ({
    locale,
    t: (key) => messages[locale][key],
    switchLocale: (next) => {
      document.cookie = `krama_locale=${next}; path=/; max-age=31536000; samesite=lax`;
      const query = search.toString();
      window.location.assign(`${pathForLocale(pathname, next)}${query ? `?${query}` : ''}`);
    },
  }), [locale, pathname, search]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocale() {
  const context = useContext(Ctx);
  if (!context) throw new Error('useLocale must be used within LocaleProvider');
  return context;
}
