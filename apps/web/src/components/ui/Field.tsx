'use client';

import { forwardRef, useId } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string; trailing?: React.ReactNode };

/** Input with a floating label and animated inline error. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, error, hint, trailing, className, id, ...rest }, ref) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={cn('w-full', className)}>
      <div
        className={cn(
          'group relative rounded-2xl border bg-white/70 transition-[border-color,box-shadow] duration-200 focus-within:border-ink/50 focus-within:shadow-[0_0_0_4px_rgba(18,18,18,0.06)]',
          error ? 'border-danger/60' : 'border-ink/10 hover:border-ink/25',
        )}
      >
        <input
          ref={ref}
          id={inputId}
          // Chrome on iPhone adds __gcruniqueid to fields before React hydrates.
          suppressHydrationWarning
          placeholder=" "
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${inputId}-err` : hint ? `${inputId}-hint` : undefined}
          className="peer h-14 w-full rounded-2xl bg-transparent px-4 pb-1.5 pt-5 text-[15px] text-ink outline-none placeholder:text-transparent"
          {...rest}
        />
        <label
          htmlFor={inputId}
          className="pointer-events-none absolute left-4 top-1/2 origin-left -translate-y-1/2 text-[15px] text-stone transition-all duration-200 ease-[var(--ease-out-expo)] peer-focus:top-[15px] peer-focus:text-[11px] peer-[:not(:placeholder-shown)]:top-[15px] peer-[:not(:placeholder-shown)]:text-[11px]"
        >
          {label}
        </label>
        {trailing && <div className="absolute right-2 top-1/2 -translate-y-1/2">{trailing}</div>}
      </div>
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p
            key="err"
            id={`${inputId}-err`}
            role="alert"
            initial={{ opacity: 0, height: 0, y: -4 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0 }}
            className="px-4 pt-1.5 text-[12px] text-danger"
          >
            {error}
          </motion.p>
        ) : hint ? (
          <p id={`${inputId}-hint`} className="px-4 pt-1.5 text-[12px] text-stone">
            {hint}
          </p>
        ) : null}
      </AnimatePresence>
    </div>
  );
});

export const SelectField = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string }>(
  function SelectField({ label, error, className, children, id, ...rest }, ref) {
    const autoId = useId();
    const selectId = id ?? autoId;
    return (
      <div className={cn('w-full', className)}>
        <div className={cn('relative rounded-2xl border bg-white/70', error ? 'border-danger/60' : 'border-ink/10 hover:border-ink/25')}>
          <label htmlFor={selectId} className="pointer-events-none absolute left-4 top-[15px] text-[11px] text-stone">
            {label}
          </label>
          <select
            ref={ref}
            id={selectId}
            suppressHydrationWarning
            className="h-14 w-full appearance-none rounded-2xl bg-transparent px-4 pb-1.5 pt-5 text-[15px] text-ink outline-none"
            {...rest}
          >
            {children}
          </select>
          <svg className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
        {error && <p className="px-4 pt-1.5 text-[12px] text-danger">{error}</p>}
      </div>
    );
  },
);
