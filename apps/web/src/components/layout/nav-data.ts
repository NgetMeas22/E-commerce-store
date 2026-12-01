export const NAV_LINKS = [
  { href: '/shop', label: 'Shop all' },
  { href: '/category/tops', label: 'Tops' },
  { href: '/category/bottoms', label: 'Bottoms' },
  { href: '/category/outerwear', label: 'Outerwear' },
  { href: '/category/shoes', label: 'Shoes' },
  { href: '/category/bags', label: 'Bags' },
  { href: '/category/watches', label: 'Watches' },
  { href: '/category/accessories', label: 'Accessories' },
];

export const isActive = (pathname: string, href: string) =>
  href === '/shop' ? pathname === '/shop' : pathname === href || pathname.startsWith(href + '/');
