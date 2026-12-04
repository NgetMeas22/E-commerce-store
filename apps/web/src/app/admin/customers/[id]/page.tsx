'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { ArrowLeft, Mail, MapPin } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { AdminCustomerDetail } from '@/lib/admin-types';
import { formatPrice } from '@/lib/utils';
import { StatusPill } from '@/components/account/StatusPill';
import { ProductThumb } from '@/components/product/ProductMedia';
import { Badge, EmptyState, Skeleton } from '@/components/ui/Misc';
import { initials, roleLabel, shortDate } from '@/components/admin/AdminKit';
import { RoleControl } from '@/components/admin/RoleControl';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { can } from '@/lib/types';

export default function AdminCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useLocale();
  const [data, setData] = useState<AdminCustomerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canChangeRoles = can(useAuth().user, 'roles:manage');

  useEffect(() => {
    api<AdminCustomerDetail>(`/admin/customers/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);

  if (error)
    return (
      <EmptyState
        title={t('admin.customers.notFound')}
        body={error}
        action={
          <Link href="/admin/customers" className="underline">
            {t('admin.customers.back')}
          </Link>
        }
      />
    );
  if (!data) return <Skeleton className="h-[500px]" />;
  const { customer, stats, addresses, orders } = data;

  return (
    <div className="pb-10">
      <Link href="/admin/customers" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {t('admin.customers.title')}
      </Link>
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-sand text-lg font-semibold sm:h-16 sm:w-16 sm:text-xl">{initials(customer.name)}</span>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 break-words text-[clamp(26px,3.4vw,44px)] font-semibold leading-none tracking-[-0.04em]">
            {customer.name} {customer.role !== 'CUSTOMER' && !canChangeRoles && <Badge tone="dark">{roleLabel(t, customer.role)}</Badge>}
          </h1>
          <a href={`mailto:${customer.email}`} className="mt-1 inline-flex max-w-full items-center gap-1.5 break-all text-[14px] text-stone hover:text-ink">
            <Mail className="h-3.5 w-3.5 shrink-0" /> {customer.email}
          </a>
        </div>
        {canChangeRoles && (
          <div className="flex items-center gap-2 text-[13px] text-stone sm:ml-auto">
            {t('admin.role.label')}
            <RoleControl userId={customer.id} role={customer.role} onChanged={(u) => setData((d) => (d ? { ...d, customer: u } : d))} />
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [t('admin.word.orders'), String(stats.orders)],
          [t('admin.word.totalSpent'), formatPrice(stats.spentCents)],
          [t('admin.word.averageOrder'), stats.averageCents ? formatPrice(stats.averageCents) : '—'],
          [t('admin.customers.since'), shortDate(customer.createdAt, locale)],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-[var(--radius-card)] bg-white/70 p-4 sm:p-5">
            <p className="text-[clamp(20px,2.2vw,28px)] font-semibold tracking-tight">{value}</p>
            <p className="text-[13px] text-stone">{label}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="min-w-0 overflow-x-auto rounded-[var(--radius-panel)] bg-white/60 p-4 sm:p-6">
          <h2 className="text-lg font-semibold tracking-tight">{t('admin.customers.history')}</h2>
          {orders.length === 0 ? (
            <p className="py-8 text-center text-stone">{t('admin.word.noOrdersYet')}</p>
          ) : (
            <table className="mt-3 w-full min-w-[520px] text-left text-[14px]">
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-t border-ink/5">
                    <td className="py-3">
                      <span className="block font-medium">{o.number}</span>
                      <span className="whitespace-nowrap text-[12px] text-stone">{shortDate(o.createdAt, locale)}</span>
                    </td>
                    <td className="py-3">
                      <div className="flex -space-x-3">
                        {o.items.slice(0, 3).map((i) => (
                          <ProductThumb key={i.id} src={i.imageUrl} art={i.art} hex={i.colorHex} alt={i.name} sizes="40px" className="h-11 w-9 rounded-lg ring-2 ring-white" />
                        ))}
                      </div>
                    </td>
                    <td className="py-3"><StatusPill status={o.status} /></td>
                    <td className="py-3 text-right tabular-nums">{formatPrice(o.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="min-w-0 rounded-[var(--radius-panel)] bg-white/60 p-4 sm:p-6">
          <h2 className="text-lg font-semibold tracking-tight">{t('admin.customers.addresses')}</h2>
          {addresses.length === 0 ? (
            <p className="py-8 text-center text-stone">{t('admin.customers.noAddresses')}</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {addresses.map((a) => (
                <li key={a.id} className="flex gap-3 rounded-2xl bg-white/70 p-4 text-[14px] leading-relaxed">
                  <MapPin className="mt-1 h-4 w-4 shrink-0 text-stone" />
                  <span>
                    <span className="font-medium">{a.fullName}</span> {a.isDefault && <Badge tone="sage" className="ml-1">{t('admin.customers.default')}</Badge>}
                    <br />
                    {a.line1}
                    {a.line2 && `, ${a.line2}`}
                    <br />
                    {a.city}
                    {a.region && `, ${a.region}`} {a.postalCode} · {a.country}
                    {a.phone && <span className="block text-stone">{a.phone}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
