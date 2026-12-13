  'use client';

import Link from 'next/link';
import { useState } from 'react';
import { KeyRound, MailCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/components/providers/LocaleProvider';
import { AuthCard } from '@/components/account/AuthCard';
import { rich } from '@/components/account/rich';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';

export default function ForgotPasswordPage() {
  const t = useT();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('account.errEmail'));
    setBusy(true);
    setError(null);
    try {
      await api('/auth/forgot', { method: 'POST', body: { email: email.trim() } });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthCard
        icon={<MailCheck className="h-6 w-6 text-sage-deep" />}
        title={t('account.checkEmail')}
        intro={rich(t('account.resetSent'), { email: <strong className="break-all text-ink">{email.trim()}</strong> })}
      >
        <p className="text-[13px] text-stone">
          {rich(t('account.nothingArrived'), {
            retry: (
              <button type="button" onClick={() => setSent(false)} className="font-medium text-ink underline underline-offset-2">
                {t('account.tryAgain')}
              </button>
            ),
          })}
        </p>
      </AuthCard>
    );  
  }

  return (
    <AuthCard icon={<KeyRound className="h-6 w-6 text-sage-deep" />} title={t('account.forgotTitle')} intro={t('account.forgotIntro')}>
      <form onSubmit={submit} noValidate suppressHydrationWarning className="space-y-3">
        <Field label={t('account.email')} type="email" autoComplete="email" inputMode="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={error ?? undefined} />
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('account.sendResetLink')}
        </Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-stone">
        {rich(t('account.remembered'), {
          link: (
            <Link href="/login" className="font-medium text-ink underline underline-offset-2">
              {t('signIn')}
            </Link>
          ),
        })}
      </p>
    </AuthCard>
  );
}
