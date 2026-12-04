'use client';

import { AnimatePresence } from 'motion/react';
import { ArrowRight, Lock, ShoppingBag } from 'lucide-react';
import { useBag } from '@/components/providers/BagProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { BagLine, FreeShippingMeter, TotalsTable } from '@/components/cart/BagLine';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, Reveal, Skeleton, SplitText } from '@/components/ui/Misc';

export default function BagPage() {
  const bag = useBag();
  const t = useT();
  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-28 sm:px-8 md:pt-32">
      <h1 className="text-[clamp(36px,6vw,76px)] font-semibold leading-none tracking-[-0.05em]">
        <SplitText text={t('cart.yourBag')} />
      </h1>
      {!bag.ready ? (
        <div className="mt-10 space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : bag.items.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-8 w-8" />}
          title={t('cart.nothingYet')}
          body={t('cart.emptyPageBody')}
          action={<ButtonLink href="/shop">{t('cart.browseShop')}</ButtonLink>}
        />
      ) : (
        <div className="mt-8 grid gap-8 sm:mt-10 lg:grid-cols-[1fr_380px] lg:gap-10">
          <div className="min-w-0">
            <p className="mb-2 text-[14px] text-stone">{t(bag.count === 1 ? 'cart.itemsOne' : 'cart.items', { count: bag.count })}</p>
            <ul className="rounded-[var(--radius-panel)] bg-white/60 px-4 sm:px-5">
              <AnimatePresence initial={false}>
                {bag.items.map((item) => (
                  <BagLine key={item.id} item={item} large />
                ))}
              </AnimatePresence>
            </ul>
          </div>
          <Reveal delay={0.1} y={20} className="lg:sticky lg:top-28 lg:self-start">
            <aside className="rounded-[var(--radius-panel)] bg-white/70 p-5 sm:p-6">
              <h2 className="text-lg font-semibold tracking-tight">{t('cart.orderSummary')}</h2>
              <div className="mt-4">
                <FreeShippingMeter subtotal={bag.totals.subtotalCents} threshold={bag.totals.freeShippingThresholdCents} />
              </div>
              <TotalsTable totals={bag.totals} className="mt-5" />
              <ButtonLink href="/checkout" size="lg" className="mt-6 w-full">
                {t('cart.checkout')} <ArrowRight className="h-4 w-4" />
              </ButtonLink>
              <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-[12px] text-stone">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" /> {t('cart.secureCheckout')}
              </p>
            </aside>
          </Reveal>
        </div>
      )}
    </div>
  );
}
