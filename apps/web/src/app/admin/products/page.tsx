'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { api } from '@/lib/api';
import type { ProductDetail } from '@/lib/types';
import { formatPrice } from '@/lib/utils';
import { ProductArt } from '@/components/product/ProductArt';
import { ButtonLink } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Misc';

type Row = ProductDetail & { totalStock: number };

export default function AdminProducts() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      api<{ products: Row[] }>('/admin/products', { params: { q } })
        .then((r) => setRows(r.products))
        .catch(() => setRows([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-[clamp(32px,4vw,52px)] font-semibold leading-none tracking-[-0.045em]">Products</h1>
        <div className="flex gap-2">
          <label className="flex h-11 items-center gap-2 rounded-full bg-white/70 px-4">
            <Search className="h-4 w-4 text-stone" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className="w-44 bg-transparent text-[14px] outline-none" aria-label="Search products" />
          </label>
          <ButtonLink href="/admin/products/new">
            <Plus className="h-4 w-4" /> New product
          </ButtonLink>
        </div>
      </div>
      <div className="mt-6 overflow-x-auto rounded-[var(--radius-panel)] bg-white/60">
        {!rows ? (
          <Skeleton className="h-96" />
        ) : (
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <thead className="text-[12px] text-stone">
              <tr>
                <th className="px-5 py-3 font-medium">Product</th>
                <th className="py-3 font-medium">Category</th>
                <th className="py-3 font-medium">Price</th>
                <th className="py-3 font-medium">Stock</th>
                <th className="py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-t border-ink/5 transition hover:bg-white/70">
                  <td className="px-5 py-2.5">
                    <Link href={`/admin/products/${p.id}`} className="flex items-center gap-3">
                      <span className="h-12 w-11 shrink-0 rounded-lg bg-paper-deep p-0.5">
                        <ProductArt kind={p.art} color={p.colors[0]?.hex ?? '#ccc'} shadow={false} />
                      </span>
                      <span>
                        <span className="block font-medium hover:underline">{p.name}</span>
                        <span className="text-[12px] text-stone">{p.colors.length} colours · {p.sizes.length} sizes</span>
                      </span>
                    </Link>
                  </td>
                  <td className="py-2.5">{p.category.name}</td>
                  <td className="py-2.5 tabular-nums">{formatPrice(p.priceCents)}</td>
                  <td className={`py-2.5 tabular-nums ${p.totalStock < 10 ? 'font-semibold text-danger' : ''}`}>{p.totalStock}</td>
                  <td className="py-2.5">{p.active ? <Badge tone="sage">Active</Badge> : <Badge tone="dark">Archived</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
