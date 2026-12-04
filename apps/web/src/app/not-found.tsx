import { ButtonLink } from '@/components/ui/Button';
import { getT } from '@/lib/i18n-server';

export default async function NotFound() {
  const { t } = await getT();
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center px-6 pt-24 text-center">
      <p className="display text-[clamp(120px,24vw,280px)] text-ink/10">404</p>
      <h1 className="-mt-6 text-3xl font-semibold tracking-tight">{t('home.notFound.title')}</h1>
      <p className="mt-3 max-w-sm text-stone">{t('home.notFound.body')}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink href="/shop">{t('home.notFound.browse')}</ButtonLink>
        <ButtonLink href="/" variant="outline">
          {t('home.notFound.home')}
        </ButtonLink>
      </div>
    </div>
  );
}
