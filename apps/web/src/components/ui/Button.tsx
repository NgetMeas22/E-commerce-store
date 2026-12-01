'use client';

import { forwardRef } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'glass' | 'ghost' | 'outline' | 'danger' | 'light';
type Size = 'sm' | 'md' | 'lg';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-full font-medium tracking-[-0.01em] transition-[background,color,box-shadow,transform,opacity] duration-300 ease-[var(--ease-out-expo)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100';

const variants: Record<Variant, string> = {
  primary: 'bg-ink text-paper hover:bg-black shadow-[0_8px_24px_-10px_rgba(0,0,0,.55)]',
  secondary: 'bg-paper-deep text-ink hover:bg-sand',
  glass: 'glass text-ink hover:bg-white/80',
  ghost: 'text-ink hover:bg-black/5',
  outline: 'border border-ink/15 text-ink hover:border-ink/40 hover:bg-white/60',
  danger: 'bg-danger text-white hover:bg-[#a83a0c]',
  light: 'bg-paper text-ink hover:bg-white',
};

const sizes: Record<Size, string> = {
  sm: 'h-9 px-4 text-[13px]',
  md: 'h-11 px-5 text-sm',
  lg: 'h-14 px-7 text-[15px]',
};

type CommonProps = { variant?: Variant; size?: Size; loading?: boolean; className?: string; children: React.ReactNode };

export type ButtonProps = CommonProps & React.ButtonHTMLAttributes<HTMLButtonElement>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button ref={ref} className={cn(base, variants[variant], sizes[size], className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      <AnimatePresence mode="popLayout" initial={false}>
        {loading ? (
          <motion.span key="spin" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -16, opacity: 0 }} className="flex items-center gap-2">
            <Spinner />
          </motion.span>
        ) : (
          <motion.span key="label" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -16, opacity: 0 }} className="flex items-center gap-2">
            {children}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
});

export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...rest
}: CommonProps & { href: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return (
    <Link href={href} className={cn(base, variants[variant], sizes[size], className)} {...rest}>
      {children}
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn('h-4 w-4 animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export const IconButton = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: 'glass' | 'ghost' | 'dark' }>(
  function IconButton({ label, className, variant = 'ghost', children, ...rest }, ref) {
    return (
      <button
        ref={ref}
        aria-label={label}
        title={label}
        className={cn(
          'relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-[background,transform,color] duration-300 active:scale-90',
          variant === 'glass' && 'glass hover:bg-white/80',
          variant === 'ghost' && 'hover:bg-black/5',
          variant === 'dark' && 'text-white hover:bg-white/10',
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);
