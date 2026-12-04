'use client';

import { useMemo, useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import type { ProductListItem } from '@/lib/types';
import { Rack, toRackEntries } from '@/components/rack/Rack';
import { ButtonLink } from '@/components/ui/Button';
import { SplitText } from '@/components/ui/Misc';
import { useLocale } from '@/components/providers/LocaleProvider';
import { cn } from '@/lib/utils';

/** Dark showroom hero: headline + the interactive rack of colourways. */
export function HomeHero({ products }: { products: ProductListItem[] }) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const wordY = useTransform(scrollYProgress, [0, 1], ['0%', '35%']);
  const fade = useTransform(scrollYProgress, [0, 0.8], [1, 0.2]);
  const entries = useMemo(() => toRackEntries(products, true, 18), [products]);
  const { t, locale } = useLocale();

  return (
    <section ref={ref} data-nav-theme="dark" className="relative overflow-hidden bg-stage pb-14 pt-28 text-white md:pt-32">
      {/* Spotlight + floor */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[-20%] h-[90%] w-[120%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,.10)_0%,rgba(255,255,255,0)_60%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/60 to-transparent" />
      <motion.p
        aria-hidden
        style={{ y: wordY }}
        className="display pointer-events-none absolute inset-x-0 top-[22%] select-none text-center text-[min(24vw,360px)] text-white/[0.035]"
      >
        KRAMA
      </motion.p>

      <motion.div style={{ opacity: fade }} className="relative mx-auto flex max-w-[1440px] flex-col gap-6 px-5 sm:px-8 md:flex-row md:items-end md:justify-between">
        <div>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="eyebrow text-white/50">
            {t('home.hero.eyebrow')}
          </motion.p>
          {/* Khmer runs wider than Latin and has no italic, so it gets a wider measure, a smaller top size and upright emphasis. */}
          <h1
            className={cn(
              'mt-4 font-semibold leading-[0.95] tracking-[-0.045em]',
              locale === 'km' ? 'max-w-[16ch] text-[clamp(34px,5.4vw,76px)]' : 'max-w-[13ch] text-[clamp(40px,6.4vw,92px)]',
            )}
          >
            <SplitText text={t('home.hero.title1')} delay={0.15} />{' '}
            <SplitText
              text={t('home.hero.title2')}
              delay={0.45}
              className={cn('text-[#d9cfb9]', locale === 'km' ? 'font-medium' : 'font-serif font-normal italic tracking-[-0.02em]')}
            />
          </h1>
        </div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7, duration: 0.8, ease: [0.16, 1, 0.3, 1] }} className="max-w-sm">
          <p className="text-[15px] leading-relaxed text-white/60">
            {t('home.hero.body')}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink href="/shop" variant="light">
              {t('home.hero.shopEverything')} <ArrowRight className="h-4 w-4" />
            </ButtonLink>
            <ButtonLink href="#fitting-room" variant="ghost" className="text-white hover:bg-white/10">
              {t('home.fittingRoom')} <ArrowDown className="h-4 w-4" />
            </ButtonLink>
          </div>
        </motion.div>
      </motion.div>

      <div className="relative mt-10 md:mt-14">
        <Rack entries={entries} />
      </div>
    </section>
  );
}
