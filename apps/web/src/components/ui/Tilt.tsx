'use client';

import { useRef } from 'react';
import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform, type HTMLMotionProps } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Pointer-tracked 3D tilt: the surface leans towards the cursor and a soft light sheen follows it.
 * Mouse only (touch scrolls normally) and off when the visitor prefers reduced motion.
 */
export function Tilt({
  children,
  className,
  max = 7,
  lift = 0,
  sheen = true,
  sheenClassName,
  ...rest
}: {
  children: React.ReactNode;
  /** Maximum lean in degrees. */
  max?: number;
  /** Extra Z lift (px) while hovered. */
  lift?: number;
  sheen?: boolean;
  sheenClassName?: string;
} & Omit<HTMLMotionProps<'div'>, 'children'>) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const hover = useMotionValue(0);
  const spring = { stiffness: 220, damping: 22, mass: 0.6 };
  const rx = useSpring(useTransform(py, [0, 1], [max, -max]), spring);
  const ry = useSpring(useTransform(px, [0, 1], [-max, max]), spring);
  const z = useSpring(useTransform(hover, [0, 1], [0, lift]), spring);
  const glowX = useTransform(px, (v) => `${v * 100}%`);
  const glowY = useTransform(py, (v) => `${v * 100}%`);
  const glowOpacity = useSpring(hover, { stiffness: 200, damping: 30 });
  const glow = useMotionTemplate`radial-gradient(420px circle at ${glowX} ${glowY}, rgba(255,255,255,.38), rgba(255,255,255,0) 55%)`;

  if (reduce) {
    return (
      <motion.div className={className} {...rest}>
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      ref={ref}
      className={cn('relative [transform-style:preserve-3d]', className)}
      style={{ rotateX: rx, rotateY: ry, z, transformPerspective: 900 }}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        px.set((e.clientX - r.left) / r.width);
        py.set((e.clientY - r.top) / r.height);
        hover.set(1);
      }}
      onPointerLeave={() => {
        px.set(0.5);
        py.set(0.5);
        hover.set(0);
      }}
      {...rest}
    >
      {children}
      {sheen && (
        <motion.span
          aria-hidden
          className={cn('pointer-events-none absolute inset-0 z-[5] rounded-[inherit] mix-blend-soft-light', sheenClassName)}
          style={{ background: glow, opacity: glowOpacity }}
        />
      )}
    </motion.div>
  );
}
