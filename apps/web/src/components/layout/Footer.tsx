'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import type { TranslationKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useLocale } from '@/components/providers/LocaleProvider';
import { Reveal } from '@/components/ui/Misc';

const COLUMNS: { title: TranslationKey; links: [TranslationKey, string][] }[] = [
  {
    title: 'shop',
    links: [
      ['home.footer.allProducts', '/shop'],
      ['shop.newArrivals', '/shop?new=true'],
      ['sale', '/shop?sale=true'],
      ['tops', '/category/tops'],
      ['shoes', '/category/shoes'],
    ],
  },
  {
    title: 'account',
    links: [
      ['signIn', '/login'],
      ['home.footer.orders', '/account/orders'],
      ['wishlist', '/wishlist'],
      ['bag', '/bag'],
    ],
  },
  {
    title: 'home.footer.help',
    links: [
      ['home.freeShippingOver', '/shop'],
      ['shop.returns', '/shop'],
      ['shop.sizeGuide', '/shop'],
      ['home.footer.contact', '/shop'],
    ],
  },
];

export function Footer() {
  const pathname = usePathname();
  const { t, locale } = useLocale();
  const [email, setEmail] = useState('');
  if (pathname.startsWith('/checkout') || pathname.startsWith('/admin')) return null;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast.error(t('home.footer.invalidEmail'));
    toast.success(t('home.footer.joined'));
    setEmail('');
  };

  return (
    <footer data-nav-theme="dark" className="relative mt-24 overflow-hidden bg-stage pb-28 pt-16 text-white md:pb-10 md:pt-20">
      {/* Phones: the newsletter spans the row and the link columns sit two (then three) across instead of one tall stack. */}
      <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-x-6 gap-y-10 px-5 sm:grid-cols-3 sm:px-8 lg:grid-cols-[1.3fr_1fr_1fr_1fr] lg:gap-12">
        <div className="col-span-2 sm:col-span-3 lg:col-span-1">
          <p className={cn('text-[28px] sm:text-[34px]', locale === 'km' ? 'font-medium leading-[1.45]' : 'font-serif leading-[1.05] tracking-[-0.01em]')}>
            {t('home.footer.newsletter')}
          </p>
          {/* Chrome on iPhone tags forms and fields (__gcruniqueid) before React hydrates; ignore that. */}
          <form onSubmit={onSubmit} suppressHydrationWarning className="mt-6 flex max-w-md items-center gap-2 rounded-full bg-white/10 p-1.5 pl-5">
            <label htmlFor="newsletter" className="sr-only">
              {t('home.footer.email')}
            </label>
            <input
              id="newsletter"
              suppressHydrationWarning
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-10 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-white/40"
            />
            <button className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-medium text-ink transition hover:bg-paper active:scale-95">
              {t('home.footer.join')} <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
        {COLUMNS.map((col, i) => (
          <Reveal key={col.title} delay={i * 0.06} y={18}>
            <p className="eyebrow text-white/40">{t(col.title)}</p>
            <ul className="mt-3 space-y-0.5 sm:mt-4">
              {col.links.map(([label, href]) => (
                <li key={label}>
                  {/* Taller rows on touch screens so each link is an easy tap. */}
                  <Link href={href} className="inline-block py-1.5 text-[14px] text-white/75 transition hover:text-white sm:py-1">
                    {t(label)}
                  </Link>
                </li>
              ))}
            </ul>
          </Reveal>
        ))}
      </div>
      <motion.p
        aria-hidden
        initial={{ y: '40%', opacity: 0 }}
        whileInView={{ y: 0, opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
        className="display pointer-events-none mt-16 select-none text-center text-[min(23vw,320px)] text-white/[0.06]"
      >
        KRAMA
      </motion.p>
      <div className="mx-auto flex max-w-[1440px] flex-col justify-between gap-2 px-5 text-[12px] text-white/40 sm:flex-row sm:px-8">
        <span>{t('home.footer.copyright', { year: new Date().getFullYear() })}</span>
        <span>{t('home.footer.tagline')}</span>
      </div>
    </footer>
  );
}
