'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { AnimatePresence } from 'motion/react';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { useBag } from '@/components/providers/BagProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { Drawer } from '@/components/ui/Overlay';
import { ButtonLink } from '@/components/ui/Button';
import { AnimatedNumber, EmptyState } from '@/components/ui/Misc';
import { formatPrice } from '@/lib/utils';
import { BagLine, FreeShippingMeter } from './BagLine';

export function BagDrawer() {
  const bag = useBag();
  const t = useT();
  const pathname = usePathname();
  const close = () => bag.setOpen(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => bag.setOpen(false), [pathname]);

  return (
    <Drawer
      open={bag.open}
      onClose={close}
      title={
        <span className="flex items-center gap-2">
          {t('cart.yourBag')} <span className="rounded-full bg-ink px-2 py-0.5 text-[12px] text-paper">{bag.count}</span>
        </span>
      }
      footer={
        bag.items.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="text-[14px] text-stone">{t('subtotal')}</span>
              <AnimatedNumber value={bag.totals.subtotalCents} format={(n) => formatPrice(n)} className="text-xl font-semibold" />
            </div>
            <p className="text-[12px] text-stone">{t('cart.taxNote')}</p>
            <div className="grid grid-cols-2 gap-2">
              <ButtonLink href="/bag" variant="outline" size="lg" onClick={close} className="!px-3">
                {t('viewBag')}
              </ButtonLink>
              <ButtonLink href="/checkout" size="lg" onClick={close} className="!px-3">
                {t('cart.checkout')} <ArrowRight className="h-4 w-4 shrink-0" />
              </ButtonLink>
            </div>
          </div>
        )
      }
    >
      {bag.items.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-8 w-8" />}
          title={t('cart.emptyTitle')}
          body={t('cart.emptyDrawerBody')}
          action={
            <ButtonLink href="/shop" onClick={close}>
              {t('cart.startShopping')}
            </ButtonLink>
          }
        />
      ) : (
        <>
          <FreeShippingMeter subtotal={bag.totals.subtotalCents} threshold={bag.totals.freeShippingThresholdCents} />
          <ul className="mt-2">
            <AnimatePresence initial={false}>
              {bag.items.map((item) => (
                <BagLine key={item.id} item={item} onNavigate={close} />
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </Drawer>
  );
}
