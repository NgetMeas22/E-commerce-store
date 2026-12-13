'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, ChevronDown, Download, FlaskConical, Lock, QrCode, ShieldCheck, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { messages, type TranslationKey } from '@/lib/i18n';
import type { Address, Order, Payment, PaymentConfig, PaymentStatus } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBag } from '@/components/providers/BagProvider';
import { useT } from '@/components/providers/LocaleProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { pickImage } from '@/lib/media';
import { TotalsTable } from '@/components/cart/BagLine';
import { Button, ButtonLink, Spinner } from '@/components/ui/Button';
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

const STEPS: TranslationKey[] = ['shipping', 'cart.stepPayment', 'cart.stepReview'];

/** An order waiting for its payment. Kept in sessionStorage so a reload picks the payment up again. */
type Paying = { order: Order; payment: Payment };
/** `confirm`: for providers with an "I've paid" check (Bakong); `checked`: whether that check really asked the provider. */
type PayResult = { order: Order; payment: Payment; confirm?: { canConfirm: boolean; retryAfterSeconds: number } | null; checked?: boolean };
const PAYING_KEY = 'krama_paying';
const POLL_MS = 4000;

const ENDED: Partial<Record<PaymentStatus, TranslationKey>> = {
  FAILED: 'cart.paymentFailed',
  EXPIRED: 'cart.paymentExpired',
  CANCELLED: 'cart.paymentCancelled',
};

/** A random key per checkout attempt: a retried "Place order" (double click, flaky network) returns the same order. */
function newCheckoutKey() {
  // randomUUID needs a secure context (https or localhost); getRandomValues works everywhere.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const readPaying = (): { paymentId: string; token: string } | null => {
  try {
    const raw = sessionStorage.getItem(PAYING_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const writePaying = (v: { paymentId: string; token: string } | null) => {
  try {
    if (v) sessionStorage.setItem(PAYING_KEY, JSON.stringify(v));
    else sessionStorage.removeItem(PAYING_KEY);
  } catch {
    /* private mode: resuming after a reload just won't be available */
  }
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
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [payConfig, setPayConfig] = useState<PaymentConfig | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);
  const [acting, setActing] = useState<'succeed' | 'decline' | 'cancel' | null>(null);
  const keyRef = useRef<string | null>(null);

  const shipForm = useForm<Shipping>({ resolver: zodResolver(shippingSchema), defaultValues: { country: 'Cambodia', saveAddress: true } });

  const loadConfig = useCallback(() => {
    api<PaymentConfig>('/payments/config')
      .then(setPayConfig)
      .catch(() => setPayConfig({ available: false, provider: null, testMode: false, currency: 'USD', expiryMinutes: 15 }));
  }, []);
  useEffect(loadConfig, [loadConfig]);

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

  /** The server confirmed the payment: empty the bag and show the confirmation. */
  const finish = useCallback(
    async (order: Order) => {
      setPlaced(true);
      writePaying(null);
      keyRef.current = null;
      if (user) await bag.reload();
      else bag.clearLocal();
      toast.success(t('cart.paymentConfirmed'));
      router.push(`/checkout/success/${order.number}${user ? '' : `?token=${order.accessToken}`}`);
    },
    [bag, router, t, user],
  );

  /** Act on the server's answer about a payment: wait, finish, or explain why it ended (the bag is untouched). */
  const handle = useCallback(
    (r: PayResult) => {
      if (r.payment.status === 'SUCCEEDED') return void finish(r.order);
      if (r.payment.status === 'PENDING' && r.order.status === 'PENDING') {
        setPaying({ order: r.order, payment: r.payment });
        writePaying({ paymentId: r.payment.id, token: r.order.accessToken });
        setStep(2);
        return;
      }
      writePaying(null);
      keyRef.current = null;
      setPaying(null);
      setPlaceError(t(ENDED[r.payment.status] ?? 'cart.paymentFailed'));
      if (user) void bag.reload();
    },
    [bag, finish, t, user],
  );

  // A reload in the middle of paying picks the payment up again.
  useEffect(() => {
    const saved = readPaying();
    if (!saved) return;
    api<PayResult>(`/payments/${saved.paymentId}`, { params: { token: saved.token } })
      .then(handle)
      .catch(() => writePaying(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While waiting, ask the server (which asks the provider) every few seconds. This also notices when time runs out.
  useEffect(() => {
    if (!paying) return;
    const id = setInterval(() => {
      api<PayResult>(`/payments/${paying.payment.id}`, { params: { token: paying.order.accessToken } })
        .then(handle)
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [paying, handle]);

  const placeOrder = async () => {
    if (!shipping) return;
    setPlacing(true);
    setPlaceError(null);
    keyRef.current ??= newCheckoutKey();
    try {
      const { email, saveAddress, ...addr } = shipping;
      const r = await api<{ order: Order; payment: Payment | null }>('/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': keyRef.current },
        body: {
          email,
          shipping: { ...addr, line2: addr.line2 || '', phone: addr.phone || '' },
          items: user ? undefined : bag.guestLines(),
          saveAddress: !!user && !!saveAddress,
        },
      });
      if (!r.payment) throw new ApiError(500, t('cart.placeFailed'), 'NO_PAYMENT');
      handle({ order: r.order, payment: r.payment });
    } catch (e) {
      if (e instanceof ApiError) {
        // A clear "no" from the server: the next attempt is a new checkout.
        if (e.status < 500 || e.code === 'PAYMENTS_UNAVAILABLE' || e.code === 'PAYMENT_START_FAILED') keyRef.current = null;
        if (e.status === 409) bag.reload();
        if (e.code === 'PAYMENTS_UNAVAILABLE') loadConfig();
        const d = e.details as { count?: number; expiryMinutes?: number };
        setPlaceError(
          e.code === 'TOO_MANY_UNPAID_ORDERS'
            ? t('cart.tooManyUnpaid', { count: d.count ?? 3, minutes: d.expiryMinutes ?? 15 })
            : e.code === 'RATE_LIMITED'
              ? t('cart.tooManyOrders')
              : e.code === 'TOO_MANY_OF_ONE_ITEM'
                ? t('cart.tooManyOfOne')
                : e.message,
        );
      } else setPlaceError(t('cart.placeFailed'));
      toast.error(t('cart.orderNotPlaced'));
    } finally {
      setPlacing(false);
    }
  };

  const payAction = async (action: 'succeed' | 'decline' | 'cancel') => {
    if (!paying) return;
    setActing(action);
    const token = paying.order.accessToken;
    try {
      const r =
        action === 'cancel'
          ? await api<PayResult>(`/payments/${paying.payment.id}/cancel`, { method: 'POST', body: { token } })
          : await api<PayResult>(`/payments/${paying.payment.id}/demo`, { method: 'POST', body: { outcome: action, token } });
      handle(r);
    } catch (e) {
      // Already decided elsewhere (paid, expired): show where it actually stands.
      const r = await api<PayResult>(`/payments/${paying.payment.id}`, { params: { token } }).catch(() => null);
      if (r) handle(r);
      else toast.error(e instanceof Error ? e.message : t('cart.placeFailed'));
    } finally {
      setActing(null);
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

  if (bag.items.length === 0 && !placed && !paying) {
    return (
      <Shell>
        <EmptyState icon={<ShoppingBag className="h-8 w-8" />} title={t('cart.emptyTitle')} body={t('cart.emptyCheckoutBody')} action={<ButtonLink href="/shop">{t('cart.backToShop')}</ButtonLink>} />
      </Shell>
    );
  }

  const shipErrors = shipForm.formState.errors;
  const method = payConfig?.provider === 'bakong' ? { icon: QrCode, title: t('cart.payKhqrTitle'), body: t('cart.payKhqrBody') } : { icon: FlaskConical, title: t('cart.payDemoTitle'), body: t('cart.payDemoBody') };
  const errorBox = placeError && (
    <motion.p initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} role="alert" className="mb-4 rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
      {placeError}
    </motion.p>
  );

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
                  disabled={i > step || !!paying}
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
                  suppressHydrationWarning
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
                <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h2 className="text-xl font-semibold tracking-tight">{t('cart.payHow')}</h2>
                  <span className="flex items-center gap-1.5 text-[12px] text-stone">
                    <Lock className="h-3.5 w-3.5 shrink-0" /> {t('cart.noCardData')}
                  </span>
                </div>
                {errorBox}
                {!payConfig ? (
                  <Skeleton className="h-32" />
                ) : payConfig.available ? (
                  <div className="flex gap-4 rounded-2xl bg-white/80 p-5 shadow-[0_0_0_2px_var(--color-ink)]">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-paper">
                      <method.icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {method.title}
                        {payConfig.testMode && <TestBadge />}
                      </p>
                      <p className="mt-1 text-[13px] leading-relaxed text-stone">{method.body}</p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-amber-50 p-5 text-amber-900">
                    <p className="font-semibold">{t('cart.payUnavailableTitle')}</p>
                    <p className="mt-1 text-[13px] leading-relaxed">{t('cart.payUnavailableBody')}</p>
                  </div>
                )}
                <div className="!mt-8 flex gap-2">
                  <Button type="button" variant="outline" size="lg" onClick={() => goto(0)} className="!px-5">
                    {t('back')}
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    className="flex-1 !px-4"
                    disabled={!payConfig?.available}
                    onClick={() => {
                      setPlaceError(null);
                      goto(2);
                    }}
                  >
                    {t('cart.reviewOrder')}
                  </Button>
                </div>
              </StepPanel>
            )}

            {step === 2 && shipping && !paying && (
              <StepPanel key="review">
                <h2 className="mb-4 text-xl font-semibold tracking-tight">{t('cart.reviewTitle')}</h2>
                {errorBox}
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
                    <span className="flex flex-wrap items-center gap-2">
                      {method.title}
                      {payConfig?.testMode && <TestBadge />}
                    </span>
                    <span className="mt-1 block text-[12px] text-stone">{t('cart.noCardData')}</span>
                  </ReviewCard>
                </div>
                <Button size="lg" className="mt-8 w-full" onClick={placeOrder} loading={placing} disabled={!payConfig?.available}>
                  <Lock className="h-4 w-4" /> {t('cart.placeOrder', { total: formatPrice(bag.totals.totalCents) })}
                </Button>
                <p className="mt-3 text-center text-[12px] text-stone">{t('cart.terms')}</p>
              </StepPanel>
            )}

            {paying && (
              <StepPanel key="paying">
                <PayPanel paying={paying} acting={acting} onAction={payAction} onResult={handle} />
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
                {formatPrice(paying ? paying.order.totalCents : bag.totals.totalCents)} <ChevronDown className={cn('h-4 w-4 transition', summaryOpen && 'rotate-180')} />
              </span>
            </button>
            <div className={cn('lg:block', summaryOpen ? 'block' : 'hidden')}>
              <ul className="mt-4 space-y-3">
                {paying
                  ? paying.order.items.map((i) => (
                      <SummaryLine key={i.id} src={i.imageUrl} art={i.art} hex={i.colorHex} quantity={i.quantity} name={i.name} detail={`${i.color} · ${i.size}`} total={i.unitPriceCents * i.quantity} />
                    ))
                  : bag.items.map((i) => (
                      <SummaryLine
                        key={i.id}
                        src={pickImage(i.product.images, i.variant.color)}
                        art={i.product.art}
                        hex={i.variant.colorHex}
                        quantity={i.quantity}
                        name={i.product.name}
                        detail={`${i.variant.color} · ${i.variant.size}`}
                        total={i.lineTotalCents}
                      />
                    ))}
              </ul>
              <TotalsTable totals={paying ? paying.order : bag.totals} className="mt-5 border-t border-ink/5 pt-4" />
            </div>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

/** After "Place order": what to do to pay, a countdown, and a way out. The server decides when it's paid. */
function PayPanel({ paying, acting, onAction, onResult }: { paying: Paying; acting: 'succeed' | 'decline' | 'cancel' | null; onAction: (a: 'succeed' | 'decline' | 'cancel') => void; onResult: (r: PayResult) => void }) {
  const t = useT();
  const { order, payment } = paying;
  const left = useCountdown(payment.expiresAt);
  const instructions = payment.instructions;
  const amount = formatPrice(payment.amountCents);
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{t('cart.payNowTitle')}</h2>
        {payment.testMode && <TestBadge />}
      </div>
      <p className="text-[13px] text-stone">
        {t('cart.orderNumber', { number: order.number })} · <span className="font-semibold tabular-nums text-ink">{amount}</span>
      </p>
      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-white/70 px-4 py-3 text-[13px]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-sage-deep" />
        <span>{t('cart.payWithin', { time: left })}</span>
      </p>

      {instructions?.type === 'demo' && (
        <div className="mt-4 rounded-2xl border border-dashed border-ink/20 p-5">
          <p className="flex items-center gap-2 font-semibold">
            <FlaskConical className="h-4 w-4" /> {t('cart.payDemoTitle')}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-stone">{t('cart.payDemoBody')}</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <Button size="lg" onClick={() => onAction('succeed')} loading={acting === 'succeed'} disabled={!!acting}>
              <Check className="h-4 w-4" /> {t('cart.simulateSuccess')}
            </Button>
            <Button size="lg" variant="outline" onClick={() => onAction('decline')} loading={acting === 'decline'} disabled={!!acting}>
              {t('cart.simulateDecline')}
            </Button>
          </div>
        </div>
      )}

      {instructions?.type === 'khqr' && (
        <>
          <KhqrCard instructions={instructions} amountCents={payment.amountCents} currency={payment.currency} orderNumber={order.number} expired={left === '00:00'} />
          {left !== '00:00' && <PaidCheck paymentId={payment.id} token={order.accessToken} onResult={onResult} />}
        </>
      )}

      {instructions?.type === 'redirect' && (
        <ButtonLink href={instructions.url} size="lg" className="mt-4 w-full">
          {t('cart.openPayment')}
        </ButtonLink>
      )}

      {instructions?.type !== 'demo' && (
        <p className="mt-4 flex items-center justify-center gap-2 text-[13px] text-stone">
          <Spinner className="h-4 w-4" /> {t('cart.waitingPayment')}
        </p>
      )}

      <div className="mt-6 text-center">
        <button type="button" onClick={() => onAction('cancel')} disabled={!!acting} className="min-h-11 px-3 text-[13px] text-stone underline underline-offset-2 hover:text-ink disabled:opacity-50">
          {acting === 'cancel' ? <Spinner className="inline h-4 w-4" /> : t('cart.cancelPayment')}
        </button>
      </div>
    </div>
  );
}

/**
 * The KHQR to scan, on a card in the KHQR style (red header, who is paid, the amount, then the code), with a "save"
 * button for customers paying on the same phone: bank apps can scan a QR from the photo library.
 */
function KhqrCard({ instructions, amountCents, currency, orderNumber, expired }: { instructions: Extract<Payment['instructions'], { type: 'khqr' }>; amountCents: number; currency: string; orderNumber: string; expired: boolean }) {
  const t = useT();
  const amount = formatPrice(amountCents);
  const number = (amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: amountCents % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return (
    <div className="mt-4">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
        className="mx-auto w-full max-w-[300px] overflow-hidden rounded-[22px] bg-white shadow-[0_24px_60px_-30px_rgba(30,26,20,.55)] ring-1 ring-ink/5"
      >
        <div className="relative flex h-12 items-center justify-center bg-[#E1232E] text-[17px] font-extrabold tracking-[0.18em] text-white">
          KHQR
          {/* The KHQR header's folded corner */}
          <span aria-hidden className="absolute -bottom-px right-0 h-0 w-0 border-b-[18px] border-l-[18px] border-b-white border-l-transparent" />
        </div>
        <div className="px-6 pb-6 pt-4 text-left">
          <p className="truncate text-[13px] text-stone">{instructions.merchantName}</p>
          <p className="mt-0.5 flex items-baseline gap-1.5">
            <span className="text-[26px] font-bold tabular-nums leading-none">{number}</span>
            <span className="text-[13px] font-medium text-stone">{currency}</span>
          </p>
          <div aria-hidden className="-mx-6 my-4 border-t border-dashed border-ink/15" />
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawn by the API, not an optimisable asset */}
            <img
              src={instructions.image}
              alt={t('cart.khqrAlt', { amount, name: instructions.merchantName })}
              width={240}
              height={240}
              className={cn('mx-auto block aspect-square w-full max-w-[240px] [image-rendering:pixelated] transition duration-500', expired && 'opacity-15 blur-[3px]')}
            />
            {expired && <p className="absolute inset-0 flex items-center justify-center text-center text-[14px] font-semibold">{t('cart.khqrExpired')}</p>}
          </div>
        </div>
      </motion.div>

      {!expired && (
        <a
          href={instructions.image}
          download={`KRAMA-${orderNumber}-KHQR.png`}
          className="mx-auto mt-3 flex min-h-11 w-full max-w-[300px] items-center justify-center gap-2 rounded-full border border-ink/15 text-[13px] font-medium transition hover:border-ink/40 hover:bg-white/70"
        >
          <Download className="h-4 w-4" /> {t('cart.khqrSave')}
        </a>
      )}

      <ol className="mx-auto mt-4 max-w-[340px] space-y-2 text-left text-[13px] leading-snug text-ink/80">
        {(['cart.khqrStep1', 'cart.khqrStep2', 'cart.khqrStep3'] as const).map((k, i) => (
          <li key={k} className="flex gap-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-paper">{i + 1}</span>
            <span>{t(k)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * "I've paid": asks the server to check with Bakong now. Bakong allows only so many requests a day, so the page's
 * regular refresh doesn't ask Bakong every time; this is the quick way to confirm. The server spaces checks out and says
 * when the next one is allowed.
 */
function PaidCheck({ paymentId, token, onResult }: { paymentId: string; token: string; onResult: (r: PayResult) => void }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'checking' | 'notYet' | 'busy' | 'auto'>('idle');
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const check = async () => {
    setState('checking');
    try {
      const r = await api<PayResult>(`/payments/${paymentId}/check`, { method: 'POST', body: { token } });
      onResult(r);
      if (r.payment.status !== 'PENDING') return;
      if (!r.confirm?.canConfirm) return setState('auto');
      setState(r.checked ? 'notYet' : 'busy');
      setWait(Math.max(r.confirm.retryAfterSeconds, r.checked ? 8 : 5));
    } catch {
      setState('busy');
      setWait(8);
    }
  };

  const note = state === 'notYet' ? t('cart.khqrNotYet') : state === 'busy' ? t('cart.khqrBusy') : state === 'auto' ? t('cart.khqrAuto') : null;
  return (
    <div className="mx-auto mt-4 max-w-[300px]">
      {state !== 'auto' && (
        <Button size="lg" className="w-full" onClick={() => void check()} loading={state === 'checking'} disabled={state === 'checking' || wait > 0}>
          {state === 'checking' ? t('cart.khqrChecking') : wait > 0 ? t('cart.khqrRetryIn', { s: wait }) : (
            <>
              <Check className="h-4 w-4" /> {t('cart.khqrPaid')}
            </>
          )}
        </Button>
      )}
      <AnimatePresence>
        {note && (
          <motion.p key={state} role="status" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-2 text-center text-[12px] leading-snug text-stone">
            {note}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/** "mm:ss" until the payment expires (the server enforces it; this is only the display). */
function useCountdown(until: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function TestBadge() {
  const t = useT();
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{t('cart.testMode')}</span>;
}

function SummaryLine({ src, art, hex, quantity, name, detail, total }: { src: Parameters<typeof ProductThumb>[0]['src']; art: string; hex: string; quantity: number; name: string; detail: string; total: number }) {
  return (
    <li className="flex items-center gap-3">
      <span className="relative h-16 w-14 shrink-0">
        <ProductThumb src={src} art={art} hex={hex} alt="" sizes="56px" className="h-16 w-14" />
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-bold text-paper">{quantity}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{name}</span>
        <span className="text-[12px] text-stone">{detail}</span>
      </span>
      <span className="text-[14px] tabular-nums">{formatPrice(total)}</span>
    </li>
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
