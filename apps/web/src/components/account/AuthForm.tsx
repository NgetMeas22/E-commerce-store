'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Loader2, Mail, Move3d, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { api, ApiError, errorMessage } from '@/lib/api';
import { can, type User } from '@/lib/types';
import { PASSWORD_MIN } from '@/lib/password';
import type { TranslationKey } from '@/lib/i18n';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { PasswordStrength } from './PasswordStrength';
import { AuthShowroom, AuthShowroomMini } from './AuthShowroom';
import { cn } from '@/lib/utils';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';

type Values = { name?: string; email: string; password: string };

/**
 * One-click demo sign-ins. Shown in development, and in a production build only when NEXT_PUBLIC_DEMO_ACCOUNTS=true
 * (a public demo site). A live store never ships them: the condition is fixed at build time, so the list is dropped.
 */
const SHOW_DEMO = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEMO_ACCOUNTS === 'true';
const DEMO: { label: TranslationKey; email: string; password: string }[] = !SHOW_DEMO ? [] : [
  { label: 'auth.demo.customer', email: 'demo@krama.shop', password: 'Demo1234!' },
  { label: 'auth.demo.staff', email: 'staff@krama.shop', password: 'Staff1234!' },
  { label: 'auth.demo.admin', email: 'admin@krama.shop', password: 'Admin123!' },
  { label: 'auth.demo.superAdmin', email: 'superadmin@krama.shop', password: 'Owner1234!' },
];

const OAUTH_ERRORS: Record<string, TranslationKey> = {
  google_not_configured: 'auth.err.googleNotConfigured',
  google_cancelled: 'auth.err.googleCancelled',
  google_expired: 'auth.err.googleExpired',
  google_unverified: 'auth.err.googleUnverified',
  email_disposable: 'auth.err.emailDisposable',
  email_invalid: 'auth.err.emailInvalid',
  google_conflict: 'auth.err.googleConflict',
  account_locked: 'auth.err.locked',
  google_failed: 'auth.err.googleFailed',
};

/** Only same-site paths are allowed as the post-login destination (no open redirects). */
const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/account');

function GoogleIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.09Z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09c.95-2.84 3.6-4.96 6.72-4.96Z" />
    </svg>
  );
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, verifyTwoFactor, register: signUp } = useAuth();
  const { t } = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const urlError = params.get('error');
  const urlTwoFactor = params.get('twoFactor') === '1';

  const [showPw, setShowPw] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [twoFactorCookie, setTwoFactorCookie] = useState(urlTwoFactor);
  const [otpOpen, setOtpOpen] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);
  const isLogin = mode === 'login';

  useEffect(() => {
    if (urlError) setFormError(t(OAUTH_ERRORS[urlError] ?? 'auth.err.googleFailed'));
  }, [urlError, t]);

  useEffect(() => {
    setTwoFactorCookie(urlTwoFactor);
  }, [urlTwoFactor]);

  useEffect(() => {
    api<{ google: boolean }>('/auth/methods')
      .then((m) => setGoogleConfigured(m.google))
      .catch(() => undefined);
  }, []);

  const schema = useMemo(
    () =>
      isLogin
        ? z.object({ email: z.string().trim().email(t('auth.err.email')), password: z.string().min(1, t('auth.err.password')) })
        : z.object({
            name: z.string().trim().min(2, t('auth.err.name')),
            email: z.string().trim().email(t('auth.err.email')),
            password: z.string().min(PASSWORD_MIN, t('auth.err.passwordMin', { count: PASSWORD_MIN })),
          }),
    [isLogin, t],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema) as never,
    defaultValues: { name: '', email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const finish = (user: User, welcomeNew = !isLogin) => {
    const name = user.name.split(' ')[0] ?? user.name;
    if (!welcomeNew) toast.success(t('auth.welcomeBack', { name }));
    else toast.success(t('auth.welcomeNew', { name }), { description: user.emailVerified ? undefined : t('auth.confirmEmailSent', { email: user.email }) });
    if (user.twoFactorSetupRequired) {
      toast.info(t('auth.setup2faToast'), { description: t('auth.setup2faToastBody'), duration: 8000 });
      router.push('/account/security?setup=2fa');
    } else router.push(can(user, 'admin:access') && next === '/account' ? '/admin' : next);
    router.refresh();
  };

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      if (isLogin) {
        const r = await login(v.email, v.password);
        if ('twoFactorRequired' in r) setChallenge(r.challenge);
        else finish(r.user, false);
      } else finish(await signUp(v.name!, v.email, v.password), true);
    } catch (e) {
      if (e instanceof ApiError) {
        for (const [k, msg] of Object.entries(e.fields)) form.setError(k as keyof Values, { message: msg });
        if (!Object.keys(e.fields).length) setFormError(e.message);
      } else setFormError(t('somethingWrong'));
    }
  });

  const startGoogle = () => {
    setFormError(null);
    if (googleConfigured === false) {
      setFormError(t('auth.err.googleNotConfigured'));
      return;
    }
    setGoogleBusy(true);
    window.location.assign(`/api/auth/google?next=${encodeURIComponent(next)}`);
  };

  const pwToggle = (
    <button type="button" onClick={() => setShowPw((s) => !s)} className="flex h-10 w-10 items-center justify-center rounded-full text-stone hover:bg-black/5" aria-label={showPw ? t('auth.hidePassword') : t('auth.showPassword')}>
      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );

  return (
    <div className="grid min-h-[100dvh] xl:grid-cols-[1.05fr_1fr]">
      {/* A small collection floating in 3D: the same motion language as the product rooms, kept as one cluster. */}
      <div data-nav-theme="dark" className="relative hidden overflow-hidden bg-[radial-gradient(circle_at_50%_40%,#232427_0%,#0b0b0c_60%)] xl:block">
        <Link href="/" className="absolute left-12 top-12 z-10 text-[11px] font-semibold uppercase tracking-[0.24em] text-white/45 transition hover:text-white/80">
          {t('auth.panel.eyebrow')}
        </Link>
        <div className="absolute inset-x-[4%] bottom-[24%] top-[6%]">
          <AuthShowroom />
        </div>
        <p className="pointer-events-none absolute right-12 top-12 flex items-center gap-2 text-[11px] text-white/35">
          <Move3d className="h-3.5 w-3.5" /> {t('auth.panel.hint')}
        </p>
        <div className="pointer-events-none absolute bottom-10 left-12 right-12 text-white">
          <AnimatePresence mode="wait">
            <motion.p
              key={mode}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="font-serif text-[clamp(30px,2.8vw,42px)] leading-[1.08]"
            >
              {isLogin ? t('auth.panel.loginTitle') : t('auth.panel.registerTitle')}
            </motion.p>
          </AnimatePresence>
          <p className="mt-3 max-w-md text-[14px] leading-relaxed text-white/55">{t('auth.panel.body')}</p>
        </div>
      </div>

      {/* Form */}
      <div className="relative flex flex-col px-5 pb-10 pt-4 sm:px-10">
        {/* Top bar: the shop navbar is hidden on auth screens, so this is the way home and to switch language. */}
        <div className="flex items-center justify-between">
          <Link href="/" className="group flex h-10 items-center gap-1.5 rounded-full pr-3 text-[13px] text-stone transition hover:text-ink">
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
            <span className="text-[17px] font-extrabold tracking-[-0.06em] text-ink xl:hidden">
              KRAMA<span className="text-sage">.</span>
            </span>
            <span className="hidden xl:inline">{t('auth.backHome')}</span>
          </Link>
          <LanguageSwitcher />
        </div>

        <div className="flex flex-1 items-center justify-center py-6 sm:py-10">
          <div className="w-full max-w-[420px]">
            {challenge || twoFactorCookie ? (
              <TwoFactorStep
                onVerify={async (proof) => finish(await verifyTwoFactor(challenge ?? undefined, proof), false)}
                onBack={() => {
                  setChallenge(null);
                  setTwoFactorCookie(false);
                  form.setValue('password', '');
                  if (urlTwoFactor) router.replace(`/login${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`);
                }}
              />
            ) : otpOpen ? (
              <EmailOtpStep
                initialEmail={form.getValues('email')}
                onBack={() => {
                  setOtpOpen(false);
                  setFormError(null);
                }}
                onSuccess={(user) => finish(user, false)}
                onTwoFactor={(c) => {
                  setOtpOpen(false);
                  setChallenge(c);
                }}
              />
            ) : (
              <>
                <AuthShowroomMini className="-mt-2 mb-4 h-[104px] sm:h-[130px] xl:hidden" />
                <div className="relative mb-7 grid grid-cols-2 rounded-full bg-white/60 p-1 shadow-[inset_0_0_0_1px_rgba(18,18,18,.04)]" role="tablist">
                  {(['login', 'register'] as const).map((m) => (
                    <Link
                      key={m}
                      href={`/${m}${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}
                      role="tab"
                      aria-selected={mode === m}
                      replace
                      className={cn('relative h-10 rounded-full text-center text-[13px] font-medium leading-10 transition-colors', mode === m ? 'text-paper' : 'text-ink/70 hover:text-ink')}
                    >
                      {mode === m && <motion.span layoutId="auth-tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                      <span className="relative">{m === 'login' ? t('auth.signIn') : t('auth.createAccount')}</span>
                    </Link>
                  ))}
                </div>

                <AnimatePresence mode="wait">
                  <motion.div key={mode} initial={{ opacity: 0, x: isLogin ? -20 : 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: isLogin ? 20 : -20 }} transition={{ duration: 0.3 }}>
                    <h1 className="text-[clamp(32px,8vw,40px)] font-semibold leading-none tracking-[-0.045em]">{isLogin ? t('auth.signIn') : t('auth.createAccount')}</h1>
                    <p className="mt-2 text-[14px] text-stone">{isLogin ? t('auth.signInIntro') : t('auth.registerIntro')}</p>

                    {/* Social + Email OTP quick sign-in */}
                    <div className="mt-6 space-y-2.5">
                      <button
                        type="button"
                        onClick={startGoogle}
                        disabled={googleBusy}
                        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full border border-ink/15 bg-white/85 px-5 text-[14px] font-medium text-ink shadow-xs transition hover:-translate-y-0.5 hover:border-ink/30 hover:bg-white hover:shadow-[0_10px_24px_-16px_rgba(30,26,20,.5)] active:scale-[0.985] disabled:opacity-60"
                      >
                        {googleBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
                        <span>{googleBusy ? t('auth.googleBusy') : t('auth.google')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFormError(null);
                          setOtpOpen(true);
                        }}
                        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full border border-ink/15 bg-white/60 px-5 text-[14px] font-medium text-ink transition hover:-translate-y-0.5 hover:border-ink/30 hover:bg-white/90 hover:shadow-[0_10px_24px_-16px_rgba(30,26,20,.5)] active:scale-[0.985]"
                      >
                        <Mail className="h-4 w-4 text-ink/75" />
                        <span>{t('auth.emailOtp')}</span>
                      </button>
                    </div>

                    <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.14em] text-stone">
                      <span className="h-px flex-1 bg-ink/10" />
                      <span>{t('auth.orPassword')}</span>
                      <span className="h-px flex-1 bg-ink/10" />
                    </div>

                    <form onSubmit={onSubmit} noValidate suppressHydrationWarning className="space-y-3">
                      {!isLogin && <Field label={t('auth.fullName')} autoComplete="name" {...form.register('name')} error={errors.name?.message} />}
                      <Field label={t('auth.email')} type="email" autoComplete="email" inputMode="email" {...form.register('email')} error={errors.email?.message} />
                      <Field
                        label={t('auth.password')}
                        type={showPw ? 'text' : 'password'}
                        autoComplete={isLogin ? 'current-password' : 'new-password'}
                        {...form.register('password')}
                        error={errors.password?.message}
                        trailing={pwToggle}
                      />
                      {!isLogin && <PasswordStrength password={form.watch('password')} email={form.watch('email')} name={form.watch('name')} />}
                      {isLogin && (
                        <p className="px-1 text-right text-[13px]">
                          <Link href="/forgot-password" className="text-stone underline-offset-2 hover:text-ink hover:underline">
                            {t('auth.forgot')}
                          </Link>
                        </p>
                      )}
                      <AnimatePresence>
                        {formError && (
                          <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} role="alert" className="rounded-2xl border border-danger/15 bg-danger/[0.07] px-4 py-3 text-[13px] text-danger">
                            {formError}
                          </motion.p>
                        )}
                      </AnimatePresence>
                      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
                        {isLogin ? t('auth.signIn') : t('auth.createAccount')}
                      </Button>
                    </form>

                    {isLogin && SHOW_DEMO && (
                      <div className="mt-6 rounded-2xl border border-dashed border-ink/15 p-4 text-[12px] text-stone">
                        <p className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-ink">{t('auth.demoAccounts')}</span>
                          <span className="text-[11px]">{t('auth.demoTap')}</span>
                        </p>
                        <div className="mt-2 grid gap-1">
                          {DEMO.map((d) => (
                            <button
                              key={d.email}
                              type="button"
                              className="flex flex-wrap items-baseline gap-x-2 rounded-lg px-2 py-1 text-left transition hover:bg-white/70 hover:text-ink"
                              onClick={() => {
                                form.setValue('email', d.email);
                                form.setValue('password', d.password);
                                form.clearErrors();
                              }}
                            >
                              <span className="font-medium text-ink/80">{t(d.label)}</span>
                              <span className="break-all">
                                {d.email} / {d.password}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <p className="mt-6 text-center text-[13px] text-stone">
                      {t('auth.guestPrompt')}{' '}
                      <Link href="/checkout" className="font-medium text-ink underline underline-offset-2">
                        {t('auth.guestLink')}
                      </Link>
                    </p>
                  </motion.div>
                </AnimatePresence>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Email OTP flow: email address -> 6-digit verification code. */
function EmailOtpStep({
  initialEmail,
  onBack,
  onSuccess,
  onTwoFactor,
}: {
  initialEmail?: string;
  onBack: () => void;
  onSuccess: (user: User) => void;
  onTwoFactor: (challenge: string) => void;
}) {
  const { sendEmailOtp, verifyEmailOtp } = useAuth();
  const { t } = useLocale();
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError(t('auth.err.email'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await sendEmailOtp(cleaned);
      setEmail(cleaned);
      setStage('code');
      setCode('');
      setCooldown(r.resendAfterSeconds ?? 60);
      toast.success(t('auth.otp.sent'), { description: t('auth.otp.sentBody', { email: cleaned }) });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fields.email ?? err.message);
        if (err.code === 'OTP_COOLDOWN' && typeof err.details.retryAfter === 'number') {
          setCooldown(err.details.retryAfter);
        }
      } else {
        setError(t('auth.otp.sendFailed'));
      }
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      const res = await verifyEmailOtp(email, code);
      if ('twoFactorRequired' in res) onTwoFactor(res.challenge);
      else onSuccess(res.user);
    } catch (err) {
      if (err instanceof ApiError) setError(err.fields.code ?? err.fields.email ?? err.message);
      else setError(t('auth.otp.verifyFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {t('auth.otp.back')}
      </button>
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/70 shadow-[var(--shadow-glass)]">
        <Mail className="h-6 w-6 text-ink" />
      </span>

      {stage === 'email' ? (
        <>
          <h1 className="mt-5 text-[clamp(28px,7vw,36px)] font-semibold leading-none tracking-[-0.045em]">{t('auth.otp.title')}</h1>
          <p className="mt-2 text-[14px] text-stone">{t('auth.otp.intro')}</p>
          <form onSubmit={send} noValidate suppressHydrationWarning className="mt-7 space-y-3">
            <Field
              label={t('auth.email')}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              error={error ?? undefined}
            />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {t('auth.otp.send')}
            </Button>
          </form>
        </>
      ) : (
        <>
          <h1 className="mt-5 text-[clamp(28px,7vw,36px)] font-semibold leading-none tracking-[-0.045em]">{t('auth.otp.checkInbox')}</h1>
          <p className="mt-2 text-[14px] text-stone">
            {t('auth.otp.sentTo')} <span className="font-medium text-ink">{email}</span>.{' '}
            <button
              type="button"
              onClick={() => {
                setStage('email');
                setCode('');
                setError(null);
              }}
              className="underline underline-offset-2 hover:text-ink"
            >
              {t('auth.otp.change')}
            </button>
          </p>
          <form onSubmit={verify} noValidate suppressHydrationWarning className="mt-7 space-y-3">
            <Field
              label={t('auth.otp.code')}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (error) setError(null);
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              error={error ?? undefined}
            />
            <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>
              {t('auth.otp.verify')}
            </Button>
          </form>
          <div className="mt-5 flex items-center justify-between gap-3 text-[13px] text-stone">
            <span>{t('auth.otp.noEmail')}</span>
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void send()}
              className="font-medium text-ink underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-stone disabled:no-underline"
            >
              {cooldown > 0 ? t('auth.otp.resendIn', { count: cooldown }) : t('auth.otp.resend')}
            </button>
          </div>
        </>
      )}
    </motion.div>
  );
}

/** Second step for accounts with two-factor on: a 6-digit code, or one of the backup codes. */
function TwoFactorStep({ onVerify, onBack }: { onVerify: (proof: { code: string } | { backupCode: string }) => Promise<void>; onBack: () => void }) {
  const { t } = useLocale();
  const [useBackup, setUseBackup] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onVerify(useBackup ? { backupCode: value } : { code: value });
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'MFA_CHALLENGE_EXPIRED' ? t('auth.2fa.expired') : errorMessage(err));
      setValue('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {t('back')}
      </button>
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/70 shadow-[var(--shadow-glass)]">
        <ShieldCheck className="h-6 w-6 text-sage-deep" />
      </span>
      <h1 className="mt-5 text-[clamp(28px,7vw,36px)] font-semibold leading-none tracking-[-0.045em]">{t('auth.2fa.title')}</h1>
      <p className="mt-2 text-[14px] text-stone">{useBackup ? t('auth.2fa.introBackup') : t('auth.2fa.introCode')}</p>
      <form onSubmit={submit} noValidate suppressHydrationWarning className="mt-7 space-y-3">
        <Field
          key={useBackup ? 'backup' : 'code'}
          label={useBackup ? t('auth.2fa.backupCode') : t('auth.otp.code')}
          value={value}
          onChange={(e) => setValue(useBackup ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode={useBackup ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          error={error ?? undefined}
        />
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={useBackup ? value.trim().length < 8 : value.length !== 6}>
          {t('auth.otp.verify')}
        </Button>
      </form>
      <button
        type="button"
        onClick={() => {
          setUseBackup((b) => !b);
          setValue('');
          setError(null);
        }}
        className="mt-5 text-[13px] text-stone underline-offset-2 hover:text-ink hover:underline"
      >
        {useBackup ? t('auth.2fa.useApp') : t('auth.2fa.useBackup')}
      </button>
    </motion.div>
  );
}
