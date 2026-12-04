import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCategories, getFacets, getProducts } from '@/lib/server-api';
import { getT } from '@/lib/i18n-server';
import { categoryName } from '@/lib/i18n';
import { toApiQuery } from '@/lib/shop-query';
import { categoryTagline } from '@/components/shop/labels';
import { ShopView } from '@/components/shop/ShopView';
import { ProductRoom } from '@/components/room/ProductRoom';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ slug }, { t }] = await Promise.all([params, getT()]);
  const cat = (await getCategories()).find((c) => c.slug === slug);
  if (!cat) return { title: t('shop.category') };
  return { title: categoryName(t, cat.slug, cat.name), description: categoryTagline(t, cat.slug, cat.tagline) ?? undefined };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ slug }, sp, { t }] = await Promise.all([params, searchParams, getT()]);
  const categories = await getCategories();
  const category = categories.find((c) => c.slug === slug);
  if (!category) notFound();
  const [{ products, pagination }, facets] = await Promise.all([getProducts(toApiQuery(sp, slug)), getFacets({ category: slug })]);
  const name = categoryName(t, category.slug, category.name);
  // Every category opens with its 3D room above the grid (only on the unfiltered first page).
  const showRoom = Object.keys(sp).length === 0;
  const room = showRoom ? (await getProducts({ category: slug, limit: '40' })).products : [];
  return (
    <>
    {showRoom && room.length > 2 && <ProductRoom products={room} title={t('shop.categoryRoom', { name })} tone={slug} className="pt-16" />}
    <ShopView
      title={name}
      subtitle={categoryTagline(t, category.slug, category.tagline)}
      activeCategory={slug}
      categories={categories}
      products={products}
      pagination={pagination}
      facets={facets}
    />
    </>
  );
}
