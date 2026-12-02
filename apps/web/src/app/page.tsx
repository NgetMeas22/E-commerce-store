import Link from 'next/link';
import { ArrowRight, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { getCategories, getProducts } from '@/lib/server-api';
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
  const [{ products }, categories] = await Promise.all([getProducts({ limit: '60', sort: 'featured' }), getCategories()]);
  const rackProducts = products.filter((p) => ['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat'].includes(p.art));
  const newest = [...products].filter((p) => p.isNew).slice(0, 4);
  const tabs = categories.map((c) => ({ slug: c.slug, name: c.name }));

  return (
    <>
      <HomeHero products={rackProducts} />
      <Marquee items={['Free shipping over $150', '30-day free returns', 'Organic & recycled fabrics', 'Secure checkout', 'Repairs for life on outerwear']} />

      <div id="fitting-room" className="scroll-mt-0">
        <FittingRoom products={products} tabs={tabs} />
      </div>

      <TryTheLook products={products} />

      <ShoeStage products={products} />

      <section className="mx-auto max-w-[1440px] px-5 pt-24 sm:px-8 md:pt-32">
        <div className="mb-8 flex items-end justify-between gap-6">
          <h2 className="text-[clamp(32px,4.4vw,60px)] font-semibold leading-none tracking-[-0.045em]">
            <SplitText text="Shop by category" />
          </h2>
          <Link href="/shop" className="group hidden items-center gap-2 text-[14px] font-medium md:flex">
            View all products <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
          </Link>
        </div>
        <CategoryGrid categories={categories} products={products} />
      </section>

      <Editorial products={products.filter((p) => ['coat', 'sneaker', 'watch'].includes(p.art))} />

      <section className="mx-auto max-w-[1440px] px-5 sm:px-8">
        <div className="mb-8 flex items-end justify-between gap-6">
          <div>
            <p className="eyebrow text-stone">Just landed</p>
            <h2 className="mt-2 text-[clamp(32px,4.4vw,60px)] font-semibold leading-none tracking-[-0.045em]">
              <SplitText text="New arrivals" />
            </h2>
          </div>
          <Link href="/shop?new=true" className="group flex items-center gap-2 text-[14px] font-medium">
            See all <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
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
          { icon: Truck, title: 'Free shipping over $150', body: 'Flat $8 under that. Tracked delivery on every order.' },
          { icon: RotateCcw, title: '30-day returns', body: 'Changed your mind? Send it back, unworn, within 30 days.' },
          { icon: ShieldCheck, title: 'Secure checkout', body: 'Guest checkout in under a minute. Card details are never stored.' },
        ].map((v, i) => (
          <Reveal key={v.title} delay={i * 0.08} className="rounded-[var(--radius-panel)] bg-white/60 p-7">
            <v.icon className="h-6 w-6" />
            <h3 className="mt-6 text-lg font-semibold tracking-tight">{v.title}</h3>
            <p className="mt-1.5 text-[14px] text-stone">{v.body}</p>
          </Reveal>
        ))}
      </section>
    </>
  );
}
