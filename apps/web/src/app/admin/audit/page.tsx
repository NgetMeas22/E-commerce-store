'use client';

import { Suspense, useState } from 'react';
import type { Pagination, Role } from '@/lib/types';
import type { Locale, TranslationKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Drawer } from '@/components/ui/Overlay';
import { Skeleton } from '@/components/ui/Misc';
import { useLocale } from '@/components/providers/LocaleProvider';
import { DataTable, DateRange, FilterSelect, PageHeader, Pager, SearchBox, Toolbar, dateLocale, roleLabel, useAdminList, useListParams, type Column } from '@/components/admin/AdminKit';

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
const GROUPS: [string, TranslationKey][] = [
  ['auth', 'admin.audit.group.auth'],
  ['user', 'admin.audit.group.user'],
  ['product', 'admin.audit.group.product'],
  ['inventory', 'admin.audit.group.inventory'],
  ['order', 'admin.audit.group.order'],
];
const ALERTS = new Set(['auth.locked', 'auth.refresh_reuse', 'auth.login_failed']);
const TONE: Record<string, string> = {
  auth: 'bg-sky-100 text-sky-800',
  user: 'bg-violet-100 text-violet-800',
  product: 'bg-amber-100 text-amber-800',
  inventory: 'bg-sage/20 text-sage-deep',
  order: 'bg-ink/10 text-ink/70',
};
const when = (d: string, locale: Locale) => new Date(d).toLocaleString(dateLocale(locale), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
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
  const { t, locale } = useLocale();
  const [params, set] = useListParams(DEFAULTS);
  const { data, loading, error } = useAdminList<AuditList>('/admin/audit', params);
  const [open, setOpen] = useState<Entry | null>(null);

  const columns: Column<Entry>[] = [
    { key: 'when', header: t('admin.audit.when'), sort: 'created', className: 'whitespace-nowrap text-stone', cell: (e) => when(e.createdAt, locale) },
    {
      key: 'who',
      header: t('admin.word.who'),
      cell: (e) =>
        e.actorEmail ? (
          <>
            <span className="block max-w-[220px] truncate font-medium">{e.actorEmail}</span>
            {e.actorRole && <span className="text-[12px] text-stone">{roleLabel(t, e.actorRole)}</span>}
          </>
        ) : (
          <span className="whitespace-nowrap text-stone">{t('admin.word.notSignedIn')}</span>
        ),
    },
    { key: 'action', header: t('admin.audit.action'), cell: (e) => <ActionPill action={e.action} /> },
    { key: 'what', header: t('admin.audit.what'), cell: (e) => <span className="line-clamp-2 max-w-[460px]">{e.summary}</span> },
    { key: 'ip', header: t('admin.audit.ip'), className: 'whitespace-nowrap font-mono text-[12px] text-stone', cell: (e) => cleanIp(e.ip) },
  ];

  return (
    <div className="pb-10">
      <PageHeader title={t('admin.audit.title')} description={t('admin.audit.description')} />
      <Toolbar>
        <SearchBox value={params.q} onChange={(q) => set({ q })} placeholder={t('admin.audit.search')} />
        <SearchBox value={params.actor} onChange={(actor) => set({ actor })} placeholder={t('admin.audit.filterEmail')} />
        <FilterSelect label={t('admin.audit.action')} value={params.action} onChange={(action) => set({ action })}>
          <option value="">{t('admin.audit.allActivity')}</option>
          <optgroup label={t('admin.audit.areas')}>
            {GROUPS.map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </optgroup>
          <optgroup label={t('admin.audit.exact')}>
            {data?.actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </optgroup>
        </FilterSelect>
        <DateRange from={params.from} to={params.to} onChange={set} />
      </Toolbar>
      {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      <DataTable
        label={t('admin.audit.title')}
        columns={columns}
        rows={data?.entries}
        rowKey={(e) => e.id}
        loading={loading}
        sort="created"
        dir={params.dir}
        onSort={(_, dir) => set({ dir })}
        onRowClick={setOpen}
        minWidth={860}
        empty={t('admin.audit.noMatch')}
      />
      <Pager pagination={data?.pagination} onPage={(page) => set({ page: String(page) })} onLimit={(limit) => set({ limit: String(limit) })} />

      <Drawer open={!!open} onClose={() => setOpen(null)} title={t('admin.audit.detailsTitle')}>
        {open && (
          <div className="space-y-5 text-[14px]">
            <div>
              <ActionPill action={open.action} />
              <p className="mt-3 text-[16px] font-medium leading-snug">{open.summary}</p>
              <p className="mt-1 text-stone">{new Date(open.createdAt).toLocaleString(dateLocale(locale), { dateStyle: 'full', timeStyle: 'medium' })}</p>
            </div>
            <dl className="grid grid-cols-[minmax(90px,auto)_1fr] gap-x-3 gap-y-2 rounded-2xl bg-white/70 p-4">
              {[
                [t('admin.word.who'), open.actorEmail ? `${open.actorEmail}${open.actorRole ? ` (${roleLabel(t, open.actorRole)})` : ''}` : t('admin.word.notSignedIn')],
                [t('admin.audit.record'), open.entityType ? `${open.entityType}${open.entityId ? ` · ${open.entityId}` : ''}` : '—'],
                [t('admin.audit.ipAddress'), cleanIp(open.ip)],
                [t('admin.audit.browser'), open.userAgent ?? '—'],
                [t('admin.audit.requestId'), open.requestId ?? '—'],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-stone">{k}</dt>
                  <dd className="break-all">{v}</dd>
                </div>
              ))}
            </dl>
            {open.metadata != null && (
              <div>
                <p className="eyebrow mb-2 text-stone">{t('admin.word.details')}</p>
                <pre className="max-h-80 overflow-auto rounded-2xl bg-ink p-4 font-mono text-[12px] leading-relaxed text-paper">{JSON.stringify(open.metadata, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
