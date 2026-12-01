'use client';

import { Suspense, useState } from 'react';
import type { Pagination, Role } from '@/lib/types';
import { ROLE_LABEL } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Drawer } from '@/components/ui/Overlay';
import { Skeleton } from '@/components/ui/Misc';
import { DataTable, FilterSelect, PageHeader, Pager, SearchBox, Toolbar, useAdminList, useListParams, type Column } from '@/components/admin/AdminKit';

type Entry = {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: Role | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
  metadata: unknown;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
};
type AuditList = { entries: Entry[]; pagination: Pagination; actions: string[] };

const DEFAULTS = { q: '', action: '', actor: '', from: '', to: '', dir: 'desc', page: '1', limit: '50' };
const GROUPS: [string, string][] = [
  ['auth', 'Sign-in & security'],
  ['user', 'Users & roles'],
  ['product', 'Products & prices'],
  ['inventory', 'Inventory'],
  ['order', 'Orders'],
];
const ALERTS = new Set(['auth.locked', 'auth.refresh_reuse', 'auth.login_failed']);
const TONE: Record<string, string> = {
  auth: 'bg-sky-100 text-sky-800',
  user: 'bg-violet-100 text-violet-800',
  product: 'bg-amber-100 text-amber-800',
  inventory: 'bg-sage/20 text-sage-deep',
  order: 'bg-ink/10 text-ink/70',
};
const dateInput = 'h-10 rounded-full border border-ink/10 bg-white/70 px-4 text-[13px] outline-none focus:ring-2 focus:ring-ink/15';
const when = (d: string) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const cleanIp = (ip: string | null) => ip?.replace(/^::ffff:/, '') ?? '—';

function ActionPill({ action }: { action: string }) {
  const tone = ALERTS.has(action) ? 'bg-danger/10 text-danger' : (TONE[action.split('.')[0]!] ?? 'bg-ink/5');
  return <span className={cn('inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 font-mono text-[11px] font-medium', tone)}>{action}</span>;
}

export default function AuditPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[600px]" />}>
      <AuditLog />
    </Suspense>
  );
}

function AuditLog() {
  const [params, set] = useListParams(DEFAULTS);
  const { data, loading, error } = useAdminList<AuditList>('/admin/audit', params);
  const [open, setOpen] = useState<Entry | null>(null);

  const columns: Column<Entry>[] = [
    { key: 'when', header: 'When', sort: 'created', className: 'whitespace-nowrap text-stone', cell: (e) => when(e.createdAt) },
    {
      key: 'who',
      header: 'Who',
      cell: (e) =>
        e.actorEmail ? (
          <>
            <span className="block max-w-[220px] truncate font-medium">{e.actorEmail}</span>
            {e.actorRole && <span className="text-[12px] text-stone">{ROLE_LABEL[e.actorRole]}</span>}
          </>
        ) : (
          <span className="text-stone">Not signed in</span>
        ),
    },
    { key: 'action', header: 'Action', cell: (e) => <ActionPill action={e.action} /> },
    { key: 'what', header: 'What happened', cell: (e) => <span className="line-clamp-2 max-w-[460px]">{e.summary}</span> },
    { key: 'ip', header: 'IP', className: 'whitespace-nowrap font-mono text-[12px] text-stone', cell: (e) => cleanIp(e.ip) },
  ];

  return (
    <div className="pb-10">
      <PageHeader title="Audit log" description="Every sign-in, role change, price and stock edit, and order status change: who did it, when, and from where." />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder="Search what happened" />
        <SearchBox value={params.actor} onChange={(actor) => set({ actor })} placeholder="Filter by email" />
        <FilterSelect label="Action" value={params.action} onChange={(action) => set({ action })}>
          <option value="">All activity</option>
          <optgroup label="Areas">
            {GROUPS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Exact action">
            {data?.actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </optgroup>
        </FilterSelect>
        <input type="date" aria-label="From date" value={params.from} max={params.to || undefined} onChange={(e) => set({ from: e.target.value })} className={dateInput} />
        <span className="text-[13px] text-stone">to</span>
        <input type="date" aria-label="To date" value={params.to} min={params.from || undefined} onChange={(e) => set({ to: e.target.value })} className={dateInput} />
      </Toolbar>
      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label="Audit log"
        columns={columns}
        rows={data?.entries}
        rowKey={(e) => e.id}
        loading={loading}
        sort="created"
        dir={params.dir}
        onSort={(_, dir) => set({ dir })}
        onRowClick={setOpen}
        minWidth={860}
        empty="No activity matches these filters."
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <Drawer open={!!open} onClose={() => setOpen(null)} title="Activity details">
        {open && (
          <div className="space-y-5 text-[14px]">
            <div>
              <ActionPill action={open.action} />
              <p className="mt-3 text-[16px] font-medium leading-snug">{open.summary}</p>
              <p className="mt-1 text-stone">{new Date(open.createdAt).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'medium' })}</p>
            </div>
            <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 rounded-2xl bg-white/70 p-4">
              {[
                ['Who', open.actorEmail ? `${open.actorEmail}${open.actorRole ? ` (${ROLE_LABEL[open.actorRole]})` : ''}` : 'Not signed in'],
                ['Record', open.entityType ? `${open.entityType}${open.entityId ? ` · ${open.entityId}` : ''}` : '—'],
                ['IP address', cleanIp(open.ip)],
                ['Browser', open.userAgent ?? '—'],
                ['Request ID', open.requestId ?? '—'],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-stone">{k}</dt>
                  <dd className="break-all">{v}</dd>
                </div>
              ))}
            </dl>
            {open.metadata != null && (
              <div>
                <p className="eyebrow mb-2 text-stone">Details</p>
                <pre className="max-h-80 overflow-auto rounded-2xl bg-ink p-4 font-mono text-[12px] leading-relaxed text-paper">{JSON.stringify(open.metadata, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
