'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { Copy, Download, KeyRound, Laptop, LogOut, ShieldAlert, ShieldCheck, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { api, ApiError, errorMessage } from '@/lib/api';
import { passwordProblem } from '@/lib/password';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PasswordStrength } from '@/components/account/PasswordStrength';
import { SignOutButton } from '@/components/account/SignOutButton';
import { ConfirmDialog } from '@/components/admin/AdminKit';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Badge, Reveal, Skeleton } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';

type SessionRow = { id: string; device: string | null; ip: string | null; createdAt: string; lastUsedAt: string; current: boolean };
type TwoFactorStatus = { enabled: boolean; required: boolean; backupCodesRemaining: number };

const ago = (d: string) => {
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 2) return 'Active now';
  if (mins < 60) return `${mins} minutes ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} hours ago`;
  return new Date(d).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

export default function SecurityPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Security />
    </Suspense>
  );
}

function Security() {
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
  const [values, setValues] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(values.next, { email: user?.email, name: user?.name });
    if (!values.current) return setErrors({ current: 'Enter your current password' });
    if (problem || !values.next) return setErrors({ next: problem ?? 'Choose a new password' });
    if (values.next !== values.confirm) return setErrors({ confirm: 'Passwords don’t match' });
    setBusy(true);
    setErrors({});
    try {
      await api('/auth/me', { method: 'PATCH', body: { currentPassword: values.current, newPassword: values.next } });
      setValues({ current: '', next: '', confirm: '' });
      toast.success('Password changed. Your other devices were signed out.');
      window.dispatchEvent(new Event('krama:sessions-changed'));
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors({ current: err.fields.currentPassword ?? '', next: err.fields.newPassword ?? '' });
      else toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Reveal className="rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-8">
      <h2 className="text-xl font-semibold tracking-tight">Password</h2>
      <p className="mt-1 text-[14px] text-stone">Changing it signs you out on every other device.</p>
      <form onSubmit={save} noValidate className="mt-6 grid gap-3 sm:grid-cols-3">
        <Field label="Current password" type="password" autoComplete="current-password" value={values.current} onChange={set('current')} error={errors.current || undefined} />
        <div>
          <Field label="New password" type="password" autoComplete="new-password" value={values.next} onChange={set('next')} error={errors.next || undefined} />
          <PasswordStrength password={values.next} email={user?.email} name={user?.name} className="mt-2" />
        </div>
        <Field label="Confirm new password" type="password" autoComplete="new-password" value={values.confirm} onChange={set('confirm')} error={errors.confirm} />
        <div className="sm:col-span-3">
          <Button type="submit" variant="outline" loading={busy}>
            Change password
          </Button>
        </div>
      </form>
    </Reveal>
  );
}

/* ---------- Two-factor ---------- */

function TwoFactorPanel({ highlight }: { highlight: boolean }) {
  const { user, setUser } = useAuth();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [setup, setSetup] = useState<{ qrDataUrl: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<'disable' | 'regenerate' | null>(null);

  const load = useCallback(() => api<TwoFactorStatus>('/auth/2fa').then(setStatus).catch(() => undefined), []);
  useEffect(() => {
    load();
  }, [load]);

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
      load();
    } catch (err) {
      setCodeError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <Skeleton className="h-48" />;

  return (
    <Reveal className={cn('rounded-[var(--radius-panel)] p-6 transition-shadow sm:p-8', highlight && !status.enabled ? 'bg-white ring-2 ring-sage' : 'bg-white/60')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            Two-factor authentication {status.enabled ? <Badge tone="sage">On</Badge> : <Badge tone="warn">Off</Badge>}
          </h2>
          <p className="mt-1 max-w-xl text-[14px] text-stone">
            {status.enabled
              ? `Signing in needs a code from your authenticator app. ${status.backupCodesRemaining} backup code${status.backupCodesRemaining === 1 ? '' : 's'} left.`
              : 'Protect your account with a 6-digit code from an app like Google Authenticator, Microsoft Authenticator or 1Password.'}
          </p>
        </div>
        {status.enabled && user?.twoFactorRequired === false && (
          <Button size="sm" variant="outline" onClick={() => setDialog('disable')}>
            Turn off
          </Button>
        )}
      </div>

      {highlight && !status.enabled && (
        <p className="mt-4 flex gap-2 rounded-2xl bg-ink px-4 py-3 text-[13px] text-paper">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-tag" /> Your role requires two-factor authentication before you can open the back office.
        </p>
      )}

      {status.enabled ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setDialog('regenerate')}>
            <KeyRound className="h-4 w-4" /> New backup codes
          </Button>
          {user?.permissions.includes('admin:access') && (
            <ButtonLink href="/admin" size="sm">
              Go to the back office
            </ButtonLink>
          )}
        </div>
      ) : setup ? (
        <div className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element -- generated QR as a data URL */}
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={220} height={220} className="rounded-2xl bg-white p-2" />
          <form onSubmit={enable} noValidate className="space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5 text-[14px] text-ink-soft">
              <li>Open your authenticator app and scan the QR code.</li>
              <li>
                Can’t scan? Enter this key: <code className="block break-all pt-1 font-mono text-[13px] tracking-wider text-ink">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
              </li>
              <li>Type the 6-digit code it shows.</li>
            </ol>
            <Field
              label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              error={codeError ?? undefined}
            />
            <div className="flex gap-2">
              <Button type="submit" loading={busy} disabled={code.length !== 6}>
                Turn on
              </Button>
              <Button type="button" variant="ghost" onClick={() => setSetup(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <Button className="mt-5" onClick={start} loading={busy}>
          <ShieldCheck className="h-4 w-4" /> Set up two-factor
        </Button>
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
  const text = codes ? `KRAMA backup codes\nEach code works once. Keep them somewhere safe.\n\n${codes.join('\n')}\n` : '';
  return (
    <Modal open={!!codes} onClose={onClose} label="Backup codes" className="max-w-md p-7">
      <h3 className="text-xl font-semibold tracking-tight">Save your backup codes</h3>
      <p className="mt-2 text-[14px] text-stone">If you lose your phone, each of these codes signs you in once. This is the only time they’re shown.</p>
      <ul className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-paper p-4 font-mono text-[15px] tracking-wider">
        {codes?.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigator.clipboard.writeText(text).then(() => toast.success('Copied'), () => toast.error('Copy failed'))}
        >
          <Copy className="h-4 w-4" /> Copy
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
            const a = Object.assign(document.createElement('a'), { href: url, download: 'krama-backup-codes.txt' });
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download className="h-4 w-4" /> Download
        </Button>
        <Button size="sm" className="ml-auto" onClick={onClose}>
          I’ve saved them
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
      toast.success(mode === 'disable' ? 'Two-factor authentication is off' : 'New backup codes created. The old ones no longer work.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={!!mode}
      title={mode === 'disable' ? 'Turn off two-factor?' : 'Create new backup codes?'}
      body={mode === 'disable' ? 'Your account will only be protected by your password.' : 'Your current backup codes will stop working.'}
      confirmLabel={mode === 'disable' ? 'Turn off' : 'Create codes'}
      tone={mode === 'disable' ? 'danger' : 'primary'}
      loading={busy}
      onConfirm={submit}
      onClose={onClose}
    >
      <div className="mt-4 space-y-3">
        {mode === 'disable' && <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        <Field label="Authenticator or backup code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} error={error ?? undefined} />
      </div>
    </ConfirmDialog>
  );
}

/* ---------- Sessions ---------- */

function SessionsPanel() {
  const { logout, logoutEverywhere } = useAuth();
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
      toast.success(`Signed out ${s.device ?? 'that device'}`, { description: 'That device will need to sign in again.' });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const everywhere = async () => {
    setBusy(true);
    try {
      await logoutEverywhere();
      toast.success('Signed out on every device', { description: 'Sign in again on the devices you still use.' });
      router.push('/login');
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Reveal delay={0.08} className="rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Where you’re signed in</h2>
          <p className="mt-1 text-[14px] text-stone">Don’t recognise a device? Sign it out and change your password.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setConfirmAll(true)}>
          <LogOut className="h-4 w-4" /> Sign out of all devices
        </Button>
      </div>
      {!sessions ? (
        <Skeleton className="mt-5 h-32" />
      ) : (
        <ul className="mt-5 divide-y divide-ink/5">
          <AnimatePresence initial={false}>
            {sessions.map((s) => (
              <motion.li key={s.id} layout exit={{ opacity: 0, x: 40 }} className="flex items-center gap-4 py-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/80">
                  {/iPhone|iPad|Android/.test(s.device ?? '') ? <Smartphone className="h-5 w-5 text-stone" /> : <Laptop className="h-5 w-5 text-stone" />}
                </span>
                <span className="min-w-0 flex-1 text-[14px]">
                  <span className="flex items-center gap-2 font-medium">
                    {s.device ?? 'Unknown device'} {s.current && <Badge tone="sage">This device</Badge>}
                  </span>
                  <span className="text-[12px] text-stone">
                    {s.current ? 'Active now' : ago(s.lastUsedAt)}
                    {s.ip && ` · ${s.ip.replace(/^::ffff:/, '')}`} · signed in {new Date(s.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}
                  </span>
                </span>
                {s.current ? (
                  <SignOutButton className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-medium hover:bg-black/5">Sign out</SignOutButton>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => revoke(s)}>
                    Revoke
                  </Button>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      <ConfirmDialog
        open={confirmAll}
        title="Sign out of all devices?"
        body="Every session ends, including this one. You’ll need to sign in again everywhere."
        confirmLabel="Sign out everywhere"
        tone="danger"
        loading={busy}
        onConfirm={everywhere}
        onClose={() => setConfirmAll(false)}
      />
      <p className="mt-4 text-[12px] text-stone">
        Forgot your password?{' '}
        <Link href="/forgot-password" className="underline underline-offset-2">
          Reset it by email
        </Link>
        .
      </p>
    </Reveal>
  );
}
