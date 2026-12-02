import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCategories, getFacets, getProducts } from '@/lib/server-api';
import { toApiQuery } from '@/lib/shop-query';
import { ShopView } from '@/components/shop/ShopView';
import { ProductRoom } from '@/components/room/ProductRoom';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const cat = (await getCategories()).find((c) => c.slug === slug);
  return { title: cat?.name ?? 'Category', description: cat?.tagline ?? undefined };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const categories = await getCategories();
  const category = categories.find((c) => c.slug === slug);
  if (!category) notFound();
  const [{ products, pagination }, facets] = await Promise.all([getProducts(toApiQuery(sp, slug)), getFacets({ category: slug })]);
  // Every category opens with its 3D room above the grid (only on the unfiltered first page).
  const showRoom = Object.keys(sp).length === 0;
  const room = showRoom ? (await getProducts({ category: slug, limit: '40' })).products : [];
  return (
    <>
    {showRoom && room.length > 2 && <ProductRoom products={room} title={`The ${category.name} Room`} tone={slug} className="pt-16" />}
    <ShopView
      title={category.name}
      subtitle={category.tagline}
      activeCategory={slug}
      categories={categories}
      products={products}
      pagination={pagination}
      facets={facets}
    />
    </>
  );
}
