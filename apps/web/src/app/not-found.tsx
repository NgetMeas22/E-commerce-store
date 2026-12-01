import { ButtonLink } from '@/components/ui/Button';

export default function NotFound() {
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center px-6 pt-24 text-center">
      <p className="display text-[clamp(120px,24vw,280px)] text-ink/10">404</p>
      <h1 className="-mt-6 text-3xl font-semibold tracking-tight">This hanger is empty</h1>
      <p className="mt-3 max-w-sm text-stone">The page you’re looking for has moved or never existed. The rest of the rail is still here.</p>
      <div className="mt-8 flex gap-3">
        <ButtonLink href="/shop">Browse the shop</ButtonLink>
        <ButtonLink href="/" variant="outline">
          Go home
        </ButtonLink>
      </div>
    </div>
  );
}
