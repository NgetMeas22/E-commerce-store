import 'server-only';
import type { Category, Facets, Pagination, ProductDetail, ProductListItem } from './types';

const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api';

async function get<T>(path: string, revalidate = 30): Promise<T> {
  const res = await fetch(API + path, { next: { revalidate } });
  if (res.status === 404) throw new NotFoundError();
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return res.json() as Promise<T>;
}

export class NotFoundError extends Error {}

export const getCategories = () => get<{ categories: Category[] }>('/categories', 300).then((r) => r.categories);

export function getProducts(params: Record<string, string | undefined>) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return get<{ products: ProductListItem[]; pagination: Pagination }>(`/products${qs ? `?${qs}` : ''}`);
}

export function getFacets(params: { category?: string; q?: string }) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return get<Facets>(`/products/facets${qs ? `?${qs}` : ''}`);
}

export const getProduct = (slug: string) =>
  get<{ product: ProductDetail; related: ProductListItem[] }>(`/products/${encodeURIComponent(slug)}`);
