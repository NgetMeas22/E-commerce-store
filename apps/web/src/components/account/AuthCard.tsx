'use client';

import { motion } from 'motion/react';

/** Centered glass card for the small account flows (forgot / reset password, verify email). */
export function AuthCard({ icon, title, intro, children }: { icon: React.ReactNode; title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 pb-24 pt-28 sm:px-5">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className="glass w-full max-w-[440px] rounded-[var(--radius-panel)] p-6 sm:p-9"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/80 shadow-[var(--shadow-glass)]">{icon}</span>
        <h1 className="mt-5 text-[30px] font-semibold leading-none tracking-[-0.045em] sm:text-[34px]">{title}</h1>
        {intro && <p className="mt-3 text-[14px] leading-relaxed text-stone">{intro}</p>}
        <div className="mt-7">{children}</div>
      </motion.div>
    </div>
  );
}
