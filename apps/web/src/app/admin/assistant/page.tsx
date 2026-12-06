'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { Check, Lightbulb, MessageCircleQuestion, ThumbsDown, ThumbsUp } from 'lucide-react';
import { api } from '@/lib/api';
import type { TranslationKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useLocale } from '@/components/providers/LocaleProvider';
import { PageHeader, Tabs, dateLocale } from '@/components/admin/AdminKit';
import { Skeleton } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';

/**
 * Krama insights: how people rate Krama's answers, and the questions it couldn't answer (most asked first), for the
 * storefront and the team assistant. Fix the cause (publish a policy, add a product), then mark it fixed.
 */

type Gap = { topic: string; scope: 'store' | 'admin'; reason: string; count: number; last: string; ids: string[] };
type Down = { id: string; scope: 'store' | 'admin'; question: string | null; answer: string | null; locale: string; tools: string[]; createdAt: string };
type Report = {
  days: number;
  ratings: { up: number; down: number; store: { up: number; down: number }; admin: { up: number; down: number } };
  gaps: Gap[];
  gapTotal: number;
  downs: Down[];
};

const RANGES: { value: string; label: TranslationKey }[] = [
  { value: '7', label: 'admin.dash.range.7d' },
  { value: '30', label: 'admin.dash.range.30d' },
  { value: '90', label: 'admin.dash.range.90d' },
];
const REASONS: Record<string, TranslationKey> = {
  policy_missing: 'admin.krama.reason.policy_missing',
  product_missing: 'admin.krama.reason.product_missing',
  not_supported: 'admin.krama.reason.not_supported',
  data_missing: 'admin.krama.reason.data_missing',
  other: 'admin.krama.reason.other',
};
const panel = 'rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-6';

export default function KramaInsightsPage() {
  const { t, locale } = useLocale();
  const [days, setDays] = useState('30');
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api<Report>('/admin/assistant/report', { params: { days } })
      .then((r) => {
        setData(r);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [days]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const resolve = async (body: { gapIds?: string[]; feedbackIds?: string[] }, done: TranslationKey) => {
    // Hide it at once; the reload confirms.
    setData((d) => d && { ...d, gaps: d.gaps.filter((g) => !g.ids.some((id) => body.gapIds?.includes(id))), downs: d.downs.filter((x) => !body.feedbackIds?.includes(x.id)) });
    try {
      await api('/admin/assistant/resolve', { method: 'POST', body });
      toast.success(t(done));
    } catch {
      toast.error(t('admin.krama.resolveFailed'));
    }
    load();
  };

  const when = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'short' });
  const rated = data ? data.ratings.up + data.ratings.down : 0;
  const helpfulPct = data && rated ? Math.round((data.ratings.up / rated) * 100) : null;

  return (
    <div className="pb-24">
      <PageHeader title={t('admin.krama.title')} description={t('admin.krama.description')} />
      <Tabs layoutId="krama-range" value={days} onChange={setDays} items={RANGES.map((r) => ({ value: r.value, label: t(r.label) }))} />

      {failed && <p className="mt-6 text-[14px] text-danger">{t('admin.krama.loadFailed')}</p>}

      {/* Figures */}
      <div className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label={t('admin.krama.rated')} value={data ? String(rated) : null} />
        <Stat label={t('admin.krama.helpful')} value={data ? (helpfulPct === null ? '—' : `${helpfulPct}%`) : null} sub={data ? t('admin.krama.helpfulCount', { count: data.ratings.up }) : undefined} icon={ThumbsUp} tone="text-sage-deep" />
        <Stat
          label={t('admin.krama.notHelpful')}
          value={data ? String(data.ratings.down) : null}
          sub={data ? `${t('admin.krama.store')} ${data.ratings.store.down} · ${t('admin.krama.team')} ${data.ratings.admin.down}` : undefined}
          icon={ThumbsDown}
          tone="text-danger"
        />
        <Stat label={t('admin.krama.unanswered')} value={data ? String(data.gapTotal) : null} icon={MessageCircleQuestion} tone="text-amber-700" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        {/* Unanswered questions */}
        <section className={panel}>
          <h2 className="text-lg font-semibold tracking-tight">{t('admin.krama.gapsTitle')}</h2>
          <p className="text-[13px] text-stone">{t('admin.krama.gapsHint')}</p>
          {!data ? (
            <ListSkeleton />
          ) : data.gaps.length === 0 ? (
            <Empty text={t('admin.krama.gapsEmpty')} />
          ) : (
            <ul className="mt-4 space-y-1">
              <AnimatePresence initial={false}>
                {data.gaps.map((g, i) => (
                  <motion.li
                    key={`${g.scope}:${g.topic}`}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.03 } }}
                    exit={{ opacity: 0, x: 24 }}
                    className="group -mx-2 flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-white/80"
                  >
                    <span className="flex h-9 min-w-9 items-center justify-center rounded-xl bg-amber-100 px-2 text-[13px] font-semibold tabular-nums text-amber-800" title={t('admin.krama.asked', { count: g.count })}>
                      {g.count}×
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium first-letter:uppercase">{g.topic}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone">
                        <ScopeBadge scope={g.scope} />
                        <span>{t(REASONS[g.reason] ?? 'admin.krama.reason.other')}</span>
                        <span aria-hidden>·</span>
                        <span>{when(g.last)}</span>
                      </span>
                    </span>
                    <Button size="sm" variant="outline" className="shrink-0" onClick={() => void resolve({ gapIds: g.ids }, 'admin.krama.fixed')}>
                      <Check className="h-3.5 w-3.5" /> {t('admin.krama.markFixed')}
                    </Button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </section>

        {/* Answers rated not helpful */}
        <section className={panel}>
          <h2 className="text-lg font-semibold tracking-tight">{t('admin.krama.downsTitle')}</h2>
          <p className="text-[13px] text-stone">{t('admin.krama.downsHint')}</p>
          {!data ? (
            <ListSkeleton />
          ) : data.downs.length === 0 ? (
            <Empty text={t('admin.krama.downsEmpty')} />
          ) : (
            <ul className="mt-4 space-y-3">
              <AnimatePresence initial={false}>
                {data.downs.map((d) => (
                  <motion.li key={d.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} className="rounded-2xl bg-white/80 p-4">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone">
                      <ScopeBadge scope={d.scope} />
                      <span>{d.locale === 'km' ? 'ខ្មែរ' : 'English'}</span>
                      <span aria-hidden>·</span>
                      <span>{when(d.createdAt)}</span>
                      {d.tools.length > 0 && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="font-mono text-[10px]">{[...new Set(d.tools)].join(', ')}</span>
                        </>
                      )}
                    </div>
                    {d.question && (
                      <p className="mt-2.5 text-[13px]">
                        <span className="mr-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone">{t('admin.krama.question')}</span>
                        {d.question}
                      </p>
                    )}
                    {d.answer && (
                      <p className="mt-1.5 line-clamp-4 text-[13px] text-ink/70">
                        <span className="mr-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone">{t('admin.krama.answer')}</span>
                        {d.answer}
                      </p>
                    )}
                    <div className="mt-3 flex justify-end">
                      <Button size="sm" variant="outline" onClick={() => void resolve({ feedbackIds: [d.id] }, 'admin.krama.reviewed')}>
                        <Check className="h-3.5 w-3.5" /> {t('admin.krama.markReviewed')}
                      </Button>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </section>
      </div>

      {/* How to fix gaps */}
      <section className={cn(panel, 'mt-4')}>
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Lightbulb className="h-5 w-5 text-amber-600" /> {t('admin.krama.tipsTitle')}
        </h2>
        <ul className="mt-3 grid gap-3 text-[13px] leading-relaxed text-ink/80 md:grid-cols-3">
          {(['admin.krama.tipPolicy', 'admin.krama.tipProduct', 'admin.krama.tipFeature'] as const).map((k) => (
            <li key={k} className="rounded-2xl bg-white/70 p-4">
              {t(k)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, sub, icon: Icon, tone }: { label: string; value: string | null; sub?: string; icon?: typeof ThumbsUp; tone?: string }) {
  return (
    <div className={panel}>
      <p className="flex items-center gap-1.5 text-[13px] text-stone">
        {Icon && <Icon className={cn('h-4 w-4', tone)} />} {label}
      </p>
      {value === null ? <Skeleton className="mt-2 h-8 w-16" /> : <p className="mt-1 text-[30px] font-semibold tabular-nums tracking-tight">{value}</p>}
      {sub && <p className="text-[12px] text-stone">{sub}</p>}
    </div>
  );
}

function ScopeBadge({ scope }: { scope: 'store' | 'admin' }) {
  const { t } = useLocale();
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', scope === 'store' ? 'bg-sage/15 text-sage-deep' : 'bg-ink/10 text-ink')}>
      {t(scope === 'store' ? 'admin.krama.store' : 'admin.krama.team')}
    </span>
  );
}

const Empty = ({ text }: { text: string }) => <p className="py-10 text-center text-[14px] text-stone">{text}</p>;

function ListSkeleton() {
  return (
    <div className="mt-4 space-y-3">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12 w-full rounded-2xl" />
      ))}
    </div>
  );
}
