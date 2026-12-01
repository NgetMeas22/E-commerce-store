import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { getProduct, NotFoundError } from '@/lib/server-api';
import { ProductDetail } from '@/components/product/ProductDetail';

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  try {
    return await getProduct(slug);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { product } = await load(slug);
  return { title: product.name, description: product.description };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const { product, related } = await load(slug);
  return (
    <Suspense>
      <ProductDetail product={product} related={related} />
    </Suspense>
  );
}
