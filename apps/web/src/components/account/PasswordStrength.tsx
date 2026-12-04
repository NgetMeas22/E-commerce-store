'use client';

import { motion } from 'motion/react';
import { PASSWORD_MIN, passwordStrength } from '@/lib/password';
import { cn } from '@/lib/utils';
import { useT } from '@/components/providers/LocaleProvider';

const TONES = ['bg-danger', 'bg-danger', 'bg-amber-500', 'bg-sage', 'bg-sage-deep'];

/** Four-segment meter under a new-password field. */
export function PasswordStrength({ password, email, name, className }: { password: string; email?: string; name?: string; className?: string }) {
  const t = useT();
  if (!password) return <p className={cn('px-1 text-[12px] text-stone', className)}>{t('account.pwHint', { min: PASSWORD_MIN })}</p>;
  const s = passwordStrength(password, { email, name }, t);
  return (
    <div className={cn('px-1', className)} aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10">
            <motion.span
              className={cn('block h-full rounded-full', TONES[s.score])}
              initial={false}
              animate={{ width: s.score >= i ? '100%' : '0%' }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            />
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-[12px]">
        <span className={cn('font-semibold', s.score <= 1 ? 'text-danger' : s.score === 2 ? 'text-amber-700' : 'text-sage-deep')}>{s.label}</span>
        {s.problem && <span className="text-stone"> · {s.problem}</span>}
      </p>
    </div>
  );
}
