'use client';

import { Suspense, use, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Eye, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Category, ProductDetail, ProductImage } from '@/lib/types';
import type { ProductDraft, UploadedAsset } from '@/lib/admin-types';
import { cn, formatPrice } from '@/lib/utils';
import type { ArtKind } from '@/components/product/ProductArt';
import { ProductMedia } from '@/components/product/ProductMedia';
import { PhotoManager, type EditorPhoto } from '@/components/admin/PhotoManager';
import { AiAssist } from '@/components/admin/AiAssist';
import { ConfirmDialog } from '@/components/admin/AdminKit';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field, SelectField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/Misc';
import { useAuth } from '@/components/providers/AuthProvider';
import { can } from '@/lib/types';

const ARTS: ArtKind[] = ['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat', 'trousers', 'jeans', 'shorts', 'sneaker', 'runner', 'boot', 'tote', 'backpack', 'crossbody', 'watch', 'cap', 'beanie', 'sunglasses', 'belt'];
type VariantRow = { color: string; colorHex: string; size: string; stock: number };
type Form = {
  name: string; slug: string; description: string; price: string; compareAt: string; categoryId: string; art: string;
  material: string; details: string; featured: boolean; isNew: boolean; active: boolean; variants: VariantRow[]; photos: EditorPhoto[];
};

const PLACEHOLDER_VARIANT: VariantRow = { color: 'Black', colorHex: '#1C1C1E', size: 'M', stock: 10 };
const EMPTY: Form = { name: '', slug: '', description: '', price: '', compareAt: '', categoryId: '', art: 'tee', material: '', details: '', featured: false, isNew: true, active: true, variants: [PLACEHOLDER_VARIANT], photos: [] };
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const textarea = 'w-full rounded-2xl border border-ink/10 bg-white/70 p-4 text-[15px] outline-none focus:border-ink/50';

export default function ProductEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<Skeleton className="h-[600px]" />}>
      <ProductEditor id={id} />
    </Suspense>
  );
}

function ProductEditor({ id }: { id: string }) {
  const isNew = id === 'new';
  const aiFirst = useSearchParams().get('ai') === '1';
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(isNew ? EMPTY : null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [preview, setPreview] = useState(0);
  const [needsPrice, setNeedsPrice] = useState(false);
  const [bulkStock, setBulkStock] = useState('');
  const priceRef = useRef<HTMLInputElement>(null);
  const canEdit = can(useAuth().user, 'products:write');

  useEffect(() => {
    api<{ categories: Category[] }>('/categories').then((r) => {
      setCategories(r.categories);
      if (isNew) setForm((f) => (f && !f.categoryId ? { ...f, categoryId: r.categories[0]?.id ?? '' } : f));
    });
    if (!isNew)
      api<{ product: ProductDetail & { categoryId: string } }>(`/admin/products/${id}`)
        .then(({ product: p }) =>
          setForm({
            name: p.name, slug: p.slug, description: p.description, price: (p.priceCents / 100).toString(), compareAt: p.compareAtCents ? (p.compareAtCents / 100).toString() : '',
            categoryId: p.categoryId, art: p.art, material: p.material ?? '', details: p.details.join('\n'), featured: p.featured, isNew: p.isNew, active: p.active,
            variants: p.variants.map((v) => ({ color: v.color, colorHex: v.colorHex, size: v.size, stock: v.stock })),
            photos: p.images
              .filter((i): i is ProductImage & { assetId: string } => !!i.assetId)
              .map((i) => ({ assetId: i.assetId, url: i.url, blurDataUrl: i.blurDataUrl, transparent: i.transparent, color: i.color, alt: i.alt })),
          }),
        )
        .catch((e) => toast.error(errorMessage(e)));
  }, [id, isNew]);

  if (!form) return <Skeleton className="h-[600px]" />;
  // Functional updates: uploads finish asynchronously and must not overwrite edits made meanwhile.
  const patch = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => patch({ [k]: v } as Partial<Form>);
  const setVariant = (i: number, p: Partial<VariantRow>) => setForm((f) => (f ? { ...f, variants: f.variants.map((v, j) => (j === i ? { ...v, ...p } : v)) } : f));
  const colours = [...new Map(form.variants.map((v) => [v.color, v.colorHex])).entries()];
  const [previewName, previewHex] = colours[preview % Math.max(1, colours.length)] ?? ['', '#ccc'];
  const previewImages: ProductImage[] = form.photos.map((p, i) => ({ id: `${p.assetId}-${i}`, url: p.url, alt: p.alt, color: p.color, width: null, height: null, blurDataUrl: p.blurDataUrl, transparent: p.transparent, assetId: p.assetId }));

  /** Without AI, a new product's placeholder colour is replaced by the colour read from the first photo. */
  const onUploaded = (assets: UploadedAsset[]) => {
    setForm((f) => {
      if (!f || !isNew || f.variants.length !== 1 || f.variants[0]!.color !== PLACEHOLDER_VARIANT.color || f.variants[0]!.colorHex !== PLACEHOLDER_VARIANT.colorHex) return f;
      const c = assets[0]!.suggestedColor;
      return { ...f, variants: [{ ...f.variants[0]!, color: c.name, colorHex: c.hex }] };
    });
  };

  const applyDraft = (d: ProductDraft) => {
    setForm((f) => {
      if (!f) return f;
      const stockOf = (color: string, size: string) => f.variants.find((v) => v.color === color && v.size === size)?.stock ?? 0;
      return {
        ...f,
        name: d.name || f.name,
        slug: isNew || !f.slug ? d.slug : f.slug,
        description: d.description || f.description,
        categoryId: d.categoryId ?? f.categoryId,
        art: d.art,
        material: d.material || f.material,
        details: d.details.length ? d.details.join('\n') : f.details,
        variants: d.colors.flatMap((c) => d.sizes.map((size) => ({ color: c.name, colorHex: c.hex, size, stock: stockOf(c.name, size) }))),
        photos: f.photos.map((p) => {
          const tag = d.images.find((i) => i.assetId === p.assetId);
          return tag ? { ...p, color: tag.color, alt: tag.alt } : p;
        }),
      };
    });
    setPreview(0);
    if (!form.price) {
      setNeedsPrice(true);
      setTimeout(() => priceRef.current?.focus(), 50);
    }
  };

  const save = async () => {
    setSaving(true);
    setErrors({});
    const body = {
      name: form.name, slug: form.slug || slugify(form.name), description: form.description, priceCents: Math.round(Number(form.price) * 100),
      compareAtCents: form.compareAt ? Math.round(Number(form.compareAt) * 100) : null, categoryId: form.categoryId, art: form.art,
      material: form.material || null, details: form.details.split('\n').map((d) => d.trim()).filter(Boolean), featured: form.featured, isNew: form.isNew, active: form.active,
      variants: form.variants.map((v) => ({ ...v, stock: Number(v.stock) })),
      images: form.photos.map((p) => ({ assetId: p.assetId, color: p.color, alt: p.alt })),
    };
    if (!form.price || Number.isNaN(body.priceCents)) {
      setSaving(false);
      setErrors({ priceCents: 'Set a price' });
      setNeedsPrice(true);
      priceRef.current?.focus();
      return;
    }
    try {
      if (isNew) {
        const r = await api<{ product: ProductDetail }>('/admin/products', { method: 'POST', body });
        toast.success('Product created');
        router.replace(`/admin/products/${r.product.id}`);
      } else {
        await api(`/admin/products/${id}`, { method: 'PATCH', body });
        toast.success('Product saved');
      }
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      const r = await api<{ archived?: boolean }>(`/admin/products/${id}`, { method: 'DELETE' });
      toast.success(r.archived ? 'Product has orders, so it was archived instead' : 'Product deleted');
      router.push('/admin/products');
    } catch (e) {
      toast.error(errorMessage(e));
      setDeleting(false);
    }
  };

  return (
    <div>
      <Link href="/admin/products" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Products
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(28px,3.4vw,44px)] font-semibold leading-none tracking-[-0.04em]">{isNew ? (aiFirst ? 'Add with AI' : 'New product') : form.name}</h1>
        <div className="flex gap-2">
          {canEdit && !isNew && (
            <>
              {form.active && (
                <ButtonLink href={`/product/${form.slug}`} variant="ghost" target="_blank">
                  <Eye className="h-4 w-4" /> View
                </ButtonLink>
              )}
              <Button variant="outline" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            </>
          )}
          {canEdit && (
            <Button onClick={save} loading={saving}>
              {isNew ? 'Create product' : 'Save changes'}
            </Button>
          )}
        </div>
      </div>

      {!canEdit && (
        <p className="mt-5 rounded-2xl bg-white/70 px-5 py-3 text-[14px] text-stone">You can view this product. Changing details, photos or prices needs an admin. Stock can be changed in Inventory.</p>
      )}
      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
        <fieldset disabled={!canEdit} className="min-w-0 space-y-6">
          {/* Photos + AI */}
          <section className="rounded-[var(--radius-panel)] bg-white/60 p-6">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-semibold tracking-tight">Photos</h2>
              <p className="text-[12px] text-stone">First photo is the main one · tag photos by colour so swatches switch them</p>
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_280px]">
              <PhotoManager photos={form.photos} onChange={(photos) => patch({ photos })} colors={colours.map(([n]) => n)} onUploaded={onUploaded} disabled={!canEdit} />
              <AiAssist assetIds={form.photos.map((p) => p.assetId)} onDraft={applyDraft} highlight={aiFirst && isNew} />
            </div>
          </section>

          {/* Details */}
          <section className="grid gap-3 rounded-[var(--radius-panel)] bg-white/60 p-6 sm:grid-cols-2">
            <h2 className="text-lg font-semibold tracking-tight sm:col-span-2">Details</h2>
            <Field label="Name" value={form.name} onChange={(e) => patch({ name: e.target.value, slug: isNew ? slugify(e.target.value) : form.slug })} error={errors.name} />
            <Field label="URL slug" value={form.slug} onChange={(e) => set('slug', e.target.value)} error={errors.slug} />
            <SelectField label="Category" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} error={errors.categoryId}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
            <SelectField label="Fallback illustration (shown when there are no photos)" value={form.art} onChange={(e) => set('art', e.target.value)}>
              {ARTS.map((a) => <option key={a}>{a}</option>)}
            </SelectField>
            <div className="sm:col-span-2">
              <label className="mb-1 block px-1 text-[12px] text-stone" htmlFor="desc">Description</label>
              <textarea id="desc" rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} className={textarea} />
              {errors.description && <p className="px-4 pt-1 text-[12px] text-danger">{errors.description}</p>}
            </div>
            <Field label="Material" value={form.material} onChange={(e) => set('material', e.target.value)} />
            <div>
              <label className="mb-1 block px-1 text-[12px] text-stone" htmlFor="details">Details (one per line)</label>
              <textarea id="details" rows={3} value={form.details} onChange={(e) => set('details', e.target.value)} className={cn(textarea, 'p-3 text-[14px]')} />
            </div>
            <div className="flex flex-wrap gap-5 text-[14px] sm:col-span-2">
              {(['active', 'featured', 'isNew'] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-ink" checked={form[k]} onChange={(e) => set(k, e.target.checked)} />
                  {k === 'isNew' ? 'Mark as new' : k === 'active' ? 'Visible in store' : 'Featured'}
                </label>
              ))}
            </div>
          </section>

          {/* Pricing: always the owner's call */}
          <section className={cn('grid gap-3 rounded-[var(--radius-panel)] bg-white/60 p-6 transition-shadow sm:grid-cols-2', needsPrice && !form.price && 'ring-2 ring-sage')}>
            <div className="sm:col-span-2">
              <h2 className="text-lg font-semibold tracking-tight">Pricing</h2>
              <p className="text-[12px] text-stone">{needsPrice && !form.price ? 'AI filled in the listing. Set your price to finish.' : 'Set by you. AI never sets prices.'}</p>
            </div>
            <Field ref={priceRef} label="Price (USD)" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} error={errors.priceCents} />
            <Field label="Compare-at price (optional)" inputMode="decimal" value={form.compareAt} onChange={(e) => set('compareAt', e.target.value)} hint="Shows the item as on sale" />
          </section>

          {/* Variants */}
          <section className="rounded-[var(--radius-panel)] bg-white/60 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold tracking-tight">Variants & stock</h2>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-9 items-center gap-2 rounded-full bg-white/80 pl-3 pr-1 text-[12px] text-stone">
                  Set all stock to
                  <input aria-label="Stock for every variant" type="number" min={0} value={bulkStock} onChange={(e) => setBulkStock(e.target.value)} className="h-7 w-16 rounded-full bg-paper px-2 text-[13px] text-ink outline-none" />
                  <button
                    type="button"
                    disabled={bulkStock === '' || Number(bulkStock) < 0}
                    onClick={() => setForm((f) => (f ? { ...f, variants: f.variants.map((v) => ({ ...v, stock: Math.floor(Number(bulkStock)) })) } : f))}
                    className="h-7 rounded-full bg-ink px-3 text-[12px] font-medium text-paper disabled:opacity-40"
                  >
                    Apply
                  </button>
                </label>
                <Button size="sm" variant="outline" onClick={() => set('variants', [...form.variants, { ...(form.variants.at(-1) ?? PLACEHOLDER_VARIANT), size: '', stock: 0 }])}>
                  <Plus className="h-4 w-4" /> Add variant
                </Button>
              </div>
            </div>
            {errors.variants && <p className="mt-2 text-[12px] text-danger">{errors.variants}</p>}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[14px]">
                <thead className="text-[12px] text-stone">
                  <tr>
                    <th className="pb-2 font-medium">Colour</th>
                    <th className="pb-2 font-medium">Hex</th>
                    <th className="pb-2 font-medium">Size</th>
                    <th className="pb-2 font-medium">Stock</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.variants.map((v, i) => (
                    <tr key={i} className="border-t border-ink/5">
                      <td className="py-1.5 pr-2"><input aria-label="Colour name" value={v.color} onChange={(e) => setVariant(i, { color: e.target.value })} className="h-10 w-full rounded-xl bg-white/80 px-3 outline-none focus:ring-2 focus:ring-ink/20" /></td>
                      <td className="py-1.5 pr-2">
                        <span className="flex items-center gap-2">
                          <input aria-label="Colour" type="color" value={v.colorHex} onChange={(e) => setVariant(i, { colorHex: e.target.value.toUpperCase() })} className="h-10 w-10 cursor-pointer rounded-xl border-0 bg-transparent" />
                          <span className="font-mono text-[12px]">{v.colorHex}</span>
                        </span>
                      </td>
                      <td className="py-1.5 pr-2"><input aria-label="Size" value={v.size} onChange={(e) => setVariant(i, { size: e.target.value })} className="h-10 w-20 rounded-xl bg-white/80 px-3 outline-none focus:ring-2 focus:ring-ink/20" /></td>
                      <td className="py-1.5 pr-2"><input aria-label="Stock" type="number" min={0} value={v.stock} onChange={(e) => setVariant(i, { stock: Number(e.target.value) })} className={cn('h-10 w-24 rounded-xl bg-white/80 px-3 outline-none focus:ring-2 focus:ring-ink/20', v.stock === 0 && 'text-danger')} /></td>
                      <td className="py-1.5 text-right">
                        <button aria-label="Remove variant" onClick={() => set('variants', form.variants.filter((_, j) => j !== i))} className="rounded-full p-2 text-stone hover:bg-black/5 hover:text-danger">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </fieldset>

        <aside className="xl:sticky xl:top-28 xl:self-start">
          <div className="rounded-[var(--radius-panel)] bg-white/60 p-6">
            <p className="eyebrow text-stone">Live preview</p>
            <div className={cn('relative mt-3 aspect-[4/5] overflow-hidden rounded-2xl bg-paper-deep', !previewImages.length && 'p-6')}>
              <ProductMedia product={{ name: form.name || 'Product', art: form.art, images: previewImages }} color={previewName} hex={previewHex} sizes="300px" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {colours.map(([name, hex], i) => (
                <button key={name + i} onClick={() => setPreview(i)} title={name} aria-label={`Preview ${name}`} className={`h-7 w-7 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)] ${i === preview % colours.length ? 'ring-2 ring-ink ring-offset-2' : ''}`} style={{ background: hex }} />
              ))}
            </div>
            <p className="mt-4 text-lg font-semibold">{form.name || 'Untitled product'}</p>
            <p className="text-stone">{form.price && !Number.isNaN(Number(form.price)) ? formatPrice(Math.round(Number(form.price) * 100)) : 'No price yet'}</p>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${form.name}?`}
        body="If this product appears in past orders it will be archived (hidden from the store) instead, so order history stays intact."
        confirmLabel="Delete"
        tone="danger"
        loading={deleting}
        onConfirm={remove}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
