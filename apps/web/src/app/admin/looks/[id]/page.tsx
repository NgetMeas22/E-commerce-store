'use client';

import { use } from 'react';
import { LookBuilder } from '@/components/admin/LookBuilder';

/** `/admin/looks/new` builds an outfit from one photo; `/admin/looks/<id>` edits one. */
export default function LookBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <LookBuilder key={id} id={id} />;
}
