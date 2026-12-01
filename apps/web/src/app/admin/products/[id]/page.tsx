'use client';

import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Category, ProductDetail } from '@/lib/types';
import { ProductArt, type ArtKind } from '@/components/product/ProductArt';
import { Button } from '@/components/ui/Button';
import { Field, SelectField } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Overlay';
import { Skeleton } from '@/components/ui/Misc';

const ARTS: ArtKind[] = ['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat', 'trousers', 'jeans', 'shorts', 'sneaker', 'runner', 'boot', 'tote', 'backpack', 'crossbody', 'watch', 'cap', 'beanie', 'sunglasses', 'belt'];
type VariantRow = { color: string; colorHex: string; size: string; stock: number };
type Form = {
  name: string; slug: string; description: string; price: string; compareAt: string; categoryId: string; art: string;
  material: string; details: string; featured: boolean; isNew: boolean; active: boolean; variants: VariantRow[];
};

const EMPTY: Form = { name: '', slug: '', description: '', price: '', compareAt: '', categoryId: '', art: 'tee', material: '', details: '', featured: false, isNew: true, active: true, variants: [{ color: 'Black', colorHex: '#1C1C1E', size: 'M', stock: 10 }] };
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

export default function ProductEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const isNew = id === 'new';
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(isNew ? EMPTY : null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [preview, setPreview] = useState(0);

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
          }),
        )
        .catch((e) => toast.error(errorMessage(e)));
  }, [id, isNew]);

  if (!form) return <Skeleton className="h-[600px]" />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const setVariant = (i: number, patch: Partial<VariantRow>) => set('variants', form.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const colours = [...new Map(form.variants.map((v) => [v.color, v.colorHex])).entries()];
  const previewHex = colours[preview % Math.max(1, colours.length)]?.[1] ?? '#ccc';

  const save = async () => {
    setSaving(true);
    setErrors({});
    const body = {
      name: form.name, slug: form.slug || slugify(form.name), description: form.description, priceCents: Math.round(Number(form.price) * 100),
      compareAtCents: form.compareAt ? Math.round(Number(form.compareAt) * 100) : null, categoryId: form.categoryId, art: form.art,
      material: form.material || null, details: form.details.split('\n').map((d) => d.trim()).filter(Boolean), featured: form.featured, isNew: form.isNew, active: form.active,
      variants: form.variants.map((v) => ({ ...v, stock: Number(v.stock) })),
    };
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
    try {
      const r = await api<{ archived?: boolean }>(`/admin/products/${id}`, { method: 'DELETE' });
      toast.success(r.archived ? 'Product has orders, so it was archived instead' : 'Product deleted');
      router.push('/admin/products');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <Link href="/admin/products" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Products
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(28px,3.4vw,44px)] font-semibold leading-none tracking-[-0.04em]">{isNew ? 'New product' : form.name}</h1>
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="outline" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          )}
          <Button onClick={save} loading={saving}>
            {isNew ? 'Create product' : 'Save changes'}
          </Button>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="grid gap-3 rounded-[var(--radius-panel)] bg-white/60 p-6 sm:grid-cols-2">
            <Field label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, slug: isNew ? slugify(e.target.value) : form.slug })} error={errors.name} />
            <Field label="URL slug" value={form.slug} onChange={(e) => set('slug', e.target.value)} error={errors.slug} />
            <Field label="Price (USD)" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} error={errors.priceCents} />
            <Field label="Compare-at price (optional)" inputMode="decimal" value={form.compareAt} onChange={(e) => set('compareAt', e.target.value)} hint="Shows the item as on sale" />
            <SelectField label="Category" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} error={errors.categoryId}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
            <SelectField label="Product art" value={form.art} onChange={(e) => set('art', e.target.value)}>
              {ARTS.map((a) => <option key={a}>{a}</option>)}
            </SelectField>
            <div className="sm:col-span-2">
              <label className="mb-1 block px-1 text-[12px] text-stone" htmlFor="desc">Description</label>
              <textarea id="desc" rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} className="w-full rounded-2xl border border-ink/10 bg-white/70 p-4 text-[15px] outline-none focus:border-ink/50" />
              {errors.description && <p className="px-4 pt-1 text-[12px] text-danger">{errors.description}</p>}
            </div>
            <Field label="Material" value={form.material} onChange={(e) => set('material', e.target.value)} />
            <div>
              <label className="mb-1 block px-1 text-[12px] text-stone" htmlFor="details">Details (one per line)</label>
              <textarea id="details" rows={3} value={form.details} onChange={(e) => set('details', e.target.value)} className="w-full rounded-2xl border border-ink/10 bg-white/70 p-3 text-[14px] outline-none focus:border-ink/50" />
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

          <section className="rounded-[var(--radius-panel)] bg-white/60 p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold tracking-tight">Variants & stock</h2>
              <Button size="sm" variant="outline" onClick={() => set('variants', [...form.variants, { ...(form.variants.at(-1) ?? EMPTY.variants[0]!), size: '', stock: 0 }])}>
                <Plus className="h-4 w-4" /> Add variant
              </Button>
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
                      <td className="py-1.5 pr-2"><input aria-label="Stock" type="number" min={0} value={v.stock} onChange={(e) => setVariant(i, { stock: Number(e.target.value) })} className="h-10 w-24 rounded-xl bg-white/80 px-3 outline-none focus:ring-2 focus:ring-ink/20" /></td>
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
        </div>

        <aside className="xl:sticky xl:top-28 xl:self-start">
          <div className="rounded-[var(--radius-panel)] bg-white/60 p-6">
            <p className="eyebrow text-stone">Live preview</p>
            <div className="mt-3 aspect-[4/4.4] rounded-2xl bg-paper-deep p-6">
              <ProductArt kind={form.art} color={previewHex} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {colours.map(([name, hex], i) => (
                <button key={name + i} onClick={() => setPreview(i)} title={name} className={`h-7 w-7 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.12)] ${i === preview % colours.length ? 'ring-2 ring-ink ring-offset-2' : ''}`} style={{ background: hex }} />
              ))}
            </div>
            <p className="mt-4 text-lg font-semibold">{form.name || 'Untitled product'}</p>
            <p className="text-stone">{form.price ? `$${form.price}` : '—'}</p>
          </div>
        </aside>
      </div>

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} label="Delete product" className="max-w-md p-7">
        <h3 className="text-xl font-semibold tracking-tight">Delete {form.name}?</h3>
        <p className="mt-2 text-[14px] text-stone">If this product appears in past orders it will be archived (hidden from the store) instead, so order history stays intact.</p>
        <div className="mt-6 flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button variant="danger" className="flex-1" onClick={remove}>Delete</Button>
        </div>
      </Modal>
    </div>
  );
}
