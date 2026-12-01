'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

/**
 * One-time intro (per browser session): the wordmark rises letter by letter, a thin line fills,
 * then the curtain lifts. An inline script in <head> adds `intro-seen` before paint so returning
 * visitors never see a flash.
 */
export function BrandLoader() {
  const [show, setShow] = useState(true);

  useEffect(() => {
    if (document.documentElement.classList.contains('intro-seen')) {
      setShow(false);
      return;
    }
    try {
      sessionStorage.setItem('krama.intro', '1');
    } catch {
      /* ignore */
    }
    const t = setTimeout(() => setShow(false), 1500);
    return () => clearTimeout(t);
  }, []);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          data-brand-loader
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-stage text-white"
          exit={{ clipPath: 'inset(0 0 100% 0)' }}
          initial={{ clipPath: 'inset(0 0 0% 0)' }}
          transition={{ duration: 0.85, ease: [0.76, 0, 0.24, 1] }}
        >
          <div className="flex overflow-hidden text-[clamp(64px,14vw,180px)] font-extrabold tracking-[-0.06em]">
            {'KRAMA'.split('').map((ch, i) => (
              <motion.span key={i} initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ delay: 0.08 + i * 0.07, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}>
                {ch}
              </motion.span>
            ))}
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5, type: 'spring', stiffness: 400, damping: 14 }} className="text-sage">
              .
            </motion.span>
          </div>
          <div className="mt-6 h-px w-40 overflow-hidden bg-white/15">
            <motion.div className="h-full bg-white" initial={{ x: '-100%' }} animate={{ x: 0 }} transition={{ duration: 1.1, ease: [0.65, 0, 0.35, 1] }} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
