import type { Metadata } from 'next';
import { getLooks, getProducts } from '@/lib/server-api';
import { getT } from '@/lib/i18n-server';
import type { ProductListItem } from '@/lib/types';
import { TryTheLook } from '@/components/looks/TryTheLook';
import { fromApi, resolveLooks } from '@/components/looks/looks';
import { ProductRoom } from '@/components/room/ProductRoom';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('outfits') };
}

/**
 * Outfits have a page of their own, like each category: it opens with the 3D room (the pieces the outfits are made of,
 * floating in depth), then the outfits standing in their lineup, ready to add piece by piece or all at once.
 */
export default async function OutfitsPage() {
  const [{ t }, looks, { products }] = await Promise.all([getT(), getLooks(), getProducts({ limit: '60', sort: 'featured' })]);
  // The same outfits the lineup shows: the back office's, or the curated ones until there are any.
  const shown = looks.length ? fromApi(looks) : resolveLooks(products, t);
  const pieces = new Map<string, ProductListItem>();
  for (const look of shown) for (const p of look.pieces) pieces.set(p.product.id, p.product);
  // A room needs a few pieces to feel full; top it up with featured products when the outfits are few.
  for (const p of products) {
    if (pieces.size >= 12) break;
    if (!pieces.has(p.id)) pieces.set(p.id, p);
  }
  const room = [...pieces.values()];
  return (
    <>
      {room.length > 2 && <ProductRoom products={room} title={t('shop.categoryRoom', { name: t('outfits') })} tone="outfits" mixed className="pt-16" />}
      {/* Without the room, keep the lineup clear of the floating navbar. */}
      <div className={room.length > 2 ? undefined : 'pt-20 sm:pt-24'}>
        <TryTheLook products={products} looks={looks} />
      </div>
    </>
  );
}
