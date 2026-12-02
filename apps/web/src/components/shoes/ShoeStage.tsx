'use client';

import { useMemo } from 'react';
import type { ProductListItem } from '@/lib/types';
import { ProductRoom } from '@/components/room/ProductRoom';

const SHOE_ARTS = ['sneaker', 'runner', 'boot'];

/** The Shoe Room on the home page: the 3D product room with the shoes only. */
export function ShoeStage({ products, className }: { products: ProductListItem[]; className?: string }) {
  const shoes = useMemo(() => products.filter((p) => SHOE_ARTS.includes(p.art)), [products]);
  return <ProductRoom products={shoes} title="The Shoe Room" tone="shoes" className={className} />;
}
