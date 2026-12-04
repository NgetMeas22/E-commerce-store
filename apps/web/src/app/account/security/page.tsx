'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Copy, Download, KeyRound, Laptop, LogOut, ShieldCheck, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale, useT } from '@/components/providers/LocaleProvider';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Locale, Translate } from '@/lib/i18n';
import { passwordProblem } from '@/lib/password';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PasswordStrength } from '@/components/account/PasswordStrength';
import { SignOutButton } from '@/components/account/SignOutButton';
import { TwoFactorRequired } from '@/components/account/TwoFactorSteps';
import { rich } from '@/components/account/rich';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Badge, Reveal, Skeleton } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';

type SessionRow = { id: string; device: string | null; ip: string | null; createdAt: string; lastUsedAt: string; current: boolean };
type TwoFactorStatus = { enabled: boolean; required: boolean; backupCodesRemaining: number };

const dateLocale = (locale: Locale) => (locale === 'km' ? 'km-KH' : 'en-US');

const ago = (d: string, t: Translate, locale: Locale) => {
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 2) return t('account.activeNow');
  if (mins < 60) return t('account.minutesAgo', { count: mins });
  if (mins < 48 * 60) return t('account.hoursAgo', { count: Math.round(mins / 60) });
  return new Date(d).toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'short' });
};

export default function SecurityPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Security />
    </Suspense>
  );
}

function Security() {
  // The proxy and the admin layout send super admins here (`?setup=2fa`) until two-step verification is on.
  const setupFirst = useSearchParams().get('setup') === '2fa';
  return (
    <div className="space-y-6 pb-10">
      <TwoFactorPanel highlight={setupFirst} />
      <PasswordPanel />
      <SessionsPanel />
    </div>
  );
}

/* ---------- Password ---------- */

function PasswordPanel() {
  const { user } = useAuth();
  const t = useT();
  const [values, setValues] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(values.next, { email: user?.email, name: user?.name }, t);
    if (!values.current) return setErrors({ current: t('account.errCurrentPassword') });
    if (problem || !values.next) return setErrors({ next: problem ?? t('account.errNewPassword') });
    if (values.next !== values.confirm) return setErrors({ confirm: t('account.errMismatch') });
    setBusy(true);
    setErrors({});
    try {
      await api('/auth/me', { method: 'PATCH', body: { currentPassword: values.current, newPassword: values.next } });
      setValues({ current: '', next: '', confirm: '' });
      toast.success(t('account.passwordChanged'));
      window.dispatchEvent(new Event('krama:sessions-changed'));
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors({ current: err.fields.currentPassword ?? '', next: err.fields.newPassword ?? '' });
      else toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Reveal className="rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-8">
      <h2 className="text-xl font-semibold tracking-tight">{t('account.password')}</h2>
      <p className="mt-1 text-[14px] text-stone">{t('account.passwordBody')}</p>
      <form onSubmit={save} noValidate className="mt-6 grid gap-3 lg:grid-cols-3">
        <Field label={t('account.currentPassword')} type="password" autoComplete="current-password" value={values.current} onChange={set('current')} error={errors.current || undefined} />
        <div>
          <Field label={t('account.newPassword')} type="password" autoComplete="new-password" value={values.next} onChange={set('next')} error={errors.next || undefined} />
          <PasswordStrength password={values.next} email={user?.email} name={user?.name} className="mt-2" />
        </div>
        <Field label={t('account.confirmNewPassword')} type="password" autoComplete="new-password" value={values.confirm} onChange={set('confirm')} error={errors.confirm} />
        <div className="lg:col-span-3">
          <Button type="submit" variant="outline" loading={busy} className="w-full sm:w-auto">
            {t('account.changePassword')}
          </Button>
        </div>
      </form>
    </Reveal>
  );
}

/* ---------- Two-factor ---------- */

function TwoFactorPanel({ highlight }: { highlight: boolean }) {
  const { user, setUser } = useAuth();
  const t = useT();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [setup, setSetup] = useState<{ qrDataUrl: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<'disable' | 'regenerate' | null>(null);
  const [justEnabled, setJustEnabled] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);

  const load = useCallback(() => api<TwoFactorStatus>('/auth/2fa').then(setStatus).catch(() => undefined), []);
  useEffect(() => {
    load();
  }, [load]);

  // Sent here to set up two-step verification: bring the panel into view once it has loaded.
  useEffect(() => {
    if (!highlight || !status || scrolled.current) return;
    scrolled.current = true;
    if (!status.enabled) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [highlight, status]);

  const start = async () => {
    setBusy(true);
    try {
      setSetup(await api('/auth/2fa/setup', { method: 'POST' }));
      setCode('');
      setCodeError(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const enable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ user: User; backupCodes: string[] }>('/auth/2fa/enable', { method: 'POST', body: { code } });
      setUser(r.user);
      setCodes(r.backupCodes);
      setSetup(null);
      setJustEnabled(true);
      setStatus((s) => s && { ...s, enabled: true, backupCodesRemaining: r.backupCodes.length });
      load();
    } catch (err) {
      setCodeError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <Skeleton className="h-48" />;

  const canAdmin = !!user?.permissions.includes('admin:access');
  // Required for this role (super admin) and not on yet: explain why and what to do.
  const explain = !status.enabled && (status.required || !!user?.twoFactorSetupRequired);
  // Just finished the required setup: point straight back to the back office.
  const showDone = status.enabled && status.required && canAdmin && (justEnabled || highlight);
  const stepsDone = setup ? (code.length > 0 ? 2 : 1) : 0;

  return (
    <Reveal className={cn('rounded-[var(--radius-panel)] p-5 transition-shadow sm:p-8', explain ? 'bg-white ring-2 ring-sage' : 'bg-white/60')}>
      <div ref={panelRef} id="two-factor" className="scroll-mt-28" aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
            {t('account.tfaTitle')} {status.enabled ? <Badge tone="sage">{t('account.on')}</Badge> : <Badge tone="warn">{t('account.off')}</Badge>}
          </h2>
          <p className="mt-1 max-w-xl text-[14px] text-stone">
            {status.enabled
              ? t(status.backupCodesRemaining === 1 ? 'account.tfaOnBodyOne' : 'account.tfaOnBody', { count: status.backupCodesRemaining })
              : t('account.tfaOffBody')}
          </p>
        </div>
        {status.enabled && user?.twoFactorRequired === false && (
          <Button size="sm" variant="outline" onClick={() => setDialog('disable')}>
            {t('account.turnOff')}
          </Button>
        )}
      </div>

      {explain && (
        <TwoFactorRequired done={stepsDone} className="mt-5">
          {!setup && (
            <Button variant="light" className="mt-5 w-full sm:w-auto" onClick={start} loading={busy}>
              <ShieldCheck className="h-4 w-4" /> {t('account.setUpTfa')}
            </Button>
          )}
        </TwoFactorRequired>
      )}

      <AnimatePresence>
        {showDone && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            role="status"
            className="mt-5 flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] bg-sage/15 p-5"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sage text-white">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1 basis-52">
              <p className="font-semibold">{t('account.tfaDoneTitle')}</p>
              <p className="text-[14px] text-stone">{t('account.tfaDoneBody')}</p>
            </div>
            <ButtonLink href="/admin" className="w-full sm:w-auto">
              {t('account.openBackOffice')} <ArrowRight className="h-4 w-4" />
            </ButtonLink>
          </motion.div>
        )}
      </AnimatePresence>

      {status.enabled ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setDialog('regenerate')}>
            <KeyRound className="h-4 w-4" /> {t('account.newBackupCodes')}
          </Button>
          {canAdmin && !showDone && (
            <ButtonLink href="/admin" size="sm">
              {t('account.goToBackOffice')}
            </ButtonLink>
          )}
        </div>
      ) : setup ? (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element -- generated QR as a data URL */}
          <img src={setup.qrDataUrl} alt={t('account.qrAlt')} width={220} height={220} className="mx-auto h-auto w-full max-w-[220px] rounded-2xl bg-white p-2 md:mx-0" />
          <form onSubmit={enable} noValidate className="min-w-0 space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5 text-[14px] text-ink-soft">
              <li>{t('account.setupScan')}</li>
              <li>
                {t('account.setupKey')} <code className="block break-all pt-1 font-mono text-[13px] tracking-wider text-ink">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
              </li>
              <li>{t('account.setupType')}</li>
            </ol>
            <Field
              label={t('account.sixDigitCode')}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              error={codeError ?? undefined}
            />
            <div className="flex gap-2">
              <Button type="submit" loading={busy} disabled={code.length !== 6} className="flex-1 sm:flex-none">
                {t('account.turnOn')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setSetup(null)}>
                {t('cancel')}
              </Button>
            </div>
          </form>
        </motion.div>
      ) : (
        !explain && (
          <Button className="mt-5" onClick={start} loading={busy}>
            <ShieldCheck className="h-4 w-4" /> {t('account.setUpTfa')}
          </Button>
        )
      )}

      <BackupCodes codes={codes} onClose={() => setCodes(null)} />
      <TwoFactorDialog
        mode={dialog}
        onClose={() => setDialog(null)}
        onDone={(r) => {
          if (r.user) setUser(r.user);
          if (r.backupCodes) setCodes(r.backupCodes);
          setDialog(null);
          load();
        }}
      />
    </Reveal>
  );
}

function BackupCodes({ codes, onClose }: { codes: string[] | null; onClose: () => void }) {
  const t = useT();
  const text = codes ? `${t('account.backupFileTitle')}\n${t('account.backupFileNote')}\n\n${codes.join('\n')}\n` : '';
  return (
    <Modal open={!!codes} onClose={onClose} label={t('account.backupCodes')} className="max-w-md p-6 sm:p-7">
      <h3 className="pr-10 text-xl font-semibold tracking-tight">{t('account.saveBackupTitle')}</h3>
      <p className="mt-2 text-[14px] text-stone">{t('account.saveBackupBody')}</p>
      <ul className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-paper p-4 font-mono text-[14px] tracking-wider sm:text-[15px]">
        {codes?.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigator.clipboard.writeText(text).then(() => toast.success(t('account.copied')), () => toast.error(t('account.copyFailed')))}
        >
          <Copy className="h-4 w-4" /> {t('account.copy')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
            const a = Object.assign(document.createElement('a'), { href: url, download: 'krama-backup-codes.txt' });
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download className="h-4 w-4" /> {t('account.download')}
        </Button>
        <Button size="sm" className="w-full sm:ml-auto sm:w-auto" onClick={onClose}>
          {t('account.savedThem')}
        </Button>
      </div>
    </Modal>
  );
}

function TwoFactorDialog({
  mode,
  onClose,
  onDone,
}: {
  mode: 'disable' | 'regenerate' | null;
  onClose: () => void;
  onDone: (r: { user?: User; backupCodes?: string[] }) => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setPassword('');
    setCode('');
    setError(null);
  }, [mode]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const proof = /^\d{6}$/.test(code) ? { code } : { backupCode: code };
    try {
      onDone(
        mode === 'disable'
          ? await api<{ user: User }>('/auth/2fa/disable', { method: 'POST', body: { password, ...proof } })
          : await api<{ backupCodes: string[] }>('/auth/2fa/backup-codes', { method: 'POST', body: proof }),
      );
      toast.success(mode === 'disable' ? t('account.tfaOffToast') : t('account.backupRegenerated'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={!!mode}
      title={mode === 'disable' ? t('account.tfaOffConfirmTitle') : t('account.regenTitle')}
      body={mode === 'disable' ? t('account.tfaOffConfirmBody') : t('account.regenBody')}
      confirmLabel={mode === 'disable' ? t('account.turnOff') : t('account.createCodes')}
      tone={mode === 'disable' ? 'danger' : 'primary'}
      loading={busy}
      onConfirm={submit}
      onClose={onClose}
    >
      <div className="mt-4 space-y-3">
        {mode === 'disable' && <Field label={t('account.password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        <Field label={t('account.authOrBackupCode')} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} error={error ?? undefined} />
      </div>
    </ConfirmDialog>
  );
}

/* ---------- Sessions ---------- */

function SessionsPanel() {
  const { logout, logoutEverywhere } = useAuth();
  const { t, locale } = useLocale();
  const router = useRouter();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<{ sessions: SessionRow[] }>('/auth/sessions').then((r) => setSessions(r.sessions)).catch(() => setSessions([])), []);
  useEffect(() => {
    load();
    window.addEventListener('krama:sessions-changed', load);
    return () => window.removeEventListener('krama:sessions-changed', load);
  }, [load]);

  const revoke = async (s: SessionRow) => {
    if (s.current) {
      await logout();
      router.push('/login');
      return;
    }
    try {
      await api(`/auth/sessions/${s.id}`, { method: 'DELETE' });
      setSessions((list) => list?.filter((x) => x.id !== s.id) ?? null);
      toast.success(t('account.signedOutDevice', { device: s.device ?? t('account.thatDevice') }), { description: t('account.signedOutDeviceBody') });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const everywhere = async () => {
    setBusy(true);
    try {
      await logoutEverywhere();
      toast.success(t('account.signedOutAll'), { description: t('account.signedOutAllBody') });
      router.push('/login');
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Reveal delay={0.08} className="rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 basis-64 flex-1">
          <h2 className="text-xl font-semibold tracking-tight">{t('account.whereSignedIn')}</h2>
          <p className="mt-1 text-[14px] text-stone">{t('account.whereSignedInBody')}</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setConfirmAll(true)}>
          <LogOut className="h-4 w-4" /> {t('account.signOutAll')}
        </Button>
      </div>
      {!sessions ? (
        <Skeleton className="mt-5 h-32" />
      ) : (
        <ul className="mt-5 divide-y divide-ink/5">
          <AnimatePresence initial={false}>
            {sessions.map((s) => (
              <motion.li key={s.id} layout exit={{ opacity: 0, x: 40 }} className="flex items-center gap-3 py-3 sm:gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/80">
                  {/iPhone|iPad|Android/.test(s.device ?? '') ? <Smartphone className="h-5 w-5 text-stone" /> : <Laptop className="h-5 w-5 text-stone" />}
                </span>
                <span className="min-w-0 flex-1 text-[14px]">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 break-words font-medium">
                    {s.device ?? t('account.unknownDevice')} {s.current && <Badge tone="sage">{t('account.thisDevice')}</Badge>}
                  </span>
                  <span className="text-[12px] text-stone">
                    {s.current ? t('account.activeNow') : ago(s.lastUsedAt, t, locale)}
                    {s.ip && ` · ${s.ip.replace(/^::ffff:/, '')}`} ·{' '}
                    {t('account.signedInOn', { date: new Date(s.createdAt).toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'short' }) })}
                  </span>
                </span>
                {s.current ? (
                  <SignOutButton className="inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-medium hover:bg-black/5 sm:px-4">{t('signOut')}</SignOutButton>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => revoke(s)} className="shrink-0">
                    {t('account.revoke')}
                  </Button>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      <ConfirmDialog
        open={confirmAll}
        title={t('account.signOutAllTitle')}
        body={t('account.signOutAllBody')}
        confirmLabel={t('account.signOutEverywhere')}
        tone="danger"
        loading={busy}
        onConfirm={everywhere}
        onClose={() => setConfirmAll(false)}
      />
      <p className="mt-4 text-[12px] text-stone">
        {rich(t('account.forgotPrompt'), {
          link: (
            <Link href="/forgot-password" className="underline underline-offset-2">
              {t('account.resetByEmail')}
            </Link>
          ),
        })}
      </p>
    </Reveal>
  );
}
