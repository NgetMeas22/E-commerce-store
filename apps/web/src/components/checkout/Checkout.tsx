'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, ChevronDown, CreditCard, Lock, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { messages, type TranslationKey } from '@/lib/i18n';
import type { Address, Order } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBag } from '@/components/providers/BagProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { TotalsTable } from '@/components/cart/BagLine';
import { rich } from '@/components/account/rich';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field, SelectField } from '@/components/ui/Field';
import { EmptyState, Skeleton } from '@/components/ui/Misc';
import { COUNTRIES, countryName } from './countries';

// Validation messages are translation keys; `useFieldError` turns them into text at render time.
const shippingSchema = z.object({
  email: z.string().trim().email('cart.errEmail'),
  fullName: z.string().trim().min(2, 'cart.errFullName'),
  line1: z.string().trim().min(3, 'cart.errStreet'),
  line2: z.string().optional(),
  city: z.string().trim().min(2, 'cart.errCity'),
  postalCode: z.string().trim().min(3, 'cart.errPostal'),
  country: z.string().min(2, 'cart.errCountry'),
  phone: z.string().optional(),
  saveAddress: z.boolean().optional(),
});
type Shipping = z.infer<typeof shippingSchema>;

const luhn = (n: string) => {
  let sum = 0;
  let dbl = false;
  for (let i = n.length - 1; i >= 0; i--) {
    let d = Number(n[i]);
    if (dbl && (d *= 2) > 9) d -= 9;
    sum += d;
    dbl = !dbl;
  }
  return n.length >= 12 && sum % 10 === 0;
};
const paymentSchema = z.object({
  name: z.string().trim().min(2, 'cart.errCardName'),
  number: z.string().refine((v) => luhn(v.replace(/\D/g, '')), 'cart.errCardNumber'),
  expiry: z.string().regex(/^(0[1-9]|1[0-2])\s?\/\s?\d{2}$/, 'cart.errExpiry'),
  cvc: z.string().regex(/^\d{3,4}$/, 'cart.errCvc'),
});
type Payment = z.infer<typeof paymentSchema>;

const STEPS: TranslationKey[] = ['shipping', 'cart.stepPayment', 'cart.stepReview'];

const brandOf = (n: string) => (/^4/.test(n) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'Amex' : null);
const formatCard = (v: string) => v.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
const formatExpiry = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};

/** Field errors are either our own translation keys (zod) or ready-made text from the API. */
function useFieldError() {
  const t = useT();
  return (message?: string) => (message && message in messages.en ? t(message as TranslationKey) : message);
}

export function Checkout() {
  const { user, ready: authReady } = useAuth();
  const bag = useBag();
  const router = useRouter();
  const t = useT();
  const fieldError = useFieldError();
  const [step, setStep] = useState(0);
  const [shipping, setShipping] = useState<Shipping | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [placed, setPlaced] = useState(false);

  const shipForm = useForm<Shipping>({ resolver: zodResolver(shippingSchema), defaultValues: { country: 'Thailand', saveAddress: true } });
  const payForm = useForm<Payment>({ resolver: zodResolver(paymentSchema) });

  useEffect(() => {
    if (!user) return;
    shipForm.setValue('email', user.email);
    api<{ addresses: Address[] }>('/addresses')
      .then((r) => {
        setAddresses(r.addresses);
        const def = r.addresses.find((a) => a.isDefault) ?? r.addresses[0];
        if (def) applyAddress(def);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const applyAddress = (a: Address) => {
    shipForm.reset({
      ...shipForm.getValues(),
      fullName: a.fullName,
      line1: a.line1,
      line2: a.line2 ?? '',
      city: a.city,
      postalCode: a.postalCode,
      country: a.country,
      phone: a.phone ?? '',
      saveAddress: false,
    });
  };

  const goto = (n: number) => {
    setStep(n);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const placeOrder = async () => {
    if (!shipping || !payment) return;
    setPlacing(true);
    setPlaceError(null);
    try {
      const { email, saveAddress, ...addr } = shipping;
      const r = await api<{ order: Order }>('/orders', {
        method: 'POST',
        body: {
          email,
          shipping: { ...addr, line2: addr.line2 || '', phone: addr.phone || '' },
          payment,
          items: user ? undefined : bag.guestLines(),
          saveAddress: !!user && !!saveAddress,
        },
      });
      setPlaced(true);
      if (user) await bag.reload();
      else bag.clearLocal();
      router.push(`/checkout/success/${r.order.number}${user ? '' : `?token=${r.order.accessToken}`}`);
    } catch (e) {
      if (e instanceof ApiError) {
        const payFields = Object.entries(e.fields).filter(([k]) => k.startsWith('payment.'));
        if (e.status === 402 || payFields.length) {
          payFields.forEach(([k, msg]) => payForm.setError(k.replace('payment.', '') as keyof Payment, { message: msg }));
          setPlaceError(e.message);
          goto(1);
        } else if (e.status === 409) {
          setPlaceError(e.message);
          bag.reload();
        } else setPlaceError(e.message);
      } else setPlaceError(t('cart.placeFailed'));
      toast.error(t('cart.orderNotPlaced'));
    } finally {
      setPlacing(false);
    }
  };

  if (!authReady || !bag.ready) {
    return (
      <Shell>
        <div className="grid gap-8 lg:grid-cols-[1fr_400px]">
          <Skeleton className="h-[520px]" />
          <Skeleton className="h-[360px]" />
        </div>
      </Shell>
    );
  }

  if (bag.items.length === 0 && !placed) {
    return (
      <Shell>
        <EmptyState icon={<ShoppingBag className="h-8 w-8" />} title={t('cart.emptyTitle')} body={t('cart.emptyCheckoutBody')} action={<ButtonLink href="/shop">{t('cart.backToShop')}</ButtonLink>} />
      </Shell>
    );
  }

  const number = payForm.watch('number') ?? '';
  const brand = brandOf(number.replace(/\D/g, ''));
  const shipErrors = shipForm.formState.errors;
  const payErrors = payForm.formState.errors;

  return (
    <Shell>
      <div className="grid gap-6 lg:grid-cols-[1fr_400px] lg:gap-12">
        <div className="min-w-0">
          {/* Stepper */}
          <ol className="relative mb-8 grid grid-cols-3 sm:mb-10">
            <div className="absolute inset-x-[16px] top-4 h-[2px] bg-ink/10" />
            <motion.div className="absolute left-[16px] top-4 h-[2px] bg-ink" animate={{ width: `calc(${(step / (STEPS.length - 1)) * 100}% - ${(step / (STEPS.length - 1)) * 32}px)` }} transition={{ type: 'spring', stiffness: 160, damping: 26 }} />
            {STEPS.map((key, i) => (
              <li key={key} className={cn('relative z-10 flex flex-col gap-2', i === 0 ? 'items-start text-left' : i === STEPS.length - 1 ? 'items-end text-right' : 'items-center text-center')}>
                <button
                  disabled={i > step}
                  onClick={() => i < step && goto(i)}
                  aria-current={i === step ? 'step' : undefined}
                  aria-label={t(key)}
                  className={cn('flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-semibold transition-colors duration-300', i <= step ? 'bg-ink text-paper' : 'bg-paper-deep text-stone')}
                >
                  {i < step ? (
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}>
                      <Check className="h-4 w-4" strokeWidth={3} />
                    </motion.span>
                  ) : (
                    i + 1
                  )}
                </button>
                <span className={cn('text-[12px] font-medium', i <= step ? 'text-ink' : 'text-stone')}>{t(key)}</span>
              </li>
            ))}
          </ol>

          <AnimatePresence mode="wait">
            {step === 0 && (
              <StepPanel key="ship">
                {!user && (
                  <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/60 px-4 py-3 text-[13px]">
                    <span>
                      <strong className="font-semibold">{t('cart.guestTitle')}</strong> {t('cart.guestBody')}
                    </span>
                    <Link href="/login?next=/checkout" className="py-1 font-medium underline underline-offset-2">
                      {t('cart.signInFaster')}
                    </Link>
                  </div>
                )}
                <form
                  noValidate
                  onSubmit={shipForm.handleSubmit((v) => {
                    setShipping(v);
                    goto(1);
                  })}
                  className="space-y-3"
                >
                  <h2 className="mb-1 text-xl font-semibold tracking-tight">{t('cart.contact')}</h2>
                  <Field label={t('cart.emailForUpdates')} type="email" autoComplete="email" {...shipForm.register('email')} error={fieldError(shipErrors.email?.message)} />
                  <h2 className="!mt-8 mb-1 text-xl font-semibold tracking-tight">{t('cart.shippingAddress')}</h2>
                  {addresses.length > 0 && (
                    <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
                      {addresses.map((a) => (
                        <button type="button" key={a.id} onClick={() => applyAddress(a)} className="max-w-[240px] shrink-0 rounded-2xl border border-ink/10 bg-white/70 px-4 py-3 text-left text-[12px] transition hover:border-ink/40">
                          <span className="block truncate font-semibold">{a.fullName}</span>
                          <span className="block truncate text-stone">
                            {a.line1}, {a.city}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <Field label={t('cart.fullName')} autoComplete="name" {...shipForm.register('fullName')} error={fieldError(shipErrors.fullName?.message)} />
                  <Field label={t('cart.street')} autoComplete="address-line1" {...shipForm.register('line1')} error={fieldError(shipErrors.line1?.message)} />
                  <Field label={t('cart.apartment')} autoComplete="address-line2" {...shipForm.register('line2')} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={t('cart.city')} autoComplete="address-level2" {...shipForm.register('city')} error={fieldError(shipErrors.city?.message)} />
                    <Field label={t('cart.postalCode')} autoComplete="postal-code" {...shipForm.register('postalCode')} error={fieldError(shipErrors.postalCode?.message)} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SelectField label={t('cart.country')} autoComplete="country-name" {...shipForm.register('country')} error={fieldError(shipErrors.country?.message)}>
                      {COUNTRIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {t(c.key)}
                        </option>
                      ))}
                    </SelectField>
                    <Field label={t('cart.phoneOptional')} type="tel" autoComplete="tel" {...shipForm.register('phone')} hint={t('cart.phoneHint')} />
                  </div>
                  {user && (
                    <label className="flex min-h-11 items-center gap-2 pt-1 text-[13px]">
                      <input type="checkbox" className="h-4 w-4 shrink-0 accent-ink" {...shipForm.register('saveAddress')} /> {t('cart.saveAddress')}
                    </label>
                  )}
                  <Button type="submit" size="lg" className="!mt-8 w-full">
                    {t('cart.continueToPayment')}
                  </Button>
                </form>
              </StepPanel>
            )}

            {step === 1 && (
              <StepPanel key="pay">
                <form
                  noValidate
                  onSubmit={payForm.handleSubmit((v) => {
                    setPayment({ ...v, number: v.number.replace(/\s/g, '') });
                    setPlaceError(null);
                    goto(2);
                  })}
                  className="space-y-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h2 className="text-xl font-semibold tracking-tight">{t('cart.payment')}</h2>
                    <span className="flex items-center gap-1.5 text-[12px] text-stone">
                      <Lock className="h-3.5 w-3.5 shrink-0" /> {t('cart.encrypted')}
                    </span>
                  </div>
                  {placeError && (
                    <motion.p initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
                      {placeError}
                    </motion.p>
                  )}
                  <Field label={t('cart.cardName')} autoComplete="cc-name" {...payForm.register('name')} error={fieldError(payErrors.name?.message)} />
                  <Field
                    label={t('cart.cardNumber')}
                    inputMode="numeric"
                    autoComplete="cc-number"
                    {...payForm.register('number', { onChange: (e) => payForm.setValue('number', formatCard(e.target.value)) })}
                    error={fieldError(payErrors.number?.message)}
                    trailing={
                      <AnimatePresence mode="wait">
                        <motion.span key={brand ?? 'none'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mr-2 flex items-center gap-1 rounded-md bg-ink/5 px-2 py-1 text-[11px] font-semibold">
                          <CreditCard className="h-3.5 w-3.5" /> {brand ?? t('cart.card')}
                        </motion.span>
                      </AnimatePresence>
                    }
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      label={t('cart.expiry')}
                      inputMode="numeric"
                      autoComplete="cc-exp"
                      {...payForm.register('expiry', { onChange: (e) => payForm.setValue('expiry', formatExpiry(e.target.value)) })}
                      error={fieldError(payErrors.expiry?.message)}
                    />
                    <Field label={t('cart.cvc')} inputMode="numeric" autoComplete="cc-csc" maxLength={4} {...payForm.register('cvc')} error={fieldError(payErrors.cvc?.message)} />
                  </div>
                  <div className="rounded-2xl border border-dashed border-ink/15 p-4 text-[12px] leading-relaxed text-stone">
                    <strong className="text-ink">{t('cart.demoTitle')}</strong>{' '}
                    {rich(t('cart.demoBody'), {
                      success: (
                        <button
                          type="button"
                          className="whitespace-nowrap font-mono text-ink underline"
                          onClick={() => {
                            payForm.setValue('number', '4242 4242 4242 4242');
                            payForm.setValue('expiry', '12/30');
                            payForm.setValue('cvc', '123');
                          }}
                        >
                          4242 4242 4242 4242
                        </button>
                      ),
                      decline: <span className="whitespace-nowrap font-mono">4000 0000 0000 0002</span>,
                    })}
                  </div>
                  <div className="!mt-8 flex gap-2">
                    <Button type="button" variant="outline" size="lg" onClick={() => goto(0)} className="!px-5">
                      {t('back')}
                    </Button>
                    <Button type="submit" size="lg" className="flex-1 !px-4">
                      {t('cart.reviewOrder')}
                    </Button>
                  </div>
                </form>
              </StepPanel>
            )}

            {step === 2 && shipping && payment && (
              <StepPanel key="review">
                <h2 className="mb-4 text-xl font-semibold tracking-tight">{t('cart.reviewTitle')}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <ReviewCard title={t('cart.shipTo')} onEdit={() => goto(0)}>
                    {shipping.fullName}
                    <br />
                    {shipping.line1}
                    {shipping.line2 ? `, ${shipping.line2}` : ''}
                    <br />
                    {shipping.city} {shipping.postalCode}, {countryName(t, shipping.country)}
                    <br />
                    <span className="break-all text-stone">{shipping.email}</span>
                  </ReviewCard>
                  <ReviewCard title={t('cart.payment')} onEdit={() => goto(1)}>
                    {t('cart.cardEnding', { brand: brandOf(payment.number) ?? t('cart.card'), last4: payment.number.slice(-4) })}
                    <br />
                    <span className="text-stone">{t('cart.expires', { date: payment.expiry })}</span>
                  </ReviewCard>
                </div>
                {placeError && (
                  <motion.p initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} role="alert" className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
                    {placeError}
                  </motion.p>
                )}
                <Button size="lg" className="mt-8 w-full" onClick={placeOrder} loading={placing}>
                  <Lock className="h-4 w-4" /> {t('cart.placeOrder', { total: formatPrice(bag.totals.totalCents) })}
                </Button>
                <p className="mt-3 text-center text-[12px] text-stone">{t('cart.terms')}</p>
              </StepPanel>
            )}
          </AnimatePresence>
        </div>

        {/* Summary */}
        <aside className="order-first min-w-0 lg:order-none lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-[var(--radius-panel)] bg-white/70 p-5 sm:p-6">
            <button className="flex min-h-11 w-full items-center justify-between gap-3 text-left lg:pointer-events-none lg:min-h-0" onClick={() => setSummaryOpen((o) => !o)} aria-expanded={summaryOpen}>
              <h2 className="text-lg font-semibold tracking-tight">{t('cart.orderSummary')}</h2>
              <span className="flex shrink-0 items-center gap-2 text-[15px] font-semibold lg:hidden">
                {formatPrice(bag.totals.totalCents)} <ChevronDown className={cn('h-4 w-4 transition', summaryOpen && 'rotate-180')} />
              </span>
            </button>
            <div className={cn('lg:block', summaryOpen ? 'block' : 'hidden')}>
              <ul className="mt-4 space-y-3">
                {bag.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3">
                    <span className="relative h-16 w-14 shrink-0">
                      <ProductThumb src={pickImage(i.product.images, i.variant.color)} art={i.product.art} hex={i.variant.colorHex} alt="" sizes="56px" className="h-16 w-14" />
                      <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-bold text-paper">{i.quantity}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{i.product.name}</span>
                      <span className="text-[12px] text-stone">
                        {i.variant.color} · {i.variant.size}
                      </span>
                    </span>
                    <span className="text-[14px] tabular-nums">{formatPrice(i.lineTotalCents)}</span>
                  </li>
                ))}
              </ul>
              <TotalsTable totals={bag.totals} className="mt-5 border-t border-ink/5 pt-4" />
            </div>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="min-h-[100dvh]">
      <header className="mx-auto grid max-w-[1200px] grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-5 sm:px-8">
        <Link href="/bag" className="flex min-h-11 items-center gap-1.5 justify-self-start text-[13px] text-stone hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> {t('bag')}
        </Link>
        <Link href="/" className="text-[22px] font-extrabold tracking-[-0.06em]">
          KRAMA<span className="text-sage">.</span>
        </Link>
        <span className="flex items-center gap-1.5 justify-self-end text-[12px] text-stone">
          <Lock className="h-3.5 w-3.5" /> {t('cart.secure')}
        </span>
      </header>
      <div className="mx-auto max-w-[1200px] px-4 pb-24 pt-4 sm:px-8">{children}</div>
    </div>
  );
}

function StepPanel({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
      {children}
    </motion.div>
  );
}

function ReviewCard({ title, children, onEdit }: { title: string; children: React.ReactNode; onEdit: () => void }) {
  const t = useT();
  return (
    <div className="rounded-2xl bg-white/70 p-4 text-[14px] leading-relaxed">
      <div className="mb-2 flex items-center justify-between">
        <span className="eyebrow text-stone">{title}</span>
        <button onClick={onEdit} className="-mr-2 min-h-9 px-2 text-[12px] font-medium underline underline-offset-2">
          {t('edit')}
        </button>
      </div>
      {children}
    </div>
  );
}
