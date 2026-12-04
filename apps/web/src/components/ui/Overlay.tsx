'use client';

import { useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useScrollLock } from '@/components/providers/UIProvider';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/components/providers/LocaleProvider';

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
}

/** Side sheet (bag, filters). Slides on a spring; backdrop blurs the page. */
export function Drawer({
  open,
  onClose,
  side = 'right',
  title,
  children,
  footer,
  className,
}: {
  open: boolean;
  onClose: () => void;
  side?: 'right' | 'left';
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  const mounted = useMounted();
  const t = useT();
  useScrollLock(open);
  useEscape(open, onClose);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
          <motion.div
            className="absolute inset-0 bg-ink/25 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            data-lenis-prevent
            className={cn(
              'absolute top-2 bottom-2 flex w-[min(460px,calc(100vw-16px))] flex-col overflow-hidden rounded-[28px] bg-paper/95 shadow-[var(--shadow-lift)] backdrop-blur-2xl',
              side === 'right' ? 'right-2' : 'left-2',
              className,
            )}
            initial={{ x: side === 'right' ? '105%' : '-105%' }}
            animate={{ x: 0 }}
            exit={{ x: side === 'right' ? '105%' : '-105%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 36 }}
          >
            <header className="flex items-center justify-between px-6 pb-3 pt-5">
              <div className="text-lg font-semibold tracking-tight">{title}</div>
              <button onClick={onClose} aria-label={t('close')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-black/5 active:scale-90">
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6">{children}</div>
            {footer && <footer className="border-t border-ink/5 px-6 pb-6 pt-4">{footer}</footer>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * Full-screen stage (Rack spotlight): no card, the content owns the whole viewport.
 * Locks page scroll, closes on Escape, and moves focus into the stage while open.
 */
export function Stage({ open, onClose, children, className, label }: { open: boolean; onClose: () => void; children: React.ReactNode; className?: string; label: string }) {
  const mounted = useMounted();
  useScrollLock(open);
  useEscape(open, onClose);
  // Stable callback: runs once when the stage mounts (an inline arrow would steal focus on every render).
  const focusOnMount = useCallback((el: HTMLDivElement | null) => el?.focus({ preventScroll: true }), []);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          data-lenis-prevent
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          ref={focusOnMount}
          className={cn('fixed inset-0 z-[85] overflow-hidden outline-none', className)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.3 } }}
          transition={{ duration: 0.35 }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function Modal({
  open,
  onClose,
  children,
  className,
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  label: string;
}) {
  const mounted = useMounted();
  const t = useT();
  useScrollLock(open);
  useEscape(open, onClose);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={label}>
          <motion.div className="absolute inset-0 bg-ink/40 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            data-lenis-prevent
            className={cn('relative max-h-[calc(100dvh-24px)] w-full overflow-y-auto rounded-[28px] bg-paper shadow-[var(--shadow-lift)]', className)}
            initial={{ opacity: 0, scale: 0.94, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            <button onClick={onClose} aria-label={t('close')} className="glass absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full active:scale-90">
              <X className="h-5 w-5" />
            </button>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
