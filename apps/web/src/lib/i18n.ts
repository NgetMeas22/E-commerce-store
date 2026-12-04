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

/** Shared UI copy. Add feature-specific keys here rather than scattering Khmer strings through components. */
export const messages = {
  km: {
    language: 'ភាសា', khmer: 'ខ្មែរ', english: 'English', shopAll: 'ទិញទាំងអស់', newIn: 'ទើបមកថ្មី', tops: 'អាវ', bottoms: 'ខោ', outerwear: 'អាវក្រៅ', shoes: 'ស្បែកជើង', bags: 'កាបូប', watches: 'នាឡិកា', accessories: 'គ្រឿងបន្ថែម', search: 'ស្វែងរក', wishlist: 'ចូលចិត្ត', account: 'គណនី', signIn: 'ចូលគណនី', bag: 'កន្ត្រក', backOffice: 'ផ្ទាំងគ្រប់គ្រង',
    addWithAi: 'បន្ថែមផលិតផលដោយ AI', createProduct: 'បង្កើតផលិតផល', saveChanges: 'រក្សាទុក', price: 'តម្លៃ', stock: 'ស្តុក', colour: 'ពណ៌', size: 'ទំហំ', productCreated: 'បានបង្កើតផលិតផលរួច',
  },
  en: {
    language: 'Language', khmer: 'ខ្មែរ', english: 'English', shopAll: 'Shop all', newIn: 'New in', tops: 'Tops', bottoms: 'Bottoms', outerwear: 'Outerwear', shoes: 'Shoes', bags: 'Bags', watches: 'Watches', accessories: 'Accessories', search: 'Search', wishlist: 'Wishlist', account: 'Account', signIn: 'Sign in', bag: 'Bag', backOffice: 'Back office',
    addWithAi: 'Add a product with AI', createProduct: 'Create product', saveChanges: 'Save changes', price: 'Price', stock: 'Stock', colour: 'Colour', size: 'Size', productCreated: 'Product created',
  },
} as const;

export type TranslationKey = keyof (typeof messages)['en'];
