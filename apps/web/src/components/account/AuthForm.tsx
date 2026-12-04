'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { api, ApiError, errorMessage } from '@/lib/api';
import { can, type User } from '@/lib/types';
import { PASSWORD_MIN } from '@/lib/password';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { ProductArt } from '@/components/product/ProductArt';
import { PasswordStrength } from './PasswordStrength';
import { cn } from '@/lib/utils';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`),
});
type Values = { name?: string; email: string; password: string };

const DEMO = [
  { label: 'Customer', email: 'demo@krama.shop', password: 'Demo1234!' },
  { label: 'Staff', email: 'staff@krama.shop', password: 'Staff1234!' },
  { label: 'Admin', email: 'admin@krama.shop', password: 'Admin123!' },
  { label: 'Super admin (2FA)', email: 'superadmin@krama.shop', password: 'Owner1234!' },
];

const OAUTH_ERRORS: Record<string, string> = {
  google_not_configured: 'Google sign-in isn’t configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/api/.env.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_expired: 'That Google sign-in session expired. Please try again.',
  google_unverified: 'Your Google email address isn’t verified, so you can’t sign in with it.',
  email_disposable: 'Temporary or disposable email addresses can’t be used. Please use your real email.',
  email_invalid: 'That email domain can’t receive email, so you can’t sign in with it.',
  google_conflict: 'This email is already linked to a different Google account.',
  account_locked: 'Too many failed attempts. Wait 15 minutes and try again.',
  google_failed: 'Couldn’t complete Google sign-in. Please try again.',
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
    if (urlError) {
      setFormError(OAUTH_ERRORS[urlError] ?? OAUTH_ERRORS.google_failed);
    }
  }, [urlError]);

  useEffect(() => {
    setTwoFactorCookie(urlTwoFactor);
  }, [urlTwoFactor]);

  useEffect(() => {
    api<{ google: boolean }>('/auth/methods')
      .then((m) => setGoogleConfigured(m.google))
      .catch(() => undefined);
  }, []);

  const form = useForm<Values>({
    resolver: zodResolver(isLogin ? loginSchema : registerSchema) as never,
    defaultValues: { name: '', email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const finish = (user: User, welcomeNew = !isLogin) => {
    if (!welcomeNew) toast.success(`Welcome back, ${user.name.split(' ')[0]}`);
    else toast.success(`Welcome to KRAMA, ${user.name.split(' ')[0]}`, { description: user.emailVerified ? undefined : `We sent a link to ${user.email} to confirm your email.` });
    if (user.twoFactorSetupRequired) router.push('/account/security?setup=2fa');
    else router.push(can(user, 'admin:access') && next === '/account' ? '/admin' : next);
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
      } else setFormError('Something went wrong. Please try again.');
    }
  });

  const startGoogle = () => {
    setFormError(null);
    if (googleConfigured === false) {
      setFormError(OAUTH_ERRORS.google_not_configured);
      return;
    }
    setGoogleBusy(true);
    window.location.assign(`/api/auth/google?next=${encodeURIComponent(next)}`);
  };

  const pwToggle = (
    <button type="button" onClick={() => setShowPw((s) => !s)} className="flex h-10 w-10 items-center justify-center rounded-full text-stone hover:bg-black/5" aria-label={showPw ? 'Hide password' : 'Show password'}>
      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );

  return (
    <div className="grid min-h-[100dvh] xl:grid-cols-2">
      {/* A full collection rather than three isolated garments. It keeps the login screen alive without competing with the form. */}
      <div data-nav-theme="dark" className="relative hidden overflow-hidden bg-[radial-gradient(circle_at_48%_38%,#202124_0%,#0b0b0c_56%)] xl:block">
        <div aria-hidden className="absolute inset-x-[12%] top-[50%] h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />
        <p className="absolute left-12 top-12 text-[11px] font-semibold uppercase tracking-[0.24em] text-white/45">KRAMA · The collection</p>
        {[
          // Look 01 — one complete outfit, kept together on the left.
          { art: 'tee' as const, c: '#F0EEE8', x: '19%', y: '23%', w: '24%', r: -5, d: 0 },
          { art: 'jeans' as const, c: '#284477', x: '25%', y: '47%', w: '17%', r: 1, d: 0.06 },
          { art: 'runner' as const, c: '#F2F0E9', x: '15%', y: '70%', w: '25%', r: -3, d: 0.12 },
          { art: 'tote' as const, c: '#DDD3BC', x: '40%', y: '47%', w: '14%', r: 8, d: 0.18 },
          // Look 02 — one complete outfit, kept together on the right.
          { art: 'coat' as const, c: '#C9A37D', x: '59%', y: '21%', w: '22%', r: 5, d: 0.24 },
          { art: 'trousers' as const, c: '#393B3F', x: '65%', y: '47%', w: '17%', r: -2, d: 0.3 },
          { art: 'boot' as const, c: '#232426', x: '57%', y: '71%', w: '25%', r: 2, d: 0.36 },
        ].map((g) => (
          <motion.div
            key={`${g.art}-${g.x}`}
            className="absolute origin-center drop-shadow-[0_24px_30px_rgba(0,0,0,.58)]"
            style={{ left: g.x, top: g.y, width: g.w }}
            initial={{ y: 34, opacity: 0, rotate: g.r - 7, scale: 0.9 }}
            animate={{ y: [0, -7, 0], opacity: 1, rotate: g.r, scale: 1 }}
            whileHover={{ y: -20, rotate: g.r * 0.35, scale: 1.13, zIndex: 10, filter: 'brightness(1.16)' }}
            transition={{ delay: 0.16 + g.d, duration: 1.15, y: { delay: 1.1 + g.d, duration: 5.5 + g.d * 2, repeat: Infinity, ease: 'easeInOut' } }}
          >
            <ProductArt kind={g.art} color={g.c} shadow={false} />
          </motion.div>
        ))}
        <div className="absolute bottom-10 left-12 right-12 text-white">
          <p className="font-serif text-[clamp(32px,3vw,44px)] leading-[1.02]">{isLogin ? 'Welcome back to KRAMA.' : 'Your wardrobe, saved everywhere.'}</p>
          <p className="mt-3 max-w-sm text-[14px] text-white/55">Your bag and wishlist follow you across devices. Track orders and check out in seconds.</p>
        </div>
      </div>

      {/* Form */}
      <div className="relative flex items-center justify-center px-5 pb-28 pt-28 sm:px-10">
        <LanguageSwitcher className="absolute right-5 top-5 sm:right-10" />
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
              <div className="relative mb-8 grid grid-cols-2 rounded-full bg-white/60 p-1" role="tablist">
                {(['login', 'register'] as const).map((m) => (
                  <Link
                    key={m}
                    href={`/${m}${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}
                    role="tab"
                    aria-selected={mode === m}
                    replace
                    className={cn('relative h-10 rounded-full text-center text-[13px] font-medium leading-10', mode === m ? 'text-paper' : 'text-ink/70')}
                  >
                    {mode === m && <motion.span layoutId="auth-tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                    <span className="relative">{m === 'login' ? 'Sign in' : 'Create account'}</span>
                  </Link>
                ))}
              </div>

              <AnimatePresence mode="wait">
                <motion.div key={mode} initial={{ opacity: 0, x: isLogin ? -20 : 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: isLogin ? 20 : -20 }} transition={{ duration: 0.3 }}>
                  <h1 className="text-[40px] font-semibold leading-none tracking-[-0.045em]">{isLogin ? 'Sign in' : 'Create account'}</h1>
                  <p className="mt-2 text-[14px] text-stone">{isLogin ? 'Good to see you again.' : 'It takes less than a minute.'}</p>

                  {/* Social + Email OTP quick sign-in */}
                  <div className="mt-7 space-y-2.5">
                    <button
                      type="button"
                      onClick={startGoogle}
                      disabled={googleBusy}
                      className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full border border-ink/15 bg-white/85 px-5 text-[14px] font-medium text-ink shadow-xs transition hover:border-ink/30 hover:bg-white active:scale-[0.985] disabled:opacity-60"
                    >
                      {googleBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
                      <span>{googleBusy ? 'Connecting to Google…' : 'Continue with Google'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setOtpOpen(true);
                      }}
                      className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full border border-ink/15 bg-white/60 px-5 text-[14px] font-medium text-ink transition hover:border-ink/30 hover:bg-white/90 active:scale-[0.985]"
                    >
                      <Mail className="h-4 w-4 text-ink/75" />
                      <span>Continue with Email (OTP)</span>
                    </button>
                  </div>

                  <div className="my-6 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.14em] text-stone">
                    <span className="h-px flex-1 bg-ink/10" />
                    <span>or with password</span>
                    <span className="h-px flex-1 bg-ink/10" />
                  </div>

                  <form onSubmit={onSubmit} noValidate className="space-y-3">
                    {!isLogin && <Field label="Full name" autoComplete="name" {...form.register('name')} error={errors.name?.message} />}
                    <Field label="Email" type="email" autoComplete="email" inputMode="email" {...form.register('email')} error={errors.email?.message} />
                    <Field
                      label="Password"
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
                          Forgot password?
                        </Link>
                      </p>
                    )}
                    <AnimatePresence>
                      {formError && (
                        <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
                          {formError}
                        </motion.p>
                      )}
                    </AnimatePresence>
                    <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
                      {isLogin ? 'Sign in' : 'Create account'}
                    </Button>
                  </form>

                  {isLogin && (
                    <div className="mt-6 rounded-2xl border border-dashed border-ink/15 p-4 text-[12px] text-stone">
                      <p className="font-semibold text-ink">Demo accounts</p>
                      {DEMO.map((d) => (
                        <button
                          key={d.email}
                          type="button"
                          className="mt-1 block text-left hover:text-ink"
                          onClick={() => {
                            form.setValue('email', d.email);
                            form.setValue('password', d.password);
                          }}
                        >
                          {d.label} · {d.email} / {d.password}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="mt-6 text-center text-[13px] text-stone">
                    Just want to buy something?{' '}
                    <Link href="/checkout" className="font-medium text-ink underline underline-offset-2">
                      Check out as a guest
                    </Link>
                  </p>
                </motion.div>
              </AnimatePresence>
            </>
          )}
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
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError('Enter a valid email address');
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
      toast.success('Verification code sent', { description: `Check ${cleaned} for your 6-digit code.` });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fields.email ?? err.message);
        if (err.code === 'OTP_COOLDOWN' && typeof err.details.retryAfter === 'number') {
          setCooldown(err.details.retryAfter);
        }
      } else {
        setError('Could not send the code right now. Please try again.');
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
      else setError('Could not verify the code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </button>
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/70 shadow-[var(--shadow-glass)]">
        <Mail className="h-6 w-6 text-ink" />
      </span>

      {stage === 'email' ? (
        <>
          <h1 className="mt-5 text-[36px] font-semibold leading-none tracking-[-0.045em]">Sign in with email</h1>
          <p className="mt-2 text-[14px] text-stone">
            Enter your real email address and we’ll send a 6-digit sign-in code valid for 5 minutes.
          </p>
          <form onSubmit={send} noValidate className="mt-7 space-y-3">
            <Field
              label="Email"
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
              Send 6-digit code
            </Button>
          </form>
        </>
      ) : (
        <>
          <h1 className="mt-5 text-[36px] font-semibold leading-none tracking-[-0.045em]">Check your inbox</h1>
          <p className="mt-2 text-[14px] text-stone">
            We sent a 6-digit code to <span className="font-medium text-ink">{email}</span>.{' '}
            <button
              type="button"
              onClick={() => {
                setStage('email');
                setCode('');
                setError(null);
              }}
              className="underline underline-offset-2 hover:text-ink"
            >
              Change
            </button>
          </p>
          <form onSubmit={verify} noValidate className="mt-7 space-y-3">
            <Field
              label="6-digit code"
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
              Verify and sign in
            </Button>
          </form>
          <div className="mt-5 flex items-center justify-between text-[13px] text-stone">
            <span>Didn’t get the email?</span>
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void send()}
              className="font-medium text-ink underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-stone disabled:no-underline"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
            </button>
          </div>
        </>
      )}
    </motion.div>
  );
}

/** Second step for accounts with two-factor on: a 6-digit code, or one of the backup codes. */
function TwoFactorStep({ onVerify, onBack }: { onVerify: (proof: { code: string } | { backupCode: string }) => Promise<void>; onBack: () => void }) {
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
      setError(err instanceof ApiError && err.code === 'MFA_CHALLENGE_EXPIRED' ? 'That took too long. Go back and sign in again.' : errorMessage(err));
      setValue('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/70 shadow-[var(--shadow-glass)]">
        <ShieldCheck className="h-6 w-6 text-sage-deep" />
      </span>
      <h1 className="mt-5 text-[36px] font-semibold leading-none tracking-[-0.045em]">Two-factor check</h1>
      <p className="mt-2 text-[14px] text-stone">
        {useBackup ? 'Enter one of the backup codes you saved. Each works once.' : 'Enter the 6-digit code from your authenticator app.'}
      </p>
      <form onSubmit={submit} noValidate className="mt-7 space-y-3">
        <Field
          key={useBackup ? 'backup' : 'code'}
          label={useBackup ? 'Backup code' : '6-digit code'}
          value={value}
          onChange={(e) => setValue(useBackup ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode={useBackup ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          error={error ?? undefined}
        />
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={useBackup ? value.trim().length < 8 : value.length !== 6}>
          Verify and sign in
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
        {useBackup ? 'Use your authenticator app instead' : 'Lost your phone? Use a backup code'}
      </button>
    </motion.div>
  );
}
