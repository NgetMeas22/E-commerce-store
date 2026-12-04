'use client';

import { Button } from '@/components/ui/Button';
import { useT } from '@/components/providers/LocaleProvider';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  const t = useT();
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 pt-24 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{t('home.error.title')}</h1>
      <p className="mt-3 max-w-md text-stone">{t('home.error.body')}</p>
      <Button className="mt-8" onClick={reset}>
        {t('retry')}
      </Button>
    </div>
  );
}
