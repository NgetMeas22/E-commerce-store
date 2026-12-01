'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { MapPin, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { Address } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Overlay';
import { Badge, EmptyState, Skeleton } from '@/components/ui/Misc';

const schema = z.object({
  fullName: z.string().trim().min(2, 'Enter a name'),
  line1: z.string().trim().min(3, 'Enter a street address'),
  line2: z.string().optional(),
  city: z.string().trim().min(2, 'Enter a city'),
  region: z.string().optional(),
  postalCode: z.string().trim().min(3, 'Enter a postal code'),
  country: z.string().trim().min(2, 'Enter a country'),
  phone: z.string().optional(),
  isDefault: z.boolean().optional(),
});
type Values = z.infer<typeof schema>;

export default function AddressesPage() {
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema) });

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
      toast.success('Address saved');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  });

  const remove = async (a: Address) => {
    try {
      setAddresses((await api<{ addresses: Address[] }>(`/addresses/${a.id}`, { method: 'DELETE' })).addresses);
      toast('Address removed');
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
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold tracking-tight">Saved addresses</h2>
        <Button size="sm" onClick={() => open('new')}>
          <Plus className="h-4 w-4" /> Add address
        </Button>
      </div>
      {addresses.length === 0 ? (
        <EmptyState icon={<MapPin className="h-8 w-8" />} title="No saved addresses" body="Save an address to check out faster next time." />
      ) : (
        <motion.ul layout className="grid gap-3 sm:grid-cols-2">
          <AnimatePresence>
            {addresses.map((a) => (
              <motion.li key={a.id} layout initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="rounded-[var(--radius-card)] bg-white/60 p-5 text-[14px] leading-relaxed">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold">{a.fullName}</span>
                  {a.isDefault && <Badge tone="sage">Default</Badge>}
                </div>
                {a.line1}
                {a.line2 ? `, ${a.line2}` : ''}
                <br />
                {a.city}
                {a.region ? `, ${a.region}` : ''} {a.postalCode}
                <br />
                {a.country}
                {a.phone && <span className="block text-stone">{a.phone}</span>}
                <div className="mt-4 flex gap-3 text-[13px] font-medium">
                  <button onClick={() => open(a)} className="underline-offset-2 hover:underline">
                    Edit
                  </button>
                  {!a.isDefault && (
                    <button onClick={() => makeDefault(a)} className="underline-offset-2 hover:underline">
                      Make default
                    </button>
                  )}
                  <button onClick={() => remove(a)} className="text-danger underline-offset-2 hover:underline">
                    Remove
                  </button>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} label="Address" className="max-w-xl p-7">
        <h3 className="text-xl font-semibold tracking-tight">{editing === 'new' ? 'New address' : 'Edit address'}</h3>
        <form onSubmit={save} noValidate className="mt-5 grid gap-3 sm:grid-cols-2">
          <Field className="sm:col-span-2" label="Full name" {...form.register('fullName')} error={form.formState.errors.fullName?.message} />
          <Field className="sm:col-span-2" label="Street address" {...form.register('line1')} error={form.formState.errors.line1?.message} />
          <Field className="sm:col-span-2" label="Apartment, suite (optional)" {...form.register('line2')} />
          <Field label="City" {...form.register('city')} error={form.formState.errors.city?.message} />
          <Field label="State / region (optional)" {...form.register('region')} />
          <Field label="Postal code" {...form.register('postalCode')} error={form.formState.errors.postalCode?.message} />
          <Field label="Country" {...form.register('country')} error={form.formState.errors.country?.message} />
          <Field className="sm:col-span-2" label="Phone (optional)" type="tel" {...form.register('phone')} />
          <label className="flex items-center gap-2 text-[13px] sm:col-span-2">
            <input type="checkbox" className="h-4 w-4 accent-ink" {...form.register('isDefault')} /> Use as default address
          </label>
          <Button type="submit" className="sm:col-span-2" loading={form.formState.isSubmitting}>
            Save address
          </Button>
        </form>
      </Modal>
    </div>
  );
}
