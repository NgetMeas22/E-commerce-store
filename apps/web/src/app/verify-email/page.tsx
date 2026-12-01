'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MailCheck, MailWarning } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { AuthCard } from '@/components/account/AuthCard';
import { ButtonLink, Spinner } from '@/components/ui/Button';

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}

function VerifyEmail() {
  const token = useSearchParams().get('token') ?? '';
  const { user, reload } = useAuth();
  const [state, setState] = useState<'working' | 'done' | 'failed'>(token ? 'working' : 'failed');
  const started = useRef(false);

  useEffect(() => {
    // Tokens are single-use, so only send it once (React may run effects twice in development).
    if (!token || started.current) return;
    started.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(() => {
        setState('done');
        reload();
      })
      .catch(() => setState('failed'));
  }, [token, reload]);

  if (state === 'working') {
    return (
      <AuthCard icon={<Spinner className="h-6 w-6" />} title="Confirming…">
        <p className="text-[14px] text-stone">One moment.</p>
      </AuthCard>
    );
  }
  if (state === 'done') {
    return (
      <AuthCard icon={<MailCheck className="h-6 w-6 text-sage-deep" />} title="Email confirmed" intro="Thanks. Your email address is verified.">
        <ButtonLink href={user ? '/account' : '/login'} size="lg" className="w-full">
          {user ? 'Go to your account' : 'Sign in'}
        </ButtonLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      icon={<MailWarning className="h-6 w-6 text-danger" />}
      title="Link not valid"
      intro="This confirmation link is invalid, already used, or expired. You can send a new one from your account page."
    >
      <ButtonLink href="/account" size="lg" className="w-full">
        Go to your account
      </ButtonLink>
    </AuthCard>
  );
}
