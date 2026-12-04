'use client';

import { motion } from 'motion/react';
import { Check, ShieldAlert } from 'lucide-react';
import type { TranslationKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useT } from '@/components/providers/LocaleProvider';

const STEPS: TranslationKey[] = ['account.tfaStepInstall', 'account.tfaStepScan', 'account.tfaStepCode'];

/**
 * Why a super admin is asked for two-step verification, plus the three steps. Shown in the account banner
 * and on the security page (`?setup=2fa`, where the proxy and admin layout send them until it's on).
 * `done` is how many steps are finished, so the current one is highlighted.
 */
export function TwoFactorRequired({ done = 0, children, className }: { done?: number; children?: React.ReactNode; className?: string }) {
  const t = useT();
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      role="note"
      className={cn('rounded-[var(--radius-card)] bg-ink p-5 text-paper sm:p-6', className)}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10">
          <ShieldAlert className="h-5 w-5 text-tag" />
        </span>
        <div className="min-w-0">
          <p className="text-[16px] font-semibold leading-snug">{t('account.tfaRequiredTitle')}</p>
          <p className="mt-1 text-[14px] leading-relaxed text-paper/70">
            {t('account.tfaRequiredWhy')} {t('account.tfaRequiredTime')}
          </p>
        </div>
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-3">
        {STEPS.map((key, i) => {
          const complete = i < done;
          const current = i === done;
          return (
            <motion.li
              key={key}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.08, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              aria-current={current ? 'step' : undefined}
              className={cn('flex items-start gap-3 rounded-2xl bg-white/[0.06] p-3 text-[13px] leading-snug transition-shadow', current && 'ring-1 ring-white/30')}
            >
              <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold', complete ? 'bg-sage text-white' : 'bg-paper text-ink')}>
                {complete ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn('pt-0.5', complete && 'text-paper/60')}>{t(key)}</span>
            </motion.li>
          );
        })}
      </ol>
      {children}
    </motion.div>
  );
}
