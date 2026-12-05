import { common } from './messages/common';
import { home } from './messages/home';
import { shop } from './messages/shop';
import { cart } from './messages/cart';
import { account } from './messages/account';
import { auth } from './messages/auth';
import { admin } from './messages/admin';
import { looks } from './messages/looks';
import { assistant } from './messages/assistant';

export const LOCALES = ['km', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'km';

/** The public English route has `/en` only at its end; Khmer keeps the existing clean URLs. */
export function localeFromPath(pathname: string): Locale {
  return pathname === '/en' || pathname.endsWith('/en') ? 'en' : DEFAULT_LOCALE;
}

export function stripLocale(pathname: string) {
  if (pathname === '/en') return '/';
  return pathname.endsWith('/en') ? pathname.slice(0, -3) || '/' : pathname;
}

export function pathForLocale(pathname: string, locale: Locale) {
  const base = stripLocale(pathname);
  return locale === 'en' ? (base === '/' ? '/en' : `${base}/en`) : base;
}

/**
 * All UI copy. Each area keeps its strings in its own file under `lib/messages/` (keys prefixed with the
 * area name, e.g. `shop.addToBag`), so screens never hard-code Khmer or English text.
 */
export const messages = {
  en: { ...common.en, ...home.en, ...shop.en, ...cart.en, ...account.en, ...auth.en, ...admin.en, ...looks.en, ...assistant.en },
  km: { ...common.km, ...home.km, ...shop.km, ...cart.km, ...account.km, ...auth.km, ...admin.km, ...looks.km, ...assistant.km },
};

export type TranslationKey = keyof (typeof messages)['en'];
export type TranslationVars = Record<string, string | number>;
export type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

/** Fill `{name}` placeholders. Unknown placeholders are left as they are so mistakes are visible. */
export function format(template: string, vars?: TranslationVars) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export function translator(locale: Locale): Translate {
  const dict = messages[locale] as Record<TranslationKey, string>;
  const fallback = messages.en as Record<TranslationKey, string>;
  return (key, vars) => format(dict[key] ?? fallback[key] ?? key, vars);
}

/** Category names come from the database in English; show the translated name for the built-in ones. */
const CATEGORY_KEYS: Record<string, TranslationKey> = {
  tops: 'tops',
  bottoms: 'bottoms',
  outerwear: 'outerwear',
  shoes: 'shoes',
  bags: 'bags',
  watches: 'watches',
  accessories: 'accessories',
};
export function categoryName(t: Translate, slug: string | null | undefined, name: string) {
  const key = slug ? CATEGORY_KEYS[slug] : undefined;
  return key ? t(key) : name;
}
