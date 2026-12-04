import Link from 'next/link';
import { ArrowRight, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { getCategories, getLooks, getProducts } from '@/lib/server-api';
import { getT } from '@/lib/i18n-server';
import { categoryName } from '@/lib/i18n';
import { HomeHero } from '@/components/home/HomeHero';
import { Marquee } from '@/components/home/Marquee';
import { CategoryGrid } from '@/components/home/CategoryGrid';
import { Editorial } from '@/components/home/Editorial';
import { FittingRoom } from '@/components/fitting/FittingRoom';
import { TryTheLook } from '@/components/looks/TryTheLook';
import { ShoeStage } from '@/components/shoes/ShoeStage';
import { ProductCard } from '@/components/product/ProductCard';
import { Reveal, SplitText } from '@/components/ui/Misc';

// Rendered per request (data is still cached for 30s) so builds don't need the API running.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [{ products }, categories, looks, { t }] = await Promise.all([
    getProducts({ limit: '60', sort: 'featured' }),
    getCategories(),
    getLooks(),
    getT(),
  ]);
  const rackProducts = products.filter((p) => ['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat'].includes(p.art));
  const newest = [...products].filter((p) => p.isNew).slice(0, 4);
  const tabs = categories.map((c) => ({ slug: c.slug, name: categoryName(t, c.slug, c.name) }));

  return (
    <>
      <HomeHero products={rackProducts} />
      <Marquee items={[t('home.freeShippingOver'), t('home.freeReturns'), t('home.fabrics'), t('home.secureCheckout'), t('home.repairs')]} />

      <div id="fitting-room" className="scroll-mt-0">
        <FittingRoom products={products} tabs={tabs} />
      </div>

      <TryTheLook products={products} looks={looks} />

      <ShoeStage products={products} />

      <section className="mx-auto max-w-[1440px] px-5 pt-24 sm:px-8 md:pt-32">
        <div className="mb-8 flex items-end justify-between gap-6">
          <h2 className="text-[clamp(32px,4.4vw,60px)] font-semibold leading-none tracking-[-0.045em]">
            <SplitText text={t('home.shopByCategory')} />
          </h2>
          <Link href="/shop" className="group hidden shrink-0 items-center gap-2 text-[14px] font-medium md:flex">
            {t('home.viewAllProducts')} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
          </Link>
        </div>
        <CategoryGrid categories={categories} products={products} />
      </section>

      <Editorial products={products.filter((p) => ['coat', 'sneaker', 'watch'].includes(p.art))} />

      <section className="mx-auto max-w-[1440px] px-5 sm:px-8">
        <div className="mb-8 flex items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="eyebrow text-stone">{t('home.justLanded')}</p>
            <h2 className="mt-2 text-[clamp(32px,4.4vw,60px)] font-semibold leading-none tracking-[-0.045em]">
              <SplitText text={t('shop.newArrivals')} />
            </h2>
          </div>
          <Link href="/shop?new=true" className="group flex shrink-0 items-center gap-2 py-2 text-[14px] font-medium">
            {t('seeAll')} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-10 md:gap-x-5 lg:grid-cols-4">
          {newest.map((p, i) => (
            <ProductCard key={p.id} product={p} index={i} />
          ))}
        </div>
      </section>

      <section className="mx-auto mt-24 grid max-w-[1440px] gap-3 px-5 sm:px-8 md:grid-cols-3">
        {[
          { icon: Truck, title: t('home.freeShippingOver'), body: t('home.perk.shippingBody') },
          { icon: RotateCcw, title: t('shop.returns'), body: t('home.perk.returnsBody') },
          { icon: ShieldCheck, title: t('home.secureCheckout'), body: t('home.perk.secureBody') },
        ].map((v, i) => (
          <Reveal key={v.title} delay={i * 0.08} className="rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-7">
            <v.icon className="h-6 w-6" />
            <h3 className="mt-6 text-lg font-semibold tracking-tight">{v.title}</h3>
            <p className="mt-1.5 text-[14px] text-stone">{v.body}</p>
          </Reveal>
        ))}
      </section>
    </>
  );
}
