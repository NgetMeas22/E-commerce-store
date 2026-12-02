'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { animate, motion, useMotionValue, type AnimationPlaybackControls } from 'motion/react';

const starters = new Set<() => void>();
/** Show the loading bar for a navigation started in code (e.g. router.push after deleting something). */
export const startRouteProgress = () => starters.forEach((start) => start());

/**
 * A thin bar across the top of the page while the next page loads. It creeps forward and slows down
 * (we can't know how long a page takes), then completes as soon as the URL changes.
 */
export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const key = `${pathname}?${search.toString()}`;
  const [visible, setVisible] = useState(false);
  const progress = useMotionValue(0);
  const running = useRef<AnimationPlaybackControls | null>(null);
  const safety = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKey = useRef(key);

  const hide = useCallback(() => {
    setVisible(false);
    progress.set(0);
  }, [progress]);

  const start = useCallback(() => {
    running.current?.stop();
    setVisible(true);
    progress.set(0.06);
    running.current = animate(progress, 0.88, { duration: 9, ease: [0.08, 0.82, 0.17, 1] });
    if (safety.current) clearTimeout(safety.current);
    safety.current = setTimeout(hide, 20_000); // never stuck on screen
  }, [progress, hide]);

  // The URL changed: the new page is here.
  useEffect(() => {
    if (key === lastKey.current) return;
    lastKey.current = key;
    if (!visible) return;
    running.current?.stop();
    if (safety.current) clearTimeout(safety.current);
    running.current = animate(progress, 1, { duration: 0.22, ease: 'easeOut', onComplete: () => setTimeout(hide, 180) });
  }, [key, visible, progress, hide]);

  useEffect(() => {
    // Capture phase: runs before next/link handles the click (and calls preventDefault).
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page or a #hash
      start();
    };
    const onPop = () => start();
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPop);
    starters.add(start);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPop);
      starters.delete(start);
    };
  }, [start]);

  if (!visible) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[200] h-[3px]">
      <motion.div className="h-full origin-left rounded-r-full bg-sage shadow-[0_0_10px_rgba(125,140,110,.7)]" style={{ scaleX: progress }} />
    </div>
  );
}
