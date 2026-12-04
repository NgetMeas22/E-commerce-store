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
import { useLocale } from './LocaleProvider';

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

class StockError extends Error {}

type BagContext = Bag & {
  ready: boolean;
  count: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  bump: number;
  pending: Set<string>;
  add: (variantId: string, quantity?: number, opts?: AddOptions) => Promise<boolean>;
  update: (item: BagItem, quantity: number) => Promise<void>;
  remove: (item: BagItem, opts?: { silent?: boolean }) => Promise<void>;
  /** Swap a line to another size/colour of the same product, keeping its quantity (as much as the stock allows). */
  change: (item: BagItem, variantId: string) => Promise<void>;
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

/** The bag button to fly into: the visible one, or the navbar's while it slides back in (see Navbar). */
function bagTarget(): DOMRect | null {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-bag-target]'));
  let parked: DOMRect | null = null;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.top < window.innerHeight && r.bottom > 0) return r;
    parked ??= r;
  }
  // The navbar hides 96px up while scrolling down; it is revealed for the flight, so aim where it lands.
  return parked && parked.bottom <= 0 ? new DOMRect(parked.x, parked.y + 96, parked.width, parked.height) : parked;
}

export function BagProvider({ children }: { children: React.ReactNode }) {
  const { user, ready: authReady } = useAuth();
  const { t } = useLocale();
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

  const launch = useCallback((from: DOMRect | undefined, art?: string, color?: string, image?: string) => {
    if (!from || !from.width || !art || !color) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    window.dispatchEvent(new Event('krama:bag-flight'));
    const to = bagTarget();
    if (!to) return;
    const id = ++flightId.current;
    setFlights((f) => [...f, { id, from, to, art, color, image }]);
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
      // Measured now: by the time the API answers, a close-up may have closed or the page scrolled.
      const fromRect = opts.from?.getBoundingClientRect();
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
            if (!resolved) throw new ApiError(404, t('noLongerAvailable'), 'UNAVAILABLE');
            if (resolved && resolved.quantity > resolved.variant.stock) {
              throw new StockError(resolved.variant.stock === 0 ? t('sizeSoldOut') : t('onlyLeft', { count: resolved.variant.stock }));
            }
            writeLocal(next);
            setBag(r);
          }
          launch(fromRect, opts.art, opts.color, opts.image);
          setBump((b) => b + 1);
          if (!opts.silent) {
            toast.success(opts.productName ? t('addedNamedToBag', { name: opts.productName }) : t('addedToBag'), {
              icon: opts.art && opts.color ? <ToastThumb art={opts.art} color={opts.color} image={opts.image} /> : undefined,
              action: { label: t('viewBag'), onClick: () => setOpen(true) },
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
    [user, launch, router, t],
  );

  const update = useCallback<BagContext['update']>(
    async (item, quantity) => {
      await withPending(item.id, async () => {
        try {
          if (user) {
            setBag(await api<Bag>(`/cart/items/${item.id}`, { method: 'PATCH', body: { quantity } }));
          } else {
            if (quantity > item.variant.stock) throw new StockError(t('onlyLeft', { count: item.variant.stock }));
            const next = readLocal().map((l) => (l.variantId === item.variant.id ? { ...l, quantity } : l));
            writeLocal(next);
            setBag(await api<Bag>('/cart/resolve', { method: 'POST', body: { items: next } }));
          }
        } catch (e) {
          toast.error(errorMessage(e));
        }
      });
    },
    [user, t],
  );

  const remove = useCallback<BagContext['remove']>(
    async (item, opts = {}) => {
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
        if (!opts.silent) toast(t('removedFromBag', { name: item.product.name }), {
          description: `${item.variant.color} · ${item.variant.size}`,
          action: { label: t('undo'), onClick: () => void add(item.variant.id, item.quantity, { silent: true }) },
        });
      } catch (e) {
        toast.error(errorMessage(e));
        reload();
      }
    },
    [user, reload, add, t],
  );

  const change = useCallback<BagContext['change']>(
    async (item, variantId) => {
      const target = item.product.variants.find((v) => v.id === variantId);
      if (!target || target.id === item.variant.id) return;
      if (target.stock <= 0) {
        toast.error(t('sizeSoldOut'));
        return;
      }
      const quantity = Math.max(1, Math.min(item.quantity, target.stock, 10));
      await withPending(item.id, async () => {
        try {
          if (user) {
            // Add the new option first, so a failure never loses the line.
            const added = await api<Bag>('/cart/items', { method: 'POST', body: { variantId, quantity } });
            const old = added.items.find((i) => i.variant.id === item.variant.id);
            setBag(old ? await api<Bag>(`/cart/items/${old.id}`, { method: 'DELETE' }) : added);
          } else {
            const lines = readLocal().filter((l) => l.variantId !== item.variant.id);
            const existing = lines.find((l) => l.variantId === variantId);
            const next = existing
              ? lines.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(10, target.stock, l.quantity + quantity) } : l))
              : [...lines, { variantId, quantity }];
            writeLocal(next);
            setBag(await api<Bag>('/cart/resolve', { method: 'POST', body: { items: next } }));
          }
          toast.success(t('cart.changed', { name: item.product.name, color: target.color, size: target.size }));
        } catch (e) {
          toast.error(errorMessage(e));
          reload();
        }
      });
    },
    [user, reload, t],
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
      change,
      reload,
      clearLocal,
      guestLines: readLocal,
      hasVariant: (id) => bag.items.some((i) => i.variant.id === id),
      hasProduct: (id) => bag.items.some((i) => i.product.id === id),
    }),
    [bag, ready, open, bump, pending, add, update, remove, change, reload, clearLocal],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <FlightLayer flights={flights} onDone={(id) => setFlights((f) => f.filter((x) => x.id !== id))} />
    </Ctx.Provider>
  );
}

/** Tiny product picture for the "added to your bag" toast. */
function ToastThumb({ art, color, image }: { art: string; color: string; image?: string }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-paper-deep p-0.5">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- tiny thumbnail already cached by the product grid
        <img src={uploadThumb(image)} alt="" className="h-full w-full object-contain" />
      ) : (
        <ProductArt kind={art} color={color} shadow={false} />
      )}
    </span>
  );
}

const easeInOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** Points along a curved flight (quadratic Bézier), eased so it lifts off gently and dives into the bag. */
function flightPath(sx: number, sy: number, ex: number, ey: number, steps = 12) {
  const cx = sx + (ex - sx) * 0.25;
  const cy = Math.min(sy, ey) - Math.max(140, Math.abs(ex - sx) * 0.18);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = easeInOutCubic(i / steps);
    xs.push((1 - t) * (1 - t) * sx + 2 * (1 - t) * t * cx + t * t * ex);
    ys.push((1 - t) * (1 - t) * sy + 2 * (1 - t) * t * cy + t * t * ey);
  }
  return { xs, ys, times: xs.map((_, i) => i / steps) };
}

const FLIGHT_SECONDS = 0.8;

/** Product art that arcs from where it was added into the bag button, with a short trail and a launch burst. */
function FlightLayer({ flights, onDone }: { flights: Flight[]; onDone: (id: number) => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[90]">
      <AnimatePresence>
        {flights.map((f) => {
          const size = Math.max(64, Math.min(f.from.width, f.from.height, 200));
          const startX = f.from.left + f.from.width / 2 - size / 2;
          const startY = f.from.top + f.from.height / 2 - size / 2;
          const endX = f.to.left + f.to.width / 2 - size / 2;
          const endY = f.to.top + f.to.height / 2 - size / 2;
          const { xs, ys, times } = flightPath(startX, startY, endX, endY);
          // Swells a touch as it lifts off, then shrinks into the bag.
          const scale = times.map((u) => (u < 0.18 ? 1 + u * 0.5 : 1.09 - (u - 0.18) * (0.95 / 0.82)));
          const art = f.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- tiny, short-lived clone; already cached at this size
            <img src={uploadThumb(f.image)} alt="" className="h-full w-full object-contain" />
          ) : (
            <ProductArt kind={f.art} color={f.color} shadow={false} />
          );
          return (
            <motion.div key={f.id} className="absolute inset-0" exit={{ opacity: 0 }}>
              {/* Launch burst where it left */}
              <motion.span
                className="absolute rounded-full border-2 border-sage/70"
                style={{ left: f.from.left + f.from.width / 2 - 30, top: f.from.top + f.from.height / 2 - 30, width: 60, height: 60 }}
                initial={{ scale: 0.4, opacity: 0.9 }}
                animate={{ scale: 2.6, opacity: 0 }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
              />
              {/* Trail: two fading copies a beat behind */}
              {[0.07, 0.035].map((lag, k) => (
                <motion.div
                  key={lag}
                  className="absolute left-0 top-0"
                  style={{ width: size, height: size }}
                  initial={{ x: startX, y: startY, opacity: 0 }}
                  animate={{ x: xs, y: ys, scale: scale.map((v) => v * 0.92), opacity: times.map((u) => (u < 0.1 || u > 0.92 ? 0 : 0.14 + k * 0.1)) }}
                  transition={{ duration: FLIGHT_SECONDS, ease: 'linear', times, delay: lag }}
                >
                  <div className="h-full w-full blur-[1.5px]">{art}</div>
                </motion.div>
              ))}
              <motion.div
                className="absolute left-0 top-0"
                style={{ width: size, height: size, transformPerspective: 600 }}
                initial={{ x: startX, y: startY, scale: 1, opacity: 1, rotate: 0 }}
                animate={{
                  x: xs,
                  y: ys,
                  scale,
                  rotate: times.map((u) => Math.sin(u * Math.PI) * -14 + u * 10),
                  rotateY: times.map((u) => u * 180),
                  opacity: times.map((u) => (u > 0.9 ? 0.5 : 1)),
                }}
                transition={{ duration: FLIGHT_SECONDS, ease: 'linear', times }}
                onAnimationComplete={() => onDone(f.id)}
              >
                <div className="h-full w-full drop-shadow-[0_18px_22px_rgba(30,26,20,.35)]">{art}</div>
              </motion.div>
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


