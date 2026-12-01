'use client';

import Link from 'next/link';
import { useState } from 'react';
import { KeyRound, MailCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { AuthCard } from '@/components/account/AuthCard';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address');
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
        title="Check your email"
        intro={
          <>
            If there’s an account for <strong className="text-ink">{email.trim()}</strong>, we’ve sent a link to reset the password. It works once, for 30 minutes.
          </>
        }
      >
        <p className="text-[13px] text-stone">
          Nothing arrived? Check spam, or{' '}
          <button type="button" onClick={() => setSent(false)} className="font-medium text-ink underline underline-offset-2">
            try again
          </button>
          .
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard icon={<KeyRound className="h-6 w-6 text-sage-deep" />} title="Forgot password?" intro="Enter your email and we’ll send you a link to choose a new one.">
      <form onSubmit={submit} noValidate className="space-y-3">
        <Field label="Email" type="email" autoComplete="email" inputMode="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={error ?? undefined} />
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-stone">
        Remembered it?{' '}
        <Link href="/login" className="font-medium text-ink underline underline-offset-2">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
