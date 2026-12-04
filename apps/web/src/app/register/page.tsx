import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AuthForm } from '@/components/account/AuthForm';
import { getT } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('account.metaCreateAccount') };
}

export default function RegisterPage() {
  return (
    <Suspense>
      <AuthForm mode="register" />
    </Suspense>
  );
}
