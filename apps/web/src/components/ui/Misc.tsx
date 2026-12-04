'use client';

import { useEffect, useRef } from 'react';
import { animate, motion, useInView, useMotionValue, useTransform, type HTMLMotionProps } from 'motion/react';
import { Star } from 'lucide-react';
import { cn, formatPrice } from '@/lib/utils';
import { useLocale, useT } from '@/components/providers/LocaleProvider';

export function Price({ cents, compareAt, className, dark }: { cents: number; compareAt?: number | null; className?: string; dark?: boolean }) {
  const t = useT();
  return (
    <span className={cn('inline-flex items-baseline gap-2 tabular-nums', className)}>
      <span className={cn(compareAt && 'text-danger')}>{formatPrice(cents, { compact: true })}</span>
      {compareAt ? (
        <>
          <span className={cn('text-[0.85em] line-through', dark ? 'text-white/40' : 'text-stone')}>{formatPrice(compareAt, { compact: true })}</span>
          <span className="sr-only">{t('shop.salePrice')}</span>
        </>
      ) : null}
    </span>
  );
}

export function Rating({ value, count, className }: { value: number; count?: number; className?: string }) {
  const t = useT();
  return (
    <span className={cn('inline-flex items-center gap-1 text-[12px] text-stone', className)} aria-label={t('shop.rated', { value: value.toFixed(1) })}>
      <Star className="h-3.5 w-3.5 fill-ink text-ink" />
      <span className="font-medium text-ink">{value.toFixed(1)}</span>
      {count !== undefined && <span>({count})</span>}
    </span>
  );
}

export function Badge({ children, tone = 'light', className }: { children: React.ReactNode; tone?: 'light' | 'dark' | 'sale' | 'sage' | 'warn'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold tracking-wide',
        tone === 'light' && 'bg-white/80 text-ink backdrop-blur',
        tone === 'dark' && 'bg-ink text-paper',
        tone === 'sale' && 'bg-danger text-white',
        tone === 'sage' && 'bg-sage text-white',
        tone === 'warn' && 'bg-amber-100 text-amber-800',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Fades + rises into view once. Stagger children by passing `delay`. */
export function Reveal({ children, delay = 0, y = 28, className, ...rest }: { delay?: number; y?: number } & HTMLMotionProps<'div'>) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      transition={{ duration: 0.9, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/**
 * Splits a heading into words that slide up from a mask. Khmer (spaces between phrases, marks stacked above and
 * below the line) gets a taller mask, pulled back with negative margins so the line spacing is unchanged.
 */
export function SplitText({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });
  const km = useLocale().locale === 'km';
  return (
    <span ref={ref} className={cn('inline-block', className)} aria-label={text}>
      {text.split(' ').map((word, i) => (
        <span key={i} className={cn('inline-block overflow-hidden align-bottom', km ? '-my-[0.2em] py-[0.2em]' : 'pb-[0.08em]')} aria-hidden>
          <motion.span
            className="inline-block"
            initial={{ y: km ? '135%' : '105%' }}
            animate={inView ? { y: 0 } : undefined}
            transition={{ duration: 0.9, delay: delay + i * 0.06, ease: [0.16, 1, 0.3, 1] }}
          >
            {word}
            {i < text.split(' ').length - 1 ? ' ' : ''}
          </motion.span>
        </span>
      ))}
    </span>
  );
}

/** Number that rolls to its new value (bag totals, stats). */
export function AnimatedNumber({ value, format = (n) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    const controls = animate(mv, value, { duration: 0.6, ease: [0.16, 1, 0.3, 1] });
    return () => controls.stop();
  }, [mv, value]);
  return <motion.span className={cn('tabular-nums', className)}>{text}</motion.span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-2xl', className)} />;
}

export function EmptyState({ icon, title, body, action }: { icon?: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto flex max-w-md flex-col items-center px-6 py-20 text-center"
    >
      {icon && <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-white/70 text-ink shadow-[var(--shadow-glass)]">{icon}</div>}
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {body && <p className="mt-2 text-[15px] text-stone">{body}</p>}
      {action && <div className="mt-8">{action}</div>}
    </motion.div>
  );
}
