'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Wrap a product image: when `value` (the colour) changes, the product turns a little in 3D and settles
 * on a spring, and a soft wash of the new colour ripples out behind it. Nothing moves on first render,
 * or for visitors who prefer reduced motion.
 */
export function ColorChange({
  value,
  hex,
  children,
  className,
  ripple = true,
}: {
  value: string;
  hex: string;
  children: React.ReactNode;
  className?: string;
  ripple?: boolean;
}) {
  const reduce = useReducedMotion();
  const controls = useAnimationControls();
  const first = useRef(true);
  const nextWaveId = useRef(0);
  const [waves, setWaves] = useState<{ id: number; hex: string }[]>([]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduce) return;
    void controls.start({
      rotateY: [-32, 8, 0],
      scale: [0.94, 1.02, 1],
      transition: { duration: 0.7, times: [0, 0.55, 1], ease: [0.16, 1, 0.3, 1] },
    });
    if (!ripple) return;
    const id = ++nextWaveId.current;
    setWaves((w) => [...w.slice(-2), { id, hex }]);
    const t = setTimeout(() => setWaves((w) => w.filter((x) => x.id !== id)), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className={cn('relative [perspective:1000px]', className)}>
      {waves.map((w) => (
        <motion.span
          key={w.id}
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[130%] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ background: `radial-gradient(circle, ${w.hex}66 0%, ${w.hex}22 38%, ${w.hex}00 66%)` }}
          initial={{ scale: 0.15, opacity: 1 }}
          animate={{ scale: 1.15, opacity: 0 }}
          transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
        />
      ))}
      <motion.div animate={controls} className="relative h-full w-full [transform-style:preserve-3d]">
        {children}
      </motion.div>
    </div>
  );
}
