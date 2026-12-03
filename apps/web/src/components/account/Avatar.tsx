'use client';

import Image from 'next/image';
import { uploadLoader } from '@/lib/media';
import { cn } from '@/lib/utils';

export function Avatar({ name, url, className }: { name: string; url?: string | null; className?: string }) {
  const label = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
  return (
    <span className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-sage text-[12px] font-semibold text-paper', className)}>
      {url ? <Image src={url} alt="" fill sizes="64px" loader={uploadLoader} className="object-cover" /> : label}
    </span>
  );
}
