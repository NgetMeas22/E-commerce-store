'use client';

import { useState } from 'react';
import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { Move3d } from 'lucide-react';
import { ProductArt, type ArtKind } from '@/components/product/ProductArt';
import { cn } from '@/lib/utils';

/**
 * One styled outfit cluster: % of the stage for the centre, width as % of the stage, depth in px
 * (negative = further away) and a resting roll. Kept close together so it reads as one collection.
 */
type Piece = { art: ArtKind; color: string; x: number; y: number; w: number; z: number; r: number };
const PIECES: Piece[] = [
  { art: 'cap', color: '#D8C7A6', x: 47, y: 13, w: 13, z: -420, r: -6 },
  { art: 'sunglasses', color: '#2A2522', x: 66, y: 17, w: 12, z: -560, r: 8 },
  { art: 'coat', color: '#C9A37D', x: 38, y: 34, w: 27, z: 40, r: -6 },
  { art: 'tee', color: '#F0EEE8', x: 62, y: 31, w: 21, z: -170, r: 7 },
  { art: 'watch', color: '#7D8C6E', x: 22, y: 42, w: 9, z: -380, r: -12 },
  { art: 'tote', color: '#DDD3BC', x: 77, y: 47, w: 14, z: -60, r: 10 },
  { art: 'jeans', color: '#284477', x: 56, y: 55, w: 15, z: 110, r: 3 },
  { art: 'trousers', color: '#393B3F', x: 33, y: 58, w: 14, z: -240, r: -5 },
  { art: 'runner', color: '#F2F0E9', x: 45, y: 72, w: 22, z: 170, r: -5 },
  { art: 'boot', color: '#232426', x: 67, y: 71, w: 18, z: -130, r: 6 },
];

/**
 * The sign-in visual: a small collection floating in real 3D (CSS perspective, each piece at its own depth).
 * The scene tilts with the pointer, a soft spotlight follows it, far pieces fall out of focus, and a hovered
 * piece drifts forward into focus. Same motion language as the product rooms on the home page.
 */
export function AuthShowroom({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const sx = useSpring(nx, { stiffness: 60, damping: 18 });
  const sy = useSpring(ny, { stiffness: 60, damping: 18 });
  const rotateY = useTransform(sx, (v) => v * 9);
  const rotateX = useTransform(sy, (v) => v * -6);
  const lightX = useTransform(sx, (v) => `${50 + v * 38}%`);
  const lightY = useTransform(sy, (v) => `${42 + v * 30}%`);
  const light = useMotionTemplate`radial-gradient(520px circle at ${lightX} ${lightY}, rgba(255,255,255,.13), rgba(255,255,255,0) 62%)`;

  return (
    <div
      className={cn('relative h-full w-full [perspective:1300px]', className)}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        nx.set(((e.clientX - r.left) / r.width) * 2 - 1);
        ny.set(((e.clientY - r.top) / r.height) * 2 - 1);
      }}
      onPointerLeave={() => {
        nx.set(0);
        ny.set(0);
      }}
    >
      {!reduce && <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: light }} />}
      {/* Floor line the collection stands over */}
      <div aria-hidden className="absolute inset-x-[16%] top-[84%] h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      <motion.div className="absolute inset-0 [transform-style:preserve-3d]" style={{ rotateX, rotateY }}>
        {PIECES.map((p, i) => (
          <FloatingPiece key={p.art} piece={p} index={i} hovered={hover === i} reduce={!!reduce} onHover={(on) => setHover(on ? i : null)} />
        ))}
      </motion.div>
    </div>
  );
}

function FloatingPiece({ piece: p, index, hovered, reduce, onHover }: { piece: Piece; index: number; hovered: boolean; reduce: boolean; onHover: (on: boolean) => void }) {
  const blur = p.z < 0 ? Math.min(4.5, -p.z / 130) : 0;
  // Stagger only the first entrance; hovering in and out afterwards responds immediately.
  const [entered, setEntered] = useState(false);
  const delay = entered ? 0 : 0.15 + index * 0.06;
  return (
    <motion.div
      className="absolute"
      style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, x: '-50%', y: '-50%', zIndex: hovered ? 40 : Math.round(30 + p.z / 30) }}
      initial={{ opacity: 0, z: p.z - 500, rotate: p.r - 12, scale: 0.9, filter: 'blur(10px) brightness(1)' }}
      animate={{
        opacity: p.z < -500 && !hovered ? 0.7 : 1,
        z: hovered ? p.z + 160 : p.z,
        rotate: hovered ? p.r * 0.3 : p.r,
        scale: hovered ? 1.1 : 1,
        filter: `blur(${hovered ? 0 : blur}px) brightness(${hovered ? 1.12 : 1})`,
      }}
      transition={{ type: 'spring', stiffness: 80, damping: 16, delay, opacity: { duration: 0.6, delay } }}
      onAnimationComplete={() => setEntered(true)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(true)}
      onPointerLeave={() => onHover(false)}
    >
      {/* Idle float: each piece bobs and turns in depth on its own rhythm */}
      <motion.div
        className="[transform-style:preserve-3d]"
        animate={reduce ? undefined : { y: [0, -8 - (index % 3) * 3, 0], rotateY: [-10, 10, -10] }}
        transition={{
          y: { duration: 3.4 + (index % 4) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 },
          rotateY: { duration: 6 + (index % 3), repeat: Infinity, ease: 'easeInOut', delay: index * 0.45 },
        }}
      >
        <div className={cn('transition-[filter] duration-500', hovered ? 'drop-shadow-[0_30px_26px_rgba(0,0,0,.7)]' : 'drop-shadow-[0_20px_22px_rgba(0,0,0,.55)]')}>
          <ProductArt kind={p.art} color={p.color} shadow={false} />
        </div>
      </motion.div>
      {/* Contact shadow below */}
      <motion.span
        aria-hidden
        className="pointer-events-none absolute left-[18%] right-[18%] top-full block aspect-[6/1] rounded-[50%] bg-[radial-gradient(closest-side,rgba(0,0,0,.55),rgba(0,0,0,0))]"
        animate={reduce ? undefined : { opacity: [0.7, 0.4, 0.7], scaleX: [1, 0.8, 1] }}
        transition={{ duration: 3.4 + (index % 4) * 0.7, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 }}
      />
    </motion.div>
  );
}

/** Phones and tablets: a light, three-piece version above the form so the screen isn't just a form. */
export function AuthShowroomMini({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const pieces: Piece[] = [
    { art: 'tee', color: '#F0EEE8', x: 24, y: 50, w: 26, z: -80, r: -8 },
    { art: 'runner', color: '#232426', x: 52, y: 58, w: 30, z: 60, r: 4 },
    { art: 'tote', color: '#C9A37D', x: 79, y: 48, w: 20, z: -160, r: 10 },
  ];
  return (
    <div aria-hidden className={cn('relative [perspective:900px]', className)}>
      {pieces.map((p, i) => (
        <motion.div
          key={p.art}
          className="absolute"
          style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, x: '-50%', y: '-50%' }}
          initial={{ opacity: 0, z: p.z - 300, rotate: p.r - 10, filter: 'blur(6px)' }}
          animate={{ opacity: 1, z: p.z, rotate: p.r, filter: `blur(${p.z < -100 ? 1.2 : 0}px)` }}
          transition={{ type: 'spring', stiffness: 80, damping: 16, delay: 0.1 + i * 0.08 }}
        >
          <motion.div
            animate={reduce ? undefined : { y: [0, -6, 0], rotateY: [-12, 12, -12] }}
            transition={{ y: { duration: 3.2 + i * 0.6, repeat: Infinity, ease: 'easeInOut' }, rotateY: { duration: 6 + i, repeat: Infinity, ease: 'easeInOut' } }}
            className="drop-shadow-[0_14px_14px_rgba(30,26,20,.22)]"
          >
            <ProductArt kind={p.art} color={p.color} shadow={false} />
          </motion.div>
        </motion.div>
      ))}
    </div>
  );
}
