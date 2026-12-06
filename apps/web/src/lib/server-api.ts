import 'server-only';
import type { ApiLook, Category, Facets, Pagination, ProductDetail, ProductListItem } from './types';

const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api';

/** Every catalogue fetch carries this tag; admin changes expire it (see app/actions/catalog.ts). */
export const CATALOG_TAG = 'catalog';

async function get<T>(path: string, revalidate = 30): Promise<T> {
  const res = await fetch(API + path, { next: { revalidate, tags: [CATALOG_TAG] } });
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

/** Every product matching the filters, fetched 60 at a time (the API's page size limit), up to `max`. */
export async function getAllProducts(params: Record<string, string | undefined>, max = 240) {
  const first = await getProducts({ ...params, limit: '60', page: '1' });
  const pages = Math.min(first.pagination.pages, Math.ceil(max / 60));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, k) => getProducts({ ...params, limit: '60', page: String(k + 2) })));
  return [first, ...rest].flatMap((r) => r.products).slice(0, max);
}

export function getFacets(params: { category?: string; q?: string }) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return get<Facets>(`/products/facets${qs ? `?${qs}` : ''}`);
}

export const getProduct = (slug: string) =>
  get<{ product: ProductDetail; related: ProductListItem[] }>(`/products/${encodeURIComponent(slug)}`);

/** Outfits built in the back office. Never breaks the home page: no outfits (or an older API) → []. */
export const getLooks = () =>
  get<{ looks: ApiLook[] }>('/looks')
    .then((r) => r.looks ?? [])
    .catch(() => [] as ApiLook[]);
