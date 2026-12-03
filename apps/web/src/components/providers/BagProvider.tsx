'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Bag, BagItem } from '@/lib/types';
import { ProductArt } from '@/components/product/ProductArt';
import { uploadThumb } from '@/lib/media';
import { useAuth } from './AuthProvider';

const STORAGE_KEY = 'krama.bag.v1';
/** Bags saved before the rename are moved over once. */
const LEGACY_KEY = 'rail.bag.v1';
type GuestLine = { variantId: string; quantity: number };

const EMPTY: Bag = {
  items: [],
  totals: { subtotalCents: 0, shippingCents: 0, taxCents: 0, totalCents: 0, freeShippingThresholdCents: 15000 },
};

type Flight = { id: number; from: DOMRect; to: DOMRect; art: string; color: string; image?: string };

type AddOptions = { from?: Element | null; art?: string; color?: string; image?: string; silent?: boolean; productName?: string };

type BagContext = Bag & {
  ready: boolean;
  count: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  bump: number;
  pending: Set<string>;
  add: (variantId: string, quantity?: number, opts?: AddOptions) => Promise<boolean>;
  update: (item: BagItem, quantity: number) => Promise<void>;
  remove: (item: BagItem) => Promise<void>;
  reload: () => Promise<void>;
  clearLocal: () => void;
  /** Lines for guest checkout */
  guestLines: () => GuestLine[];
  hasVariant: (variantId: string) => boolean;
  hasProduct: (productId: string) => boolean;
};

const Ctx = createContext<BagContext | null>(null);

const readLocal = (): GuestLine[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((l) => l && typeof l.variantId === 'string' && l.quantity > 0) : [];
  } catch {
    return [];
  }
};
const writeLocal = (lines: GuestLine[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* storage unavailable (private mode) – bag still works for this session */
  }
};

function visibleBagTarget(): DOMRect | null {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-bag-target]'));
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.top < window.innerHeight && r.bottom > 0) return r;
  }
  return null;
}

export function BagProvider({ children }: { children: React.ReactNode }) {
  const { user, ready: authReady } = useAuth();
  const [bag, setBag] = useState<Bag>(EMPTY);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [bump, setBump] = useState(0);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const router = useRouter();
  const [flights, setFlights] = useState<Flight[]>([]);
  const flightId = useRef(0);
  const lastUser = useRef<string | null | undefined>(undefined);

  const resolveGuest = useCallback(async () => {
    const lines = readLocal();
    if (!lines.length) return setBag(EMPTY);
    const r = await api<Bag>('/cart/resolve', { method: 'POST', body: { items: lines } });
    setBag(r);
  }, []);

  const reload = useCallback(async () => {
    try {
      if (user) setBag(await api<Bag>('/cart'));
      else await resolveGuest();
    } catch {
      /* keep last known bag */
    }
  }, [user, resolveGuest]);

  // Load on auth change; merge guest bag into account on sign-in.
  useEffect(() => {
    if (!authReady) return;
    const uid = user?.id ?? null;
    if (lastUser.current === uid) return;
    lastUser.current = uid;
    (async () => {
      try {
        if (uid) {
          const local = readLocal();
          if (local.length) {
            setBag(await api<Bag>('/cart/merge', { method: 'POST', body: { items: local } }));
            writeLocal([]);
          } else {
            setBag(await api<Bag>('/cart'));
          }
        } else {
          await resolveGuest();
        }
      } catch {
        setBag(EMPTY);
      } finally {
        setReady(true);
      }
    })();
  }, [authReady, user, resolveGuest]);

  const launch = useCallback((from: Element | null | undefined, art?: string, color?: string, image?: string) => {
    if (!from || !art || !color) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = visibleBagTarget();
    if (!to) return;
    const id = ++flightId.current;
    setFlights((f) => [...f, { id, from: from.getBoundingClientRect(), to, art, color, image }]);
  }, []);

  const withPending = async <T,>(key: string, fn: () => Promise<T>) => {
    setPending((s) => new Set(s).add(key));
    try {
      return await fn();
    } finally {
      setPending((s) => {
        const n = new Set(s);
        n.delete(key);
        return n;
      });
    }
  };

  const add = useCallback<BagContext['add']>(
    async (variantId, quantity = 1, opts = {}) => {
      return withPending(variantId, async () => {
        try {
          if (user) {
            setBag(await api<Bag>('/cart/items', { method: 'POST', body: { variantId, quantity } }));
          } else {
            const lines = readLocal();
            const existing = lines.find((l) => l.variantId === variantId);
            const next = existing
              ? lines.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(10, l.quantity + quantity) } : l))
              : [...lines, { variantId, quantity }];
            const r = await api<Bag>('/cart/resolve', { method: 'POST', body: { items: next } });
            const resolved = r.items.find((i) => i.variant.id === variantId);
            // Removed or archived since the page loaded: the API drops it from the bag.
            if (!resolved) throw new ApiError(404, 'This item is no longer available. The page has been refreshed.', 'UNAVAILABLE');
            if (resolved && resolved.quantity > resolved.variant.stock) {
              throw new Error(resolved.variant.stock === 0 ? 'This size is sold out' : `Only ${resolved.variant.stock} left in stock`);
            }
            writeLocal(next);
            setBag(r);
          }
          launch(opts.from, opts.art, opts.color, opts.image);
          setBump((b) => b + 1);
          if (!opts.silent) {
            toast.success(opts.productName ? `${opts.productName} added to your bag` : 'Added to your bag', {
              action: { label: 'View bag', onClick: () => setOpen(true) },
            });
          }
          return true;
        } catch (e) {
          toast.error(errorMessage(e));
          // The page was showing a product that's gone: reload its data so it disappears.
          if (e instanceof ApiError && e.code === 'UNAVAILABLE') router.refresh();
          return false;
        }
      });
    },
    [user, launch, router],
  );

  const update = useCallback<BagContext['update']>(
    async (item, quantity) => {
      await withPending(item.id, async () => {
        try {
          if (user) {
            setBag(await api<Bag>(`/cart/items/${item.id}`, { method: 'PATCH', body: { quantity } }));
          } else {
            if (quantity > item.variant.stock) throw new Error(`Only ${item.variant.stock} left in stock`);
            const next = readLocal().map((l) => (l.variantId === item.variant.id ? { ...l, quantity } : l));
            writeLocal(next);
            setBag(await api<Bag>('/cart/resolve', { method: 'POST', body: { items: next } }));
          }
        } catch (e) {
          toast.error(errorMessage(e));
        }
      });
    },
    [user],
  );

  const remove = useCallback<BagContext['remove']>(
    async (item) => {
      // Optimistic: drop the line immediately so the exit animation runs.
      setBag((b) => ({ ...b, items: b.items.filter((i) => i.id !== item.id) }));
      try {
        if (user) {
          setBag(await api<Bag>(`/cart/items/${item.id}`, { method: 'DELETE' }));
        } else {
          const next = readLocal().filter((l) => l.variantId !== item.variant.id);
          writeLocal(next);
          setBag(next.length ? await api<Bag>('/cart/resolve', { method: 'POST', body: { items: next } }) : EMPTY);
        }
        toast(`Removed ${item.product.name} from your bag`, {
          description: `${item.variant.color} · ${item.variant.size}`,
          action: { label: 'Undo', onClick: () => void add(item.variant.id, item.quantity, { silent: true }) },
        });
      } catch (e) {
        toast.error(errorMessage(e));
        reload();
      }
    },
    [user, reload, add],
  );

  const clearLocal = useCallback(() => {
    writeLocal([]);
    setBag(EMPTY);
  }, []);

  const value = useMemo<BagContext>(
    () => ({
      ...bag,
      ready,
      count: bag.items.reduce((s, i) => s + i.quantity, 0),
      open,
      setOpen,
      bump,
      pending,
      add,
      update,
      remove,
      reload,
      clearLocal,
      guestLines: readLocal,
      hasVariant: (id) => bag.items.some((i) => i.variant.id === id),
      hasProduct: (id) => bag.items.some((i) => i.product.id === id),
    }),
    [bag, ready, open, bump, pending, add, update, remove, reload, clearLocal],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <FlightLayer flights={flights} onDone={(id) => setFlights((f) => f.filter((x) => x.id !== id))} />
    </Ctx.Provider>
  );
}

/** Product art that arcs from where it was added into the bag button. */
function FlightLayer({ flights, onDone }: { flights: Flight[]; onDone: (id: number) => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[90]">
      <AnimatePresence>
        {flights.map((f) => {
          const size = Math.min(f.from.width, f.from.height, 220);
          const startX = f.from.left + f.from.width / 2 - size / 2;
          const startY = f.from.top + f.from.height / 2 - size / 2;
          const endX = f.to.left + f.to.width / 2 - size / 2;
          const endY = f.to.top + f.to.height / 2 - size / 2;
          return (
            <motion.div
              key={f.id}
              className="absolute left-0 top-0"
              style={{ width: size, height: size }}
              initial={{ x: startX, y: startY, scale: 1, opacity: 1, rotate: 0 }}
              animate={{
                x: [startX, startX + (endX - startX) * 0.35, endX],
                y: [startY, Math.min(startY, endY) - 120, endY],
                scale: [1, 0.7, 0.08],
                rotate: [0, -8, 12],
                opacity: [1, 1, 0.4],
              }}
              transition={{ duration: 0.85, ease: [0.45, 0, 0.2, 1], times: [0, 0.45, 1] }}
              onAnimationComplete={() => onDone(f.id)}
            >
              {f.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- tiny, short-lived clone; already cached at this size
                <img src={uploadThumb(f.image)} alt="" className="h-full w-full rounded-2xl object-cover shadow-xl" />
              ) : (
                <ProductArt kind={f.art} color={f.color} shadow={false} />
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

export function useBag() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useBag must be used inside <BagProvider>');
  return ctx;
}


