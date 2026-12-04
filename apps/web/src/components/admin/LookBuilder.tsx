'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, ClipboardPaste, ImagePlus, Plus, RefreshCw, Shirt, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage, uploadFiles } from '@/lib/api';
import { can, type AdminLook, type Category, type LookSlot, type ProductListItem } from '@/lib/types';
import type { ProductDraft, SimilarProduct, UploadedAsset } from '@/lib/admin-types';
import { pathForLocale } from '@/lib/i18n';
import { cn, formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { getLenis } from '@/components/providers/SmoothScroll';
import { startRouteProgress } from '@/components/layout/RouteProgress';
import { ConfirmDialog } from '@/components/admin/AdminKit';
import { AiGlow } from '@/components/admin/AiAssist';
import { Button, Spinner } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { EmptyState, Skeleton } from '@/components/ui/Misc';
import { LookFigure } from '@/components/looks/TryTheLook';
import { SLOT_DEFAULTS, SLOT_ORDER, slotForArt, slotForCategory, sortPieces, type Look, type LookPiece } from '@/components/looks/looks';
import { LookPieceCard, SLOT_LABEL, type BuilderPiece } from './LookPieceCard';
import { LookProductPicker } from './LookProductPicker';

/** AI drafts at a time: quick enough for a whole outfit, gentle on the provider's rate limits. */
const AI_CONCURRENCY = 2;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIECES = SLOT_ORDER.length;
const panel = 'rounded-[var(--radius-panel)] bg-white/60 p-4 sm:p-6';
const uid = () => Math.random().toString(36).slice(2, 10);
const parsePrice = (s: string) => Number(s.replace(/[$\s]/g, '').replace(',', '.'));
const hexOrGrey = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : '#CCCCCC');

type Source = { key: string; preview: string; status: 'uploading' | 'finding' | 'done' | 'failed'; found?: number; note?: string };
/** An AI idea for the outfit's name and one-line mood. */
type NameIdea = { name: string; mood: string };
type Errors = { look: Record<string, string>; pieces: Record<string, Record<string, string>> };
const NO_ERRORS: Errors = { look: {}, pieces: {} };

function blankPiece(): BuilderPiece {
  return {
    key: uid(), kind: 'new', slot: null, slotBy: 'auto', product: null, color: '', hex: '#1C1C1E', colorTouched: false, photo: null, alt: null,
    name: '', price: '', sizes: null, stock: '', art: null, categoryId: null, description: '', material: '', details: [],
    draft: 'off', draftToken: 0, draftError: null, priceGuide: null, similar: [],
  };
}

/** A cut-out (or a whole photo) becomes a new piece at once; the AI fills it in shortly after. */
const photoPiece = (a: UploadedAsset): BuilderPiece => ({
  ...blankPiece(),
  photo: { assetId: a.id, url: a.url, blurDataUrl: a.blurDataUrl, transparent: a.transparent },
  color: a.suggestedColor.name,
  hex: a.suggestedColor.hex,
  draft: 'waiting',
});

const colourOf = (product: ProductListItem, wanted?: string) =>
  (wanted ? product.colors.find((c) => c.name.toLowerCase() === wanted.toLowerCase()) : undefined) ?? product.colors.find((c) => c.inStock) ?? product.colors[0];

/** Pieces with a place keep it; the rest take the first free places, in list order. */
function placeSlots(pieces: BuilderPiece[]) {
  const out = new Map<string, LookSlot | null>();
  const taken = new Set<LookSlot>();
  for (const p of pieces) {
    if (!p.slot) continue;
    out.set(p.key, p.slot);
    taken.add(p.slot);
  }
  for (const p of pieces) {
    if (p.slot) continue;
    const free = SLOT_ORDER.find((s) => !taken.has(s)) ?? null;
    out.set(p.key, free);
    if (free) taken.add(free);
  }
  return out;
}

/** Smoothly bring an element into view (through Lenis when it's running). */
function reveal(el: HTMLElement | null) {
  if (!el) return;
  const lenis = getLenis();
  if (lenis) lenis.scrollTo(el, { offset: -Math.round(window.innerHeight / 4) });
  else el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/**
 * The outfit builder. One photo of the whole outfit → every piece is cut out and shown as a card at once → AI drafts
 * each one (name, kind, sizes, colour) → the owner adds prices and stock, names the outfit and saves once. The save
 * creates the outfit and all its new products together, so nothing is half-saved.
 */
export function LookBuilder({ id }: { id: string }) {
  const isNew = id === 'new';
  const router = useRouter();
  const { t, locale } = useLocale();
  const href = (path: string) => pathForLocale(path, locale);
  const pieceCount = (n: number) => (n === 1 ? t('looks.pieceCountOne') : t('looks.pieceCount', { count: n }));
  const canEdit = can(useAuth().user, 'products:write');

  const [loaded, setLoaded] = useState(isNew);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState('');
  const [mood, setMood] = useState('');
  const [active, setActive] = useState(true);
  const [pieces, setPieces] = useState<BuilderPiece[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [ai, setAi] = useState<{ enabled: boolean; cutout: boolean } | null>(null);
  const [errors, setErrors] = useState<Errors>(NO_ERRORS);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [picker, setPicker] = useState<{ open: boolean; replace?: string; query?: string }>({ open: false });
  const [hovered, setHovered] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  // AI name ideas for step 3
  const [ideas, setIdeas] = useState<NameIdea[]>([]);
  const [naming, setNaming] = useState(false);
  const [nameLang, setNameLang] = useState<'en' | 'km'>(locale);
  const [aiNamed, setAiNamed] = useState(false);
  const [nameGlow, setNameGlow] = useState(0);
  const autoNamed = useRef(false);
  const latest = useRef({ name, mood, aiNamed });
  latest.current = { name, mood, aiNamed };
  const fileInput = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const running = useRef(new Set<string>());
  const categoriesRef = useRef<Category[]>([]);
  categoriesRef.current = categories;

  /* ---------- Loading ---------- */

  useEffect(() => {
    api<{ categories: Category[] }>('/categories')
      .then((r) => setCategories(r.categories))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!canEdit) return;
    api<{ enabled: boolean; cutout?: { enabled: boolean } }>('/admin/ai/status')
      .then((r) => setAi({ enabled: r.enabled, cutout: !!r.cutout?.enabled }))
      .catch(() => setAi({ enabled: false, cutout: false }));
  }, [canEdit]);

  useEffect(() => {
    if (isNew) return;
    api<{ look: AdminLook }>(`/admin/looks/${id}`)
      .then(({ look }) => {
        setName(look.name);
        setMood(look.mood);
        setActive(look.active);
        setPieces(look.pieces.map((p) => existingPiece(p.product, p.color, p.slot)));
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else toast.error(errorMessage(e));
      })
      .finally(() => setLoaded(true));
  }, [id, isNew]);

  // Leaving with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Free the local photo previews.
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  /* ---------- Derived ---------- */

  const slots = useMemo(() => placeSlots(pieces), [pieces]);
  const conflicts = useMemo(() => {
    const first = new Set<LookSlot>();
    const out = new Set<string>();
    for (const p of pieces) {
      const s = slots.get(p.key);
      if (!s) continue;
      if (first.has(s)) out.add(p.key);
      first.add(s);
    }
    return out;
  }, [pieces, slots]);
  const categoryBySlug = useMemo(() => new Map(categories.map((c) => [c.slug, c])), [categories]);

  const slotOf = (p: BuilderPiece) => slots.get(p.key) ?? null;
  /** A new piece that shares its place with an earlier new piece is usually the other half of a pair (two shoes, two socks): its number. */
  const duplicateOf = (p: BuilderPiece) => {
    const slot = slotOf(p);
    if (!slot || p.kind !== 'new') return null;
    const i = pieces.findIndex((x) => x.key === p.key);
    const j = pieces.findIndex((x, k) => k < i && x.kind === 'new' && slotOf(x) === slot);
    return j >= 0 ? j + 1 : null;
  };
  const sizesOf = (p: BuilderPiece) => p.sizes ?? SLOT_DEFAULTS[slotOf(p) ?? 'top'].sizes;
  const artOf = (p: BuilderPiece) => p.art ?? SLOT_DEFAULTS[slotOf(p) ?? 'top'].art;
  const categoryOf = (p: BuilderPiece) => p.categoryId ?? categoryBySlug.get(SLOT_DEFAULTS[slotOf(p) ?? 'top'].category)?.id ?? categories[0]?.id ?? '';
  const priceOf = (p: BuilderPiece) => (p.kind === 'existing' && p.product ? p.product.priceCents : Math.max(0, Math.round((parsePrice(p.price) || 0) * 100)));
  const working = pieces.filter((p) => p.kind === 'new' && (p.draft === 'waiting' || p.draft === 'running')).length;
  const processing = sources.filter((s) => s.status === 'uploading' || s.status === 'finding').length;
  const total = pieces.reduce((sum, p) => sum + priceOf(p), 0);
  const usedIds = useMemo(() => new Set(pieces.flatMap((p) => (p.kind === 'existing' && p.product ? [p.product.id] : []))), [pieces]);

  /* ---------- Editing ---------- */

  const touch = () => setDirty(true);
  const clearPieceErrors = (key: string, fields: string[]) =>
    setErrors((e) => {
      const own = e.pieces[key];
      if (!own || !fields.some((f) => f in own)) return e;
      const rest = Object.fromEntries(Object.entries(own).filter(([f]) => !fields.includes(f) && f !== 'general'));
      return { ...e, pieces: { ...e.pieces, [key]: rest } };
    });
  const patchPiece = useCallback((key: string, patch: Partial<BuilderPiece> | ((p: BuilderPiece) => Partial<BuilderPiece>)) => {
    setPieces((ps) => ps.map((p) => (p.key === key ? { ...p, ...(typeof patch === 'function' ? patch(p) : patch) } : p)));
  }, []);
  const changePiece = (key: string, patch: Partial<BuilderPiece>, fields: string[] = []) => {
    patchPiece(key, patch);
    clearPieceErrors(key, fields);
    touch();
  };

  function existingPiece(product: ProductListItem & { active?: boolean }, color: string, slot: LookSlot): BuilderPiece {
    const c = colourOf(product, color);
    return { ...blankPiece(), kind: 'existing', product, color: c?.name ?? color, hex: c?.hex ?? '#CCCCCC', colorTouched: true, slot, slotBy: 'owner' };
  }

  /** An AI draft fills what the owner hasn't typed. It never sets the price or the stock. */
  const applyDraft = (p: BuilderPiece, d: ProductDraft): Partial<BuilderPiece> => {
    const categorySlug = categoriesRef.current.find((c) => c.id === d.categoryId)?.slug;
    // The AI says where it's worn (socks -> socks, jacket -> over the top); older drafts fall back to the drawing or category.
    const guess = d.slot ?? slotForArt(d.art) ?? slotForCategory(categorySlug);
    const colour = d.colors[0];
    return {
      draft: 'done',
      draftToken: Date.now(),
      draftError: null,
      name: p.name.trim() ? p.name : d.name,
      art: d.art,
      categoryId: d.categoryId ?? p.categoryId,
      description: p.description.trim() ? p.description : d.description,
      material: d.material,
      details: d.details,
      sizes: p.sizes ?? (d.sizes.length ? d.sizes : null),
      color: p.colorTouched || !colour ? p.color : colour.name,
      hex: p.colorTouched || !colour ? p.hex : colour.hex,
      alt: d.images[0]?.alt ?? p.alt,
      slot: p.slotBy === 'owner' ? p.slot : (guess ?? p.slot),
      priceGuide: d.priceGuide,
      similar: d.similar,
    };
  };

  const draftPiece = async (key: string, assetId: string, attempt = 0): Promise<void> => {
    try {
      const { draft } = await api<{ draft: ProductDraft }>('/admin/ai/product-draft', { method: 'POST', body: { assetIds: [assetId] } });
      patchPiece(key, (p) => applyDraft(p, draft));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AI_DISABLED') {
        setAi((a) => (a ? { ...a, enabled: false } : a));
        patchPiece(key, { draft: 'off' });
      } else if (attempt < 2 && e instanceof ApiError && ['AI_RATE_LIMITED', 'AI_BUSY', 'AI_FAILED'].includes(e.code ?? '')) {
        // A busy AI usually answers a few seconds later: try again by itself before asking the owner to.
        await new Promise((r) => setTimeout(r, 3500 * (attempt + 1)));
        return draftPiece(key, assetId, attempt + 1);
      } else patchPiece(key, { draft: 'failed', draftError: errorMessage(e) });
    }
  };

  // The AI queue: a couple of drafts at a time, each card shows its own progress. Without AI, the owner types the name.
  useEffect(() => {
    if (!ai) return;
    const waiting = pieces.filter((p) => p.kind === 'new' && p.draft === 'waiting' && p.photo);
    if (!waiting.length) return;
    if (!ai.enabled) {
      setPieces((ps) => ps.map((p) => (p.draft === 'waiting' ? { ...p, draft: 'off' } : p)));
      return;
    }
    for (const p of waiting) {
      if (running.current.size >= AI_CONCURRENCY) break;
      if (running.current.has(p.key)) continue;
      running.current.add(p.key);
      patchPiece(p.key, { draft: 'running' });
      void draftPiece(p.key, p.photo!.assetId).finally(() => {
        running.current.delete(p.key);
        // Wake the queue for the next piece.
        setPieces((ps) => [...ps]);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces, ai]);

  /* ---------- Photos ---------- */

  /** One photo → its pieces: every separate item as a cut-out; one item → one cut-out; no background removal → the photo. */
  const findPieces = async (a: UploadedAsset): Promise<{ items: UploadedAsset[]; note?: string }> => {
    try {
      const r = await api<{ assets: UploadedAsset[] }>(`/admin/uploads/${a.id}/split-items`, { method: 'POST' });
      return { items: r.assets };
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      if (e.code === 'ITEMS_NOT_SEPARATE') {
        try {
          const r = await api<{ asset: UploadedAsset }>(`/admin/uploads/${a.id}/cutout`, { method: 'POST', body: {} });
          return { items: [r.asset], note: t('looks.source.oneItem') };
        } catch {
          return { items: [a], note: t('looks.source.oneItem') };
        }
      }
      if (e.code === 'CUTOUT_DISABLED') return { items: [a], note: t('looks.source.noCutout') };
      if (e.code === 'CUTOUT_UNAVAILABLE') return { items: [a], note: t('looks.source.notReady') };
      throw e;
    }
  };

  const processPhoto = async (file: File) => {
    const key = uid();
    const preview = URL.createObjectURL(file);
    previews.current.push(preview);
    const patchSource = (p: Partial<Source>) => setSources((s) => s.map((x) => (x.key === key ? { ...x, ...p } : x)));
    setSources((s) => [...s, { key, preview, status: 'uploading' }]);
    try {
      const { assets } = await uploadFiles<{ assets: UploadedAsset[] }>('/admin/uploads', [file]);
      patchSource({ status: 'finding' });
      const { items, note } = await findPieces(assets[0]!);
      setPieces((ps) => [...ps, ...items.map(photoPiece)]);
      setErrors((e) => ({ ...e, look: { ...e.look, pieces: '' } }));
      touch();
      patchSource({ status: 'done', found: items.length, note });
    } catch (e) {
      patchSource({ status: 'failed', note: errorMessage(e) });
    }
  };

  const addPhotos = async (list: FileList | File[]) => {
    const files = [...list].filter((f) => {
      if (!f.type.startsWith('image/')) {
        toast.error(t('looks.notImage', { name: f.name }));
        return false;
      }
      if (f.size > MAX_BYTES) {
        toast.error(t('looks.tooLarge', { name: f.name }));
        return false;
      }
      return true;
    });
    for (const f of files) await processPhoto(f);
  };

  // Paste a photo anywhere on the page (screenshots, images copied from chat apps).
  const addRef = useRef(addPhotos);
  addRef.current = addPhotos;
  useEffect(() => {
    if (!canEdit) return;
    const onPaste = (e: ClipboardEvent) => {
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!images.length) return;
      e.preventDefault();
      void addRef.current(images);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [canEdit]);

  const pasteFromClipboard = async () => {
    try {
      const files: File[] = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((x) => x.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], `pasted-${Date.now()}-${files.length}.${type.split('/')[1]}`, { type }));
      }
      if (!files.length) toast.error(t('looks.noClipboardImage'));
      else void addPhotos(files);
    } catch {
      toast.error(t('looks.clipboardBlocked'));
    }
  };

  /* ---------- Pieces ---------- */

  const removePiece = (p: BuilderPiece) => {
    setPieces((ps) => ps.filter((x) => x.key !== p.key));
    setErrors((e) => ({ ...e, pieces: Object.fromEntries(Object.entries(e.pieces).filter(([k]) => k !== p.key)) }));
    touch();
    // An unsaved cut-out is cleaned up (the API keeps it when a product uses it).
    if (p.photo && p.kind === 'new') api(`/admin/uploads/${p.photo.assetId}`, { method: 'DELETE' }).catch(() => undefined);
  };

  const pickProduct = (product: ProductListItem & { active?: boolean }) => {
    const guess = slotForArt(product.art) ?? slotForCategory(product.category.slug);
    const replace = picker.replace;
    setPicker({ open: false });
    touch();
    if (replace) {
      patchPiece(replace, (p) => {
        const c = colourOf(product, p.color);
        return { kind: 'existing', product, color: c?.name ?? '', hex: c?.hex ?? '#CCCCCC', slot: p.slotBy === 'owner' || p.draft === 'done' ? (p.slot ?? guess) : (guess ?? p.slot) };
      });
      clearPieceErrors(replace, ['name', 'price', 'sizes', 'stock', 'color', 'description']);
      return;
    }
    const c = colourOf(product);
    setPieces((ps) => [...ps, { ...blankPiece(), kind: 'existing', product, color: c?.name ?? '', hex: c?.hex ?? '#CCCCCC', colorTouched: true, slot: guess }]);
    setErrors((e) => ({ ...e, look: { ...e.look, pieces: '' } }));
  };

  /** The AI spotted that this piece is already in the shop: use that product instead of creating a duplicate. */
  const takeSimilar = async (key: string, match: SimilarProduct) => {
    try {
      const { product } = await api<{ product: ProductListItem & { active: boolean } }>(`/admin/products/${match.id}`);
      patchPiece(key, (p) => {
        const c = colourOf(product, p.color);
        return { kind: 'existing', product, color: c?.name ?? '', hex: c?.hex ?? '#CCCCCC' };
      });
      touch();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  /* ---------- Saving ---------- */

  /** Plain-language checks shown on the exact card and field. */
  const check = (): Errors | null => {
    const look: Record<string, string> = {};
    const per: Record<string, Record<string, string>> = {};
    const add = (key: string, field: string, message: string) => ((per[key] ??= {})[field] ??= message);
    if (name.trim().length < 2) look.name = ai?.enabled ? t('looks.err.nameAi') : t('looks.err.name');
    if (pieces.length < 2) look.pieces = t('looks.err.twoPieces');
    if (pieces.length > MAX_PIECES) look.pieces = t('looks.err.tooMany', { max: MAX_PIECES });
    for (const p of pieces) {
      const slot = slotOf(p);
      if (!slot) add(p.key, 'slot', t('looks.err.noPlace'));
      else if (conflicts.has(p.key)) add(p.key, 'slot', t('looks.err.slotTaken', { slot: t(SLOT_LABEL[slot]) }));
      if (p.kind === 'existing') continue;
      if (p.name.trim().length < 2) add(p.key, 'name', t('looks.err.pieceName'));
      const price = parsePrice(p.price);
      if (!p.price.trim() || Number.isNaN(price) || price < 0) add(p.key, 'price', t('looks.err.price'));
      if (!sizesOf(p).length) add(p.key, 'sizes', t('looks.err.sizes'));
      const stock = Number(p.stock);
      if (!p.stock.trim() || !Number.isInteger(stock) || stock < 0) add(p.key, 'stock', t('looks.err.stock'));
      if (!p.color.trim()) add(p.key, 'color', t('looks.err.colour'));
    }
    return Object.keys(look).length || Object.keys(per).length ? { look, pieces: per } : null;
  };

  /** API field errors ("pieces.2.newProduct.priceCents") → the card and field they belong to. */
  const fromServer = (fields: Record<string, string>): Errors => {
    const out: Errors = { look: {}, pieces: {} };
    for (const [path, message] of Object.entries(fields)) {
      const m = /^pieces\.(\d+)\.?(.*)$/.exec(path);
      const piece = m ? pieces[Number(m[1])] : undefined;
      if (!m || !piece) {
        out.look[path === 'name' || path === 'mood' ? path : 'pieces'] = message;
        continue;
      }
      const rest = m[2]!.replace(/^newProduct\.?/, '');
      const field = /^(name|slug)/.test(rest)
        ? 'name'
        : rest.startsWith('priceCents')
          ? 'price'
          : rest.startsWith('variants')
            ? 'sizes'
            : rest.startsWith('description')
              ? 'description'
              : rest === 'slot' || rest === 'color'
                ? rest
                : 'general';
      (out.pieces[piece.key] ??= {})[field] ??= message;
    }
    return out;
  };

  const showErrors = (e: Errors) => {
    setErrors(e);
    const firstPiece = pieces.find((p) => e.pieces[p.key] && Object.keys(e.pieces[p.key]!).length);
    if (e.look.name) {
      reveal(nameRef.current);
      nameRef.current?.focus({ preventScroll: true });
    } else if (firstPiece) reveal(document.getElementById(`piece-${firstPiece.key}`));
  };

  const payload = () => ({
    name: name.trim(),
    mood: mood.trim(),
    active,
    pieces: pieces.map((p) => {
      const slot = slotOf(p)!;
      if (p.kind === 'existing' && p.product) return { productId: p.product.id, color: p.color, slot };
      const color = p.color.trim();
      const pieceName = p.name.trim();
      const description = p.description.trim().length >= 10 ? p.description.trim() : t('looks.autoDescription', { name: pieceName, look: name.trim() });
      return {
        color,
        slot,
        newProduct: {
          name: pieceName,
          description,
          priceCents: Math.round(parsePrice(p.price) * 100),
          categoryId: categoryOf(p),
          art: artOf(p),
          material: p.material.trim() || null,
          details: p.details,
          isNew: true,
          active: true,
          variants: sizesOf(p).map((size) => ({ color, colorHex: hexOrGrey(p.hex), size, stock: Number(p.stock) })),
          images: p.photo ? [{ assetId: p.photo.assetId, color, alt: p.alt }] : [],
        },
      };
    }),
  });

  const save = async () => {
    if (!canEdit || saving) return;
    if (working || processing) {
      toast.info(t('looks.stillWorking'));
      return;
    }
    const problems = check();
    if (problems) {
      showErrors(problems);
      // No name yet: let the AI offer one right away (it fills the empty field; the owner can change it).
      if (problems.look.name && !name.trim() && ai?.enabled && !naming) void suggestNames({ auto: true });
      toast.error(Object.values(problems.look)[0] ?? t('looks.fixPieces'));
      return;
    }
    setSaving(true);
    setErrors(NO_ERRORS);
    try {
      const path = isNew ? '/admin/looks' : `/admin/looks/${id}`;
      const r = await api<{ look: AdminLook; created: { id: string }[] }>(path, { method: isNew ? 'POST' : 'PATCH', body: payload() });
      setDirty(false);
      toast.success(r.created.length ? t('looks.savedWithProducts', { count: r.created.length }) : t('looks.saved'), {
        action: r.look.live ? { label: t('looks.viewInStore'), onClick: () => window.open(href('/outfits'), '_blank') } : undefined,
      });
      if (isNew) {
        startRouteProgress();
        router.push(href('/admin/looks'));
      } else {
        // New products are now ordinary catalogue products: a second save must not create them again.
        setPieces(r.look.pieces.map((p) => existingPiece(p.product, p.color, p.slot)));
        setActive(r.look.active);
      }
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) showErrors(fromServer(e.fields));
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api(`/admin/looks/${id}`, { method: 'DELETE' });
      setDirty(false);
      toast.success(t('looks.deleted'));
      startRouteProgress();
      router.push(href('/admin/looks'));
    } catch (e) {
      toast.error(errorMessage(e));
      setDeleting(false);
    }
  };

  /* ---------- AI name ideas ---------- */

  /** What the AI needs to know about each piece (named pieces only). */
  const namingPieces = () =>
    pieces
      .flatMap((p) => {
        const slot = slotOf(p);
        const existing = p.kind === 'existing' && p.product ? p.product : null;
        const pieceName = (existing ? existing.name : p.name).trim();
        if (!slot || pieceName.length < 2) return [];
        const category = existing ? existing.category.slug : categories.find((c) => c.id === categoryOf(p))?.slug;
        return [{ name: pieceName.slice(0, 80), color: p.color.trim().slice(0, 40), slot, ...(category ? { category } : {}) }];
      })
      .slice(0, MAX_PIECES);

  /** Put an idea in the name (and mood) fields. Picked by the owner: both fields; filled automatically: the mood only when it's free. */
  const applyIdea = (idea: NameIdea, auto = false) => {
    setName(idea.name.slice(0, 80));
    if (!auto || !latest.current.mood.trim() || latest.current.aiNamed) setMood(idea.mood.slice(0, 160));
    setAiNamed(true);
    setNameGlow(Date.now());
    setErrors((x) => ({ ...x, look: { ...x.look, name: '' } }));
    touch();
  };

  const suggestNames = async (opts: { auto?: boolean; lang?: 'en' | 'km' } = {}) => {
    const list = namingPieces();
    if (!list.length) {
      if (!opts.auto) toast.info(t('looks.ai.needPieces'));
      return;
    }
    setNaming(true);
    try {
      const own = latest.current.aiNamed ? '' : latest.current.name.trim();
      const r = await api<{ suggestions: NameIdea[] }>('/admin/ai/look-name', {
        method: 'POST',
        body: { pieces: list, language: opts.lang ?? nameLang, current: own || undefined, lookId: isNew ? undefined : id },
      });
      setIdeas(r.suggestions);
      // Nothing typed (or only an earlier AI name): use the first idea straight away, one step less. The others stay to pick from.
      const first = r.suggestions[0];
      if (first && (!latest.current.name.trim() || latest.current.aiNamed)) applyIdea(first, true);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AI_DISABLED') setAi((a) => (a ? { ...a, enabled: false } : a));
      else if (!opts.auto) toast.error(errorMessage(e));
    } finally {
      setNaming(false);
    }
  };

  const changeNameLang = (lang: 'en' | 'km') => {
    if (lang === nameLang) return;
    setNameLang(lang);
    if (ideas.length || latest.current.aiNamed) void suggestNames({ lang });
  };

  // A new outfit gets name ideas by itself once its pieces are ready and nobody has typed a name.
  useEffect(() => {
    if (!isNew || !canEdit || !ai?.enabled || autoNamed.current) return;
    if (pieces.length < 2 || working > 0 || processing > 0 || name.trim()) return;
    if (!namingPieces().length) return;
    autoNamed.current = true;
    void suggestNames({ auto: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, canEdit, ai, pieces, working, processing, name]);

  /* ---------- Preview ---------- */

  const preview: Look = useMemo(() => {
    const out: LookPiece[] = [];
    for (const p of pieces) {
      const slot = slots.get(p.key);
      if (!slot) continue;
      if (p.kind === 'existing' && p.product) {
        out.push({ slot, product: p.product, color: p.color, hex: p.hex });
        continue;
      }
      const product: ProductListItem = {
        id: p.key, slug: '', name: p.name || t('looks.piece'), priceCents: 0, compareAtCents: null,
        art: p.art ?? SLOT_DEFAULTS[slot].art, isNew: true, featured: false, rating: 0, ratingCount: 0, category: { slug: '', name: '' },
        colors: [{ name: p.color, hex: p.hex, inStock: true }], sizes: [], inStock: true, variants: [],
        images: p.photo ? [{ id: p.photo.assetId, url: p.photo.url, alt: null, color: null, width: null, height: null, blurDataUrl: p.photo.blurDataUrl, transparent: p.photo.transparent, assetId: p.photo.assetId }] : [],
      };
      out.push({ slot, product, color: p.color, hex: p.hex });
    }
    return { id: 'preview', name, mood, pieces: sortPieces(out) };
  }, [pieces, slots, name, mood, t]);
  const figureId = (p: BuilderPiece) => (p.kind === 'existing' && p.product ? p.product.id : p.key);
  const hoveredPiece = pieces.find((p) => p.key === hovered);
  const highlight = hoveredPiece ? preview.pieces.findIndex((x) => x.product.id === figureId(hoveredPiece)) : -1;

  if (!loaded) return <Skeleton className="h-[640px]" />;
  if (missing) {
    return (
      <EmptyState
        icon={<Shirt className="h-7 w-7" />}
        title={t('looks.missing')}
        action={
          <Link href={href('/admin/looks')} className="font-medium underline underline-offset-2">
            {t('looks.backToOutfits')}
          </Link>
        }
      />
    );
  }

  const saveButton = (className?: string) =>
    canEdit && (
      <Button onClick={save} loading={saving} className={className}>
        <Check className="h-4 w-4" /> {t('looks.saveOutfit')}
      </Button>
    );

  return (
    <div>
      <Link href={href('/admin/looks')} className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {t('looks.outfits')}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[clamp(28px,3.4vw,44px)] font-semibold leading-none tracking-[-0.04em]">{isNew ? t('looks.newOutfit') : name || t('looks.untitled')}</h1>
          {isNew && <p className="mt-2 max-w-xl text-[14px] text-stone">{t('looks.builderIntro')}</p>}
        </div>
        <div className="flex gap-2">
          {canEdit && !isNew && (
            <Button variant="outline" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" /> {t('delete')}
            </Button>
          )}
          <div className="hidden sm:block">{saveButton()}</div>
        </div>
      </div>

      {!canEdit && <p className="mt-5 rounded-2xl bg-white/70 px-5 py-3 text-[14px] text-stone">{t('looks.readOnly')}</p>}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <fieldset disabled={!canEdit} className="min-w-0 space-y-6">
          {/* 1 · One photo of the whole outfit */}
          <section className={panel}>
            <StepTitle n={1} title={t('looks.step1')} hint={t('looks.step1Hint')} />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files.length) void addPhotos(e.dataTransfer.files);
              }}
              className={cn(
                'mt-4 flex flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed px-4 py-7 text-center transition-colors sm:px-6',
                dragOver ? 'border-sage bg-sage/10' : 'border-ink/15 bg-white/50',
              )}
            >
              <ImagePlus className="h-7 w-7 text-stone" />
              <p className="text-[15px] font-medium">{pieces.length ? t('looks.dropMore') : t('looks.drop')}</p>
              <p className="max-w-md text-[12px] text-stone">{ai && !ai.cutout ? t('looks.dropHintNoCutout') : t('looks.dropHint')}</p>
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => fileInput.current?.click()} className="h-10 rounded-full bg-ink px-5 text-[13px] font-medium text-paper transition hover:bg-black disabled:opacity-40">
                  {t('looks.choosePhoto')}
                </button>
                <button type="button" onClick={pasteFromClipboard} className="flex h-10 items-center gap-1.5 rounded-full border border-ink/15 bg-white/70 px-4 text-[13px] font-medium transition hover:bg-white disabled:opacity-40">
                  <ClipboardPaste className="h-4 w-4" /> {t('looks.paste')}
                </button>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files) void addPhotos(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            <AnimatePresence initial={false}>
              {sources.length > 0 && (
                <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="no-scrollbar -mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-1 pt-1">
                  {sources.map((s) => (
                    <SourceTile key={s.key} source={s} onDismiss={() => setSources((list) => list.filter((x) => x.key !== s.key))} />
                  ))}
                </motion.ul>
              )}
            </AnimatePresence>
          </section>

          {/* 2 · Check each piece */}
          <section className={panel}>
            <StepTitle n={2} title={t('looks.step2')} hint={ai?.enabled === false && pieces.some((p) => p.kind === 'new') ? t('looks.step2HintNoAi') : t('looks.step2Hint')} />
            {working > 0 && (
              <p className="mt-3 flex items-center gap-2 rounded-2xl bg-ink/[0.04] px-4 py-2.5 text-[13px] text-ink/80">
                <Spinner className="h-3.5 w-3.5" /> {t('looks.drafting', { count: working })}
              </p>
            )}
            {errors.look.pieces && (
              <p role="alert" className="mt-3 rounded-2xl bg-danger/10 px-4 py-2.5 text-[13px] text-danger">
                {errors.look.pieces}
              </p>
            )}
            {pieces.length === 0 ? (
              <p className="mt-4 rounded-2xl bg-white/50 px-4 py-8 text-center text-[13px] text-stone">{t('looks.noPieces')}</p>
            ) : (
              <ul className="mt-4 space-y-3">
                <AnimatePresence initial={false}>
                  {pieces.map((p, i) => (
                    <LookPieceCard
                      key={p.key}
                      piece={p}
                      number={i + 1}
                      slot={slotOf(p)}
                      sizes={sizesOf(p)}
                      errors={errors.pieces[p.key] ?? {}}
                      conflict={conflicts.has(p.key)}
                      duplicateOf={duplicateOf(p)}
                      highlighted={hovered === p.key}
                      onChange={(patch, fields) => changePiece(p.key, patch, fields)}
                      onSlot={(slot) => changePiece(p.key, { slot, slotBy: 'owner' }, ['slot'])}
                      onRemove={() => removePiece(p)}
                      onPickExisting={() => setPicker({ open: true, replace: p.key, query: p.kind === 'new' ? p.name : '' })}
                      onUseNew={() => changePiece(p.key, { kind: 'new', colorTouched: false }, ['general'])}
                      onUseSimilar={(match) => void takeSimilar(p.key, match)}
                      onRetryDraft={() => patchPiece(p.key, { draft: 'waiting', draftError: null })}
                      onHover={(on) => setHovered(on ? p.key : null)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setPicker({ open: true })} disabled={pieces.length >= MAX_PIECES}>
                <Plus className="h-4 w-4" /> {t('looks.addFromCatalogue')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => fileInput.current?.click()} disabled={pieces.length >= MAX_PIECES}>
                <ImagePlus className="h-4 w-4" /> {t('looks.addPhoto')}
              </Button>
            </div>
          </section>
        </fieldset>

        {/* 3 · Name it and save, with the outfit standing beside it */}
        <aside className="xl:sticky xl:top-28 xl:self-start">
          <div className={cn(panel, 'space-y-4')}>
            <StepTitle n={3} title={t('looks.step3')} />
            <fieldset disabled={!canEdit} className="space-y-3">
              <AiGlow token={nameGlow} rounded="rounded-2xl">
                <Field
                  ref={nameRef}
                  label={t('looks.outfitName')}
                  value={name}
                  maxLength={80}
                  onChange={(e) => {
                    setName(e.target.value);
                    setAiNamed(false);
                    setErrors((x) => ({ ...x, look: { ...x.look, name: '' } }));
                    touch();
                  }}
                  hint={aiNamed && !errors.look.name ? t('looks.ai.filled') : undefined}
                  error={errors.look.name || undefined}
                />
              </AiGlow>
              {ai?.enabled && <NameIdeas ideas={ideas} current={name} busy={naming} lang={nameLang} onSuggest={() => void suggestNames()} onPick={(idea) => applyIdea(idea)} onLang={changeNameLang} />}
              <AiGlow token={nameGlow} delay={0.12} rounded="rounded-2xl">
                <Field
                  label={t('looks.mood')}
                  value={mood}
                  maxLength={160}
                  onChange={(e) => {
                    setMood(e.target.value);
                    setAiNamed(false);
                    touch();
                  }}
                  hint={t('looks.moodHint')}
                  error={errors.look.mood}
                />
              </AiGlow>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-white/70 px-4 py-3 text-[14px]">
                <span>
                  <span className="block font-medium">{t('looks.showOnHome')}</span>
                  <span className="block text-[12px] text-stone">{active ? t('looks.showOnHomeOn') : t('looks.showOnHomeOff')}</span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  aria-label={t('looks.showOnHome')}
                  onClick={() => {
                    setActive((a) => !a);
                    touch();
                  }}
                  className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', active ? 'bg-sage' : 'bg-ink/15')}
                >
                  <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-300', active ? 'left-[22px]' : 'left-0.5')} />
                </button>
              </label>
            </fieldset>

            <div className="relative overflow-hidden rounded-[22px] bg-[linear-gradient(180deg,#f7f6f2_0%,#f1efea_62%,#e8e5de_100%)] px-6 pb-6 pt-8">
              <p className="eyebrow absolute left-4 top-3 text-stone">{t('looks.preview')}</p>
              {preview.pieces.length ? (
                <div className="mx-auto w-[42%] max-w-[150px] min-w-[104px]">
                  <LookFigure
                    look={preview}
                    highlight={highlight >= 0 ? highlight : null}
                    onPieceHover={(i) => {
                      const target = i === null ? null : preview.pieces[i];
                      setHovered(target ? (pieces.find((p) => figureId(p) === target.product.id)?.key ?? null) : null);
                    }}
                  />
                </div>
              ) : (
                <p className="flex h-[220px] items-center justify-center px-4 text-center text-[13px] text-stone">{t('looks.previewEmpty')}</p>
              )}
            </div>

            <div className="flex items-baseline justify-between text-[13px]">
              <span className="text-stone">{pieceCount(pieces.length)}</span>
              <span className="text-[17px] font-semibold tabular-nums">{formatPrice(total, { compact: true })}</span>
            </div>
            {saveButton('w-full')}
            <p className="text-center text-[12px] text-stone">{t('looks.ownerSetsMoney')}</p>
          </div>
        </aside>
      </div>

      {/* Phones: the save button stays in reach */}
      {canEdit && (
        <div className="glass sticky bottom-3 z-30 mt-6 flex items-center gap-3 rounded-full p-2 pl-5 sm:hidden">
          <span className="min-w-0 flex-1 truncate text-[13px]">
            {pieceCount(pieces.length)} · <span className="font-semibold tabular-nums">{formatPrice(total, { compact: true })}</span>
          </span>
          {saveButton('shrink-0')}
        </div>
      )}

      <LookProductPicker
        open={picker.open}
        onClose={() => setPicker({ open: false })}
        onPick={pickProduct}
        categories={categories}
        usedIds={usedIds}
        initialQuery={picker.query ?? ''}
        title={picker.replace ? t('looks.picker.replaceTitle') : t('looks.addFromCatalogue')}
      />

      <ConfirmDialog
        open={confirmDelete}
        title={t('looks.deleteTitle', { name })}
        body={t('looks.deleteBody')}
        confirmLabel={t('delete')}
        tone="danger"
        loading={deleting}
        onConfirm={remove}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}

/** "Suggest a name" with the AI: the button, the name's language, and the ideas to tap. */
function NameIdeas({
  ideas,
  current,
  busy,
  lang,
  onSuggest,
  onPick,
  onLang,
}: {
  ideas: NameIdea[];
  current: string;
  busy: boolean;
  lang: 'en' | 'km';
  onSuggest: () => void;
  onPick: (idea: NameIdea) => void;
  onLang: (lang: 'en' | 'km') => void;
}) {
  const { t } = useLocale();
  return (
    <div className="-mt-1 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSuggest}
          disabled={busy}
          className="group relative inline-flex h-9 items-center gap-1.5 overflow-hidden rounded-full bg-ink px-4 text-[12px] font-medium text-paper shadow-[0_10px_24px_-12px_rgba(30,26,20,.7)] transition hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-70"
        >
          {/* A soft sheen sweeps across while the AI is thinking */}
          {busy && (
            <motion.span
              aria-hidden
              className="absolute inset-y-0 w-1/2 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.28),transparent)]"
              initial={{ left: '-50%' }}
              animate={{ left: '110%' }}
              transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
          {busy ? (
            <Spinner className="h-3.5 w-3.5" />
          ) : ideas.length ? (
            <RefreshCw className="h-3.5 w-3.5 transition-transform duration-500 group-hover:rotate-180" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-sage" />
          )}
          {busy ? t('looks.ai.thinking') : ideas.length ? t('looks.ai.again') : t('looks.ai.suggest')}
        </button>
        <div role="radiogroup" aria-label={t('looks.ai.language')} title={t('looks.ai.language')} className="ml-auto flex rounded-full bg-paper-deep p-0.5 text-[11px] font-medium">
          {(['km', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lang === l}
              disabled={busy}
              onClick={() => onLang(l)}
              className={cn('h-7 rounded-full px-2.5 transition', lang === l ? 'bg-white text-ink shadow-[0_2px_8px_-4px_rgba(0,0,0,.3)]' : 'text-stone hover:text-ink')}
            >
              {l === 'km' ? t('khmer') : 'EN'}
            </button>
          ))}
        </div>
      </div>

      {busy && !ideas.length && (
        <ul aria-hidden className="space-y-1.5">
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-[54px] animate-pulse rounded-2xl bg-white/70" style={{ animationDelay: `${i * 120}ms` }} />
          ))}
        </ul>
      )}

      <AnimatePresence initial={false}>
        {ideas.length > 0 && (
          <motion.div
            key="ideas"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className={cn('overflow-hidden transition-opacity', busy && 'opacity-60')}
          >
            <p className="px-1 pb-1.5 text-[11px] text-stone">{t('looks.ai.ideas')}</p>
            <ul className="space-y-1.5">
              {ideas.map((idea, i) => {
                const on = idea.name === current.trim();
                return (
                  <motion.li
                    key={`${idea.name}-${i}`}
                    initial={{ opacity: 0, y: 10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 30, delay: i * 0.07 }}
                  >
                    <button
                      type="button"
                      onClick={() => onPick(idea)}
                      aria-pressed={on}
                      className={cn(
                        'w-full rounded-2xl px-3.5 py-2.5 text-left transition-[background-color,box-shadow,transform] duration-300 active:scale-[0.99]',
                        on ? 'bg-ink text-paper shadow-[0_12px_26px_-16px_rgba(30,26,20,.8)]' : 'bg-white/80 hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_10px_22px_-16px_rgba(30,26,20,.55)]',
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-snug">
                        {on ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Sparkles className="h-3.5 w-3.5 shrink-0 text-sage-deep" />}
                        <span className="min-w-0 flex-1">{idea.name}</span>
                        {on && <span className="shrink-0 text-[10px] font-medium text-paper/60">{t('looks.ai.using')}</span>}
                      </span>
                      {idea.mood && <span className={cn('mt-0.5 block pl-5 text-[12px] leading-snug', on ? 'text-paper/70' : 'text-stone')}>{idea.mood}</span>}
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StepTitle({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-[12px] font-semibold text-paper">{n}</span>
      <div className="min-w-0">
        <h2 className="text-lg font-semibold leading-tight tracking-tight">{title}</h2>
        {hint && <p className="mt-0.5 text-[12px] text-stone">{hint}</p>}
      </div>
    </div>
  );
}

/** A photo being uploaded and split, then how many pieces it gave. */
function SourceTile({ source, onDismiss }: { source: Source; onDismiss: () => void }) {
  const { t } = useLocale();
  const busy = source.status === 'uploading' || source.status === 'finding';
  return (
    <motion.li layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="relative w-28 shrink-0 list-none">
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-paper-deep">
        {/* A local preview of the photo being processed (object URL, so next/image isn't used). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={source.preview} alt="" className={cn('h-full w-full object-cover transition', busy && 'scale-105 blur-[1px]', source.status === 'done' && 'opacity-70')} />
        {busy && (
          <span className="absolute inset-0 flex items-end justify-center bg-white/30 pb-2">
            <motion.span
              aria-hidden
              className="absolute inset-x-0 h-12 bg-[linear-gradient(180deg,transparent,rgba(125,140,110,.4)_45%,rgba(255,255,255,.95)_50%,rgba(125,140,110,.4)_55%,transparent)]"
              animate={{ top: ['-15%', '100%'] }}
              transition={{ duration: 1.2, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
            />
          </span>
        )}
        {source.status === 'done' && (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sage text-white shadow-lg">
              <Check className="h-4 w-4" />
            </span>
          </span>
        )}
        {!busy && (
          <button type="button" onClick={onDismiss} aria-label={t('close')} className="glass absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full">
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      <p className={cn('mt-1.5 text-[11px] leading-snug', source.status === 'failed' ? 'text-danger' : 'text-stone')} role={source.status === 'failed' ? 'alert' : undefined}>
        {source.status === 'uploading'
          ? t('looks.source.uploading')
          : source.status === 'finding'
            ? t('looks.source.finding')
            : source.status === 'done'
              ? (source.note ?? t('looks.source.found', { count: source.found ?? 0 }))
              : source.note}
      </p>
    </motion.li>
  );
}
