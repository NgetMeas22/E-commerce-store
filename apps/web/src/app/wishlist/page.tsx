'use client';

import { Heart } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { ProductCard } from '@/components/product/ProductCard';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, SplitText } from '@/components/ui/Misc';
import { ProductCardSkeleton } from '@/components/product/ProductCard';
import { pluralize } from '@/lib/utils';
import Link from 'next/link';

export default function WishlistPage() {
  const wishlist = useWishlist();
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-28 sm:px-8 md:pt-32">
      <p className="eyebrow text-stone">{pluralize(wishlist.products.length, 'saved piece')}</p>
      <h1 className="mt-2 text-[clamp(40px,6vw,76px)] font-semibold leading-none tracking-[-0.05em]">
        <SplitText text="Wishlist" />
      </h1>
      {!user && wishlist.products.length > 0 && (
        <p className="mt-4 text-[14px] text-stone">
          Saved on this device.{' '}
          <Link href="/login?next=/wishlist" className="font-medium text-ink underline underline-offset-2">
            Sign in
          </Link>{' '}
          to keep your wishlist everywhere.
        </p>
      )}
      {!wishlist.ready ? (
        <div className="mt-10 grid grid-cols-2 gap-5 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      ) : wishlist.products.length === 0 ? (
        <EmptyState icon={<Heart className="h-8 w-8" />} title="No saved pieces yet" body="Tap the heart on anything you like and it will wait for you here." action={<ButtonLink href="/shop">Find something</ButtonLink>} />
      ) : (
        <motion.div layout className="mt-10 grid grid-cols-2 gap-x-3 gap-y-10 md:grid-cols-3 md:gap-x-5 xl:grid-cols-4">
          <AnimatePresence mode="popLayout">
            {wishlist.products.map((p, i) => (
              <motion.div key={p.id} layout exit={{ opacity: 0, scale: 0.85 }}>
                <ProductCard product={p} index={i} priority />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
    </div>
  );
}
