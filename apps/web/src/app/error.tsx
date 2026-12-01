'use client';

import { Button } from '@/components/ui/Button';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 pt-24 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Something slipped off the hanger</h1>
      <p className="mt-3 max-w-md text-stone">We couldn’t load this page. Check that the API is running, then try again.</p>
      <Button className="mt-8" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
