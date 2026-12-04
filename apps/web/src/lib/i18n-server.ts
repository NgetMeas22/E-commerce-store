import 'server-only';
import { headers } from 'next/headers';
import { translator, type Locale } from './i18n';

/** The locale for this request, set by `src/proxy.ts` (English URLs end in `/en`; Khmer is the default). */
export async function getLocale(): Promise<Locale> {
  return (await headers()).get('x-krama-locale') === 'en' ? 'en' : 'km';
}

/** Translations for server components and `generateMetadata`: `const { t } = await getT();` */
export async function getT() {
  const locale = await getLocale();
  return { locale, t: translator(locale) };
}
