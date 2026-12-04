'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { api, errorMessage } from '@/lib/api';
import type { ProductListItem } from '@/lib/types';
import { useAuth } from './AuthProvider';
import { translator } from '@/lib/i18n';
import { useLocale } from './LocaleProvider';

const STORAGE_KEY = 'krama.wishlist.v1';
/** Wishlists saved before the rename are moved over once. */
const LEGACY_KEY = 'rail.wishlist.v1';

type WishlistContext = {
  ids: Set<string>;
  products: ProductListItem[];
  ready: boolean;
  has: (productId: string) => boolean;
  toggle: (product: Pick<ProductListItem, 'id' | 'name'>) => Promise<void>;
  /** Save without toggling off (e.g. "Save for later" from the bag). Resolves false when it couldn't be saved. */
  save: (product: Pick<ProductListItem, 'id' | 'name'>) => Promise<boolean>;
};

const Ctx = createContext<WishlistContext | null>(null);

const readLocal = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const writeLocal = (ids: string[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
};

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  // Keyed on the locale only, so `toggle` (and every consumer) stays stable across navigations.
  const { locale } = useLocale();
  const t = useMemo(() => translator(locale), [locale]);
  const { user, ready: authReady } = useAuth();
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [ready, setReady] = useState(false);
  const lastUser = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!authReady) return;
    const uid = user?.id ?? null;
    if (lastUser.current === uid) return;
    lastUser.current = uid;
    (async () => {
      try {
        if (uid) {
          const local = readLocal();
          const r = local.length
            ? await api<{ products: ProductListItem[] }>('/wishlist/merge', { method: 'POST', body: { productIds: local } })
            : await api<{ products: ProductListItem[] }>('/wishlist');
          if (local.length) writeLocal([]);
          setProducts(r.products);
        } else {
          const local = readLocal();
          setProducts(
            local.length
              ? (await api<{ products: ProductListItem[] }>('/wishlist/resolve', { method: 'POST', body: { productIds: local } })).products
              : [],
          );
        }
      } catch {
        setProducts([]);
      } finally {
        setReady(true);
      }
    })();
  }, [authReady, user]);

  const ids = useMemo(() => new Set(products.map((p) => p.id)), [products]);

  const toggle = useCallback<WishlistContext['toggle']>(
    async (product) => {
      const saved = ids.has(product.id);
      // Optimistic update for an instant heart animation.
      setProducts((list) => (saved ? list.filter((p) => p.id !== product.id) : list));
      try {
        if (user) {
          const r = saved
            ? await api<{ products: ProductListItem[] }>(`/wishlist/${product.id}`, { method: 'DELETE' })
            : await api<{ products: ProductListItem[] }>('/wishlist', { method: 'POST', body: { productId: product.id } });
          setProducts(r.products);
        } else {
          const local = readLocal();
          const next = saved ? local.filter((id) => id !== product.id) : [product.id, ...local.filter((id) => id !== product.id)];
          writeLocal(next);
          setProducts(
            next.length
              ? (await api<{ products: ProductListItem[] }>('/wishlist/resolve', { method: 'POST', body: { productIds: next } })).products
              : [],
          );
        }
        if (saved) toast(t('shop.wishlistRemoved', { name: product.name }));
        else toast.success(t('shop.wishlistSaved', { name: product.name }), { action: { label: t('shop.wishlistView'), onClick: () => router.push('/wishlist') } });
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    [ids, user, router, t],
  );

  const save = useCallback<WishlistContext['save']>(
    async (product) => {
      if (ids.has(product.id)) return true;
      try {
        if (user) {
          setProducts((await api<{ products: ProductListItem[] }>('/wishlist', { method: 'POST', body: { productId: product.id } })).products);
        } else {
          const next = [product.id, ...readLocal().filter((id) => id !== product.id)];
          writeLocal(next);
          setProducts((await api<{ products: ProductListItem[] }>('/wishlist/resolve', { method: 'POST', body: { productIds: next } })).products);
        }
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      }
    },
    [ids, user],
  );

  const value = useMemo(() => ({ ids, products, ready, has: (id: string) => ids.has(id), toggle, save }), [ids, products, ready, toggle, save]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWishlist() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useWishlist must be used inside <WishlistProvider>');
  return ctx;
}
