'use client';

import { useRef } from 'react';
import { motion, useScroll, useTransform, type MotionValue } from 'motion/react';
import type { ProductListItem } from '@/lib/types';
import { FloatingProduct } from '@/components/product/ProductMedia';
import { ButtonLink } from '@/components/ui/Button';
import { useLocale } from '@/components/providers/LocaleProvider';
import { cn } from '@/lib/utils';

/** Scroll-linked statement: words light up as you read, garments drift at different depths. */
export function Editorial({ products }: { products: ProductListItem[] }) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const { t, locale } = useLocale();
  // Khmer separates phrases (not words) with spaces, so it lights up phrase by phrase.
  const words = t('home.editorial.statement').split(' ');
  const depth = [
    { y: useTransform(scrollYProgress, [0, 1], [120, -160]), r: useTransform(scrollYProgress, [0, 1], [-10, 6]), cls: 'left-[2%] top-[8%] w-[22%] md:w-[15%]' },
    { y: useTransform(scrollYProgress, [0, 1], [60, -60]), r: useTransform(scrollYProgress, [0, 1], [8, -4]), cls: 'right-[4%] top-[2%] w-[26%] md:w-[17%]' },
    { y: useTransform(scrollYProgress, [0, 1], [200, -260]), r: useTransform(scrollYProgress, [0, 1], [4, -10]), cls: 'right-[18%] bottom-[-4%] w-[20%] md:w-[12%]' },
  ];

  return (
    <section ref={ref} className="relative overflow-hidden py-28 md:py-40">
      {products.slice(0, 3).map((p, i) => (
        <motion.div key={p.id} aria-hidden style={{ y: depth[i]!.y, rotate: depth[i]!.r }} className={`pointer-events-none absolute ${depth[i]!.cls}`}>
          <FloatingProduct product={p} color={p.colors[0]?.name} hex={p.colors[0]?.hex ?? '#ccc'} sizes="(min-width: 768px) 17vw, 26vw" />
        </motion.div>
      ))}
      <div className="relative mx-auto max-w-4xl px-6 text-center">
        <p className="eyebrow text-stone">{t('home.editorial.eyebrow')}</p>
        <p
          className={cn(
            'mt-6 font-semibold',
            locale === 'km' ? 'text-[clamp(24px,3.6vw,50px)] leading-[1.5]' : 'text-[clamp(30px,4.6vw,64px)] leading-[1.04] tracking-[-0.045em]',
          )}
        >
          {words.map((w, i) => (
            <Word key={i} progress={scrollYProgress} range={[0.15 + (i / words.length) * 0.4, 0.15 + ((i + 1) / words.length) * 0.4]}>
              {w}
            </Word>
          ))}
        </p>
        <ButtonLink href="/shop?sort=rating" variant="outline" className="mt-10">
          {t('home.editorial.cta')}
        </ButtonLink>
      </div>
    </section>
  );
}

function Word({ children, progress, range }: { children: string; progress: MotionValue<number>; range: [number, number] }) {
  const opacity = useTransform(progress, range, [0.14, 1]);
  return (
    <motion.span style={{ opacity }} className="inline-block pr-[0.25em]">
      {children}
    </motion.span>
  );
}
