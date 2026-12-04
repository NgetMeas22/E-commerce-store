'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MailCheck, MailWarning } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useT } from '@/components/providers/LocaleProvider';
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
  const t = useT();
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
      <AuthCard icon={<Spinner className="h-6 w-6" />} title={t('account.confirming')}>
        <p className="text-[14px] text-stone">{t('account.oneMoment')}</p>
      </AuthCard>
    );
  }
  if (state === 'done') {
    return (
      <AuthCard icon={<MailCheck className="h-6 w-6 text-sage-deep" />} title={t('account.emailConfirmed')} intro={t('account.emailConfirmedIntro')}>
        <ButtonLink href={user ? '/account' : '/login'} size="lg" className="w-full">
          {user ? t('account.goToAccount') : t('signIn')}
        </ButtonLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      icon={<MailWarning className="h-6 w-6 text-danger" />}
      title={t('account.linkInvalid')}
      intro={t('account.linkInvalidIntro')}
    >
      <ButtonLink href="/account" size="lg" className="w-full">
        {t('account.goToAccount')}
      </ButtonLink>
    </AuthCard>
  );
}
