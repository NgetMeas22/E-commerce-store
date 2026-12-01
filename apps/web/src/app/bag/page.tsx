'use client';

import { AnimatePresence } from 'motion/react';
import { ArrowRight, Lock, ShoppingBag } from 'lucide-react';
import { useBag } from '@/components/providers/BagProvider';
import { BagLine, FreeShippingMeter, TotalsTable } from '@/components/cart/BagLine';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, Skeleton, SplitText } from '@/components/ui/Misc';
import { pluralize } from '@/lib/utils';

export default function BagPage() {
  const bag = useBag();
  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-28 sm:px-8 md:pt-32">
      <h1 className="text-[clamp(40px,6vw,76px)] font-semibold leading-none tracking-[-0.05em]">
        <SplitText text="Your bag" />
      </h1>
      {!bag.ready ? (
        <div className="mt-10 space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : bag.items.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-8 w-8" />}
          title="Nothing here yet"
          body="Your bag is empty. Find something you love on the rack."
          action={<ButtonLink href="/shop">Browse the shop</ButtonLink>}
        />
      ) : (
        <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_380px]">
          <div>
            <p className="mb-2 text-[14px] text-stone">{pluralize(bag.count, 'item')}</p>
            <ul className="rounded-[var(--radius-panel)] bg-white/60 px-5">
              <AnimatePresence initial={false}>
                {bag.items.map((item) => (
                  <BagLine key={item.id} item={item} large />
                ))}
              </AnimatePresence>
            </ul>
          </div>
          <aside className="lg:sticky lg:top-28 lg:self-start">
            <div className="rounded-[var(--radius-panel)] bg-white/70 p-6">
              <h2 className="text-lg font-semibold tracking-tight">Order summary</h2>
              <div className="mt-4">
                <FreeShippingMeter subtotal={bag.totals.subtotalCents} threshold={bag.totals.freeShippingThresholdCents} />
              </div>
              <TotalsTable totals={bag.totals} className="mt-5" />
              <ButtonLink href="/checkout" size="lg" className="mt-6 w-full">
                Checkout <ArrowRight className="h-4 w-4" />
              </ButtonLink>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-stone">
                <Lock className="h-3 w-3" /> Secure checkout · Guest checkout available
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
