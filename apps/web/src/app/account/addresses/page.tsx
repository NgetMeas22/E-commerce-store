'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { MapPin, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { messages, type TranslationKey } from '@/lib/i18n';
import type { Address } from '@/lib/types';
import { useT } from '@/components/providers/LocaleProvider';
import { countryName } from '@/components/checkout/countries';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Overlay';
import { Badge, EmptyState, Skeleton } from '@/components/ui/Misc';

// Messages are translation keys, turned into text when shown.
const schema = z.object({
  fullName: z.string().trim().min(2, 'account.errAddressName'),
  line1: z.string().trim().min(3, 'cart.errStreet'),
  line2: z.string().optional(),
  city: z.string().trim().min(2, 'cart.errCity'),
  region: z.string().optional(),
  postalCode: z.string().trim().min(3, 'cart.errPostal'),
  country: z.string().trim().min(2, 'account.errCountry'),
  phone: z.string().optional(),
  isDefault: z.boolean().optional(),
});
type Values = z.infer<typeof schema>;

export default function AddressesPage() {
  const t = useT();
  const fieldError = (m?: string) => (m && m in messages.en ? t(m as TranslationKey) : m);
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  const errors = form.formState.errors;

  useEffect(() => {
    api<{ addresses: Address[] }>('/addresses')
      .then((r) => setAddresses(r.addresses))
      .catch(() => setAddresses([]));
  }, []);

  const open = (a: Address | 'new') => {
    setEditing(a);
    form.reset(a === 'new' ? { country: 'Thailand', isDefault: false } : { ...a, line2: a.line2 ?? '', region: a.region ?? '', phone: a.phone ?? '' });
  };

  const save = form.handleSubmit(async (v) => {
    try {
      const body = { ...v, line2: v.line2 ?? '', region: v.region ?? '', phone: v.phone ?? '' };
      const r =
        editing === 'new'
          ? await api<{ addresses: Address[] }>('/addresses', { method: 'POST', body })
          : await api<{ addresses: Address[] }>(`/addresses/${(editing as Address).id}`, { method: 'PATCH', body });
      setAddresses(r.addresses);
      setEditing(null);
      toast.success(t('account.addressSaved'));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  });

  const remove = async (a: Address) => {
    try {
      setAddresses((await api<{ addresses: Address[] }>(`/addresses/${a.id}`, { method: 'DELETE' })).addresses);
      toast(t('account.addressRemoved'));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const makeDefault = async (a: Address) => {
    setAddresses((await api<{ addresses: Address[] }>(`/addresses/${a.id}`, { method: 'PATCH', body: { isDefault: true } })).addresses);
  };

  if (!addresses) return <Skeleton className="h-48" />;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight">{t('account.savedAddresses')}</h2>
        <Button size="sm" onClick={() => open('new')}>
          <Plus className="h-4 w-4" /> {t('account.addAddress')}
        </Button>
      </div>
      {addresses.length === 0 ? (
        <EmptyState icon={<MapPin className="h-8 w-8" />} title={t('account.noAddresses')} body={t('account.noAddressesBody')} />
      ) : (
        <motion.ul layout className="grid gap-3 sm:grid-cols-2">
          <AnimatePresence>
            {addresses.map((a) => (
              <motion.li key={a.id} layout initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="min-w-0 break-words rounded-[var(--radius-card)] bg-white/60 p-5 text-[14px] leading-relaxed">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="min-w-0 font-semibold">{a.fullName}</span>
                  {a.isDefault && <Badge tone="sage">{t('account.default')}</Badge>}
                </div>
                {a.line1}
                {a.line2 ? `, ${a.line2}` : ''}
                <br />
                {a.city}
                {a.region ? `, ${a.region}` : ''} {a.postalCode}
                <br />
                {countryName(t, a.country)}
                {a.phone && <span className="block text-stone">{a.phone}</span>}
                <div className="-mx-2 mt-3 flex flex-wrap text-[13px] font-medium">
                  <button onClick={() => open(a)} className="min-h-9 rounded-full px-2 underline-offset-2 hover:underline">
                    {t('edit')}
                  </button>
                  {!a.isDefault && (
                    <button onClick={() => makeDefault(a)} className="min-h-9 rounded-full px-2 underline-offset-2 hover:underline">
                      {t('account.makeDefault')}
                    </button>
                  )}
                  <button onClick={() => remove(a)} className="min-h-9 rounded-full px-2 text-danger underline-offset-2 hover:underline">
                    {t('remove')}
                  </button>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} label={t('account.address')} className="max-w-xl p-6 sm:p-7">
        <h3 className="pr-10 text-xl font-semibold tracking-tight">{editing === 'new' ? t('account.newAddress') : t('account.editAddress')}</h3>
        <form onSubmit={save} noValidate className="mt-5 grid gap-3 sm:grid-cols-2">
          <Field className="sm:col-span-2" label={t('cart.fullName')} {...form.register('fullName')} error={fieldError(errors.fullName?.message)} />
          <Field className="sm:col-span-2" label={t('cart.street')} {...form.register('line1')} error={fieldError(errors.line1?.message)} />
          <Field className="sm:col-span-2" label={t('cart.apartment')} {...form.register('line2')} />
          <Field label={t('cart.city')} {...form.register('city')} error={fieldError(errors.city?.message)} />
          <Field label={t('account.region')} {...form.register('region')} />
          <Field label={t('cart.postalCode')} {...form.register('postalCode')} error={fieldError(errors.postalCode?.message)} />
          <Field label={t('cart.country')} {...form.register('country')} error={fieldError(errors.country?.message)} />
          <Field className="sm:col-span-2" label={t('cart.phoneOptional')} type="tel" {...form.register('phone')} />
          <label className="flex min-h-11 items-center gap-2 text-[13px] sm:col-span-2">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-ink" {...form.register('isDefault')} /> {t('account.useDefault')}
          </label>
          <Button type="submit" className="sm:col-span-2" loading={form.formState.isSubmitting}>
            {t('account.saveAddress')}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
