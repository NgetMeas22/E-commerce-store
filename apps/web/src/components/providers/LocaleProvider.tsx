'use client';

import { createContext, useContext, useMemo } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { localeFromPath, pathForLocale, translator, type Locale, type Translate } from '@/lib/i18n';

type LocaleContext = { locale: Locale; t: Translate; switchLocale: (locale: Locale) => void };
const Ctx = createContext<LocaleContext | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const locale = localeFromPath(pathname);
  // Stable per language, so effects that depend on `t` don't re-run on every navigation.
  const t = useMemo(() => translator(locale), [locale]);
  const value = useMemo<LocaleContext>(
    () => ({
      locale,
      t,
      switchLocale: (next) => {
        document.cookie = `krama_locale=${next}; path=/; max-age=31536000; samesite=lax`;
        const query = search.toString();
        window.location.assign(`${pathForLocale(pathname, next)}${query ? `?${query}` : ''}`);
      },
    }),
    [locale, t, pathname, search],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** `const { t, locale } = useLocale();` then `t('shop.addToBag')` or `t('addedNamedToBag', { name })` (common keys have no prefix). */
export function useLocale() {
  const context = useContext(Ctx);
  if (!context) throw new Error('useLocale must be used within LocaleProvider');
  return context;
}

/** Shorthand when a component only needs the translate function. */
export const useT = () => useLocale().t;
