'use client';

import Link from 'next/link';
import { Heart } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWishlist } from '@/components/providers/WishlistProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductCard, ProductCardSkeleton } from '@/components/product/ProductCard';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, SplitText } from '@/components/ui/Misc';
import { rich } from '@/components/account/rich';

export default function WishlistPage() {
  const wishlist = useWishlist();
  const { user } = useAuth();
  const t = useT();
  const count = wishlist.products.length;
  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-28 sm:px-8 md:pt-32">
      <p className="eyebrow text-stone">{t(count === 1 ? 'account.savedPiecesOne' : 'account.savedPieces', { count })}</p>
      <h1 className="mt-2 text-[clamp(36px,6vw,76px)] font-semibold leading-none tracking-[-0.05em]">
        <SplitText text={t('wishlist')} />
      </h1>
      {!user && count > 0 && (
        <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="mt-4 text-[14px] text-stone">
          {rich(t('account.wishlistDevice'), {
            signIn: (
              <Link href="/login?next=/wishlist" className="font-medium text-ink underline underline-offset-2">
                {t('signIn')}
              </Link>
            ),
          })}
        </motion.p>
      )}
      {!wishlist.ready ? (
        <div className="mt-10 grid grid-cols-2 gap-x-3 gap-y-10 md:grid-cols-4 md:gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      ) : count === 0 ? (
        <EmptyState
          icon={<Heart className="h-8 w-8" />}
          title={t('account.wishlistEmptyTitle')}
          body={t('account.wishlistEmptyBody')}
          action={<ButtonLink href="/shop">{t('account.findSomething')}</ButtonLink>}
        />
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
