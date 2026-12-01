'use client';

import { useCallback, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { PRICE_RANGES, SORTS } from '@/lib/shop-constants';

export { PRICE_RANGES, SORTS };

/** URL is the single source of truth for shop state: shareable, back-button friendly. */
export function useShopParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const list = (k: string) => (params.get(k) ?? '').split(',').filter(Boolean);

  const update = useCallback(
    (patch: Record<string, string | string[] | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        const value = Array.isArray(v) ? v.join(',') : v;
        if (value) next.set(k, value);
        else next.delete(k);
      }
      if (!('show' in patch)) next.delete('show');
      const qs = next.toString();
      startTransition(() => router.push(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false }));
    },
    [params, pathname, router],
  );

  const toggleIn = (k: string, value: string) => {
    const cur = list(k);
    update({ [k]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] });
  };

  return {
    params,
    pending,
    update,
    toggleIn,
    sizes: list('sizes'),
    colors: list('colors'),
    price: params.get('price') ?? '',
    sort: params.get('sort') ?? 'featured',
    q: params.get('q') ?? '',
    view: params.get('view') === 'rack' ? 'rack' : 'grid',
    isNew: params.get('new') === 'true',
    sale: params.get('sale') === 'true',
  };
}
