'use client';

import { AnimatePresence, motion } from 'motion/react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { useT } from '@/components/providers/LocaleProvider';

/** Heart with a small particle burst when saving. */
export function WishlistButton({ product, className, size = 'md' }: { product: { id: string; name: string }; className?: string; size?: 'md' | 'lg' }) {
  const wishlist = useWishlist();
  const t = useT();
  const saved = wishlist.has(product.id);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        wishlist.toggle(product);
      }}
      aria-pressed={saved}
      aria-label={t(saved ? 'shop.removeFromWishlistNamed' : 'shop.saveToWishlistNamed', { name: product.name })}
      className={cn(
        'relative flex items-center justify-center rounded-full bg-white/80 text-ink backdrop-blur transition hover:bg-white active:scale-90',
        size === 'md' ? 'h-9 w-9' : 'h-14 w-14 border border-ink/10',
        className,
      )}
    >
      <motion.span key={String(saved)} initial={{ scale: saved ? 0.4 : 1 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 14 }}>
        <Heart className={cn(size === 'md' ? 'h-4 w-4' : 'h-5 w-5', saved && 'fill-danger text-danger')} />
      </motion.span>
      <AnimatePresence>
        {saved && (
          <motion.span key="burst" className="pointer-events-none absolute inset-0" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.7 }}>
            {Array.from({ length: 6 }).map((_, i) => {
              const a = (i / 6) * Math.PI * 2;
              return (
                <motion.span
                  key={i}
                  className="absolute left-1/2 top-1/2 h-1.5 w-1.5 rounded-full bg-danger"
                  initial={{ x: '-50%', y: '-50%', scale: 1 }}
                  animate={{ x: `calc(-50% + ${Math.cos(a) * 20}px)`, y: `calc(-50% + ${Math.sin(a) * 20}px)`, scale: 0 }}
                  transition={{ duration: 0.55, ease: 'easeOut' }}
                />
              );
            })}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
