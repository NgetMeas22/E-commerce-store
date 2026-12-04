import type { TranslationKey } from '@/lib/i18n';

export const NAV_LINKS = [
  { href: '/shop', label: 'Shop all', key: 'shopAll' },
  { href: '/outfits', label: 'Outfits', key: 'outfits' },
  { href: '/category/tops', label: 'Tops', key: 'tops' },
  { href: '/category/bottoms', label: 'Bottoms', key: 'bottoms' },
  { href: '/category/outerwear', label: 'Outerwear', key: 'outerwear' },
  { href: '/category/shoes', label: 'Shoes', key: 'shoes' },
  { href: '/category/bags', label: 'Bags', key: 'bags' },
  { href: '/category/watches', label: 'Watches', key: 'watches' },
  { href: '/category/accessories', label: 'Accessories', key: 'accessories' },
] satisfies { href: string; label: string; key: TranslationKey }[];

export const isActive = (pathname: string, href: string) =>
  href.includes('?') ? false : href === '/shop' ? pathname === '/shop' : pathname === href || pathname.startsWith(href + '/');
