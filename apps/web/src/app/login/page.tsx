import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AuthForm } from '@/components/account/AuthForm';
import { getT } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('signIn') };
}

export default function LoginPage() {
  return (
    <Suspense>
      <AuthForm mode="login" />
    </Suspense>
  );
}
