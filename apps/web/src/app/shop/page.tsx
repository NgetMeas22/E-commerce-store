import type { Metadata } from 'next';
import { getCategories, getFacets, getProducts } from '@/lib/server-api';
import { toApiQuery } from '@/lib/shop-query';
import { ShopView } from '@/components/shop/ShopView';
import { ProductRoom } from '@/components/room/ProductRoom';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const sp = await searchParams;
  return { title: sp.q ? `Search: ${sp.q}` : 'Shop all' };
}

export default async function ShopPage({ searchParams }: Props) {
  const sp = await searchParams;
  const query = toApiQuery(sp);
  const [{ products, pagination }, categories, facets] = await Promise.all([getProducts(query), getCategories(), getFacets({ q: query.q })]);
  const q = query.q;
  // Shop all opens with the 3D showroom (a piece from every category), only on the unfiltered first page.
  const showRoom = Object.keys(sp).length === 0;
  const room = showRoom ? (await getProducts({ limit: '60', sort: 'featured' })).products : [];
  return (
    <>
    {showRoom && room.length > 2 && <ProductRoom products={room} title="The Showroom" mixed className="pt-16" />}
    <ShopView
      title={q ? `Results for “${q}”` : sp.new === 'true' ? 'New arrivals' : sp.sale === 'true' ? 'On sale' : 'Shop all'}
      subtitle={q ? null : 'Everything at KRAMA — clothes, shoes, bags, watches and the small things that finish an outfit.'}
      categories={categories}
      products={products}
      pagination={pagination}
      facets={facets}
    />
    </>
  );
}
