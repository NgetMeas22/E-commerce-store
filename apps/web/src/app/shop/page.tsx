import type { Metadata } from 'next';
import { getCategories, getFacets, getProducts } from '@/lib/server-api';
import { getT } from '@/lib/i18n-server';
import { toApiQuery } from '@/lib/shop-query';
import { ShopView } from '@/components/shop/ShopView';
import { ProductRoom } from '@/components/room/ProductRoom';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const [sp, { t }] = await Promise.all([searchParams, getT()]);
  const q = Array.isArray(sp.q) ? sp.q[0] : sp.q;
  return { title: q ? t('shop.metaSearch', { q }) : t('shopAll') };
}

export default async function ShopPage({ searchParams }: Props) {
  const [sp, { t }] = await Promise.all([searchParams, getT()]);
  const query = toApiQuery(sp);
  const [{ products, pagination }, categories, facets] = await Promise.all([getProducts(query), getCategories(), getFacets({ q: query.q })]);
  const q = query.q;
  // Shop all opens with the 3D showroom (a piece from every category), only on the unfiltered first page.
  const showRoom = Object.keys(sp).length === 0;
  const room = showRoom ? (await getProducts({ limit: '60', sort: 'featured' })).products : [];
  return (
    <>
    {showRoom && room.length > 2 && <ProductRoom products={room} title={t('shop.showroom')} mixed className="pt-16" />}
    <ShopView
      title={q ? t('shop.resultsFor', { q }) : sp.new === 'true' ? t('shop.newArrivals') : sp.sale === 'true' ? t('shop.onSale') : t('shopAll')}
      subtitle={q ? null : t('shop.subtitle')}
      categories={categories}
      products={products}
      pagination={pagination}
      facets={facets}
    />
    </>
  );
}
