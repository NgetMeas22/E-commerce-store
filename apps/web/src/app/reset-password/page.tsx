'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, LockKeyhole, TriangleAlert } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { passwordProblem } from '@/lib/password';
import { useT } from '@/components/providers/LocaleProvider';
import { AuthCard } from '@/components/account/AuthCard';
import { PasswordStrength } from '@/components/account/PasswordStrength';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}

function ResetPassword() {
  const token = useSearchParams().get('token') ?? '';
  const t = useT();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [state, setState] = useState<'form' | 'done' | 'invalid'>(token ? 'form' : 'invalid');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, {}, t) ?? (password ? null : t('account.errNewPassword'));
    if (problem) return setErrors({ password: problem });
    if (password !== confirm) return setErrors({ confirm: t('account.errMismatch') });
    setBusy(true);
    setErrors({});
    try {
      await api('/auth/reset', { method: 'POST', body: { token, password } });
      setState('done');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'TOKEN_INVALID') setState('invalid');
      else if (err instanceof ApiError && err.fields.password) setErrors({ password: err.fields.password });
      else setErrors({ form: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (state === 'done') {
    return (
      <AuthCard icon={<CheckCircle2 className="h-6 w-6 text-sage-deep" />} title={t('account.passwordChangedTitle')} intro={t('account.passwordChangedIntro')}>
        <ButtonLink href="/login" size="lg" className="w-full">
          {t('signIn')}
        </ButtonLink>
      </AuthCard>
    );
  }
  if (state === 'invalid') {
    return (
      <AuthCard icon={<TriangleAlert className="h-6 w-6 text-danger" />} title={t('account.linkExpired')} intro={t('account.linkExpiredIntro')}>
        <ButtonLink href="/forgot-password" size="lg" className="w-full">
          {t('account.sendNewLink')}
        </ButtonLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard icon={<LockKeyhole className="h-6 w-6 text-sage-deep" />} title={t('account.chooseNewPassword')}>
      <form onSubmit={submit} noValidate suppressHydrationWarning className="space-y-3">
        <Field label={t('account.newPassword')} type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        <PasswordStrength password={password} />
        <Field label={t('account.confirmNewPassword')} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        {errors.form && <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">{errors.form}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('account.saveNewPassword')}
        </Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-stone">
        <Link href="/login" className="inline-flex min-h-9 items-center underline-offset-2 hover:text-ink hover:underline">
          {t('account.backToSignIn')}
        </Link>
      </p>
    </AuthCard>
  );
}
