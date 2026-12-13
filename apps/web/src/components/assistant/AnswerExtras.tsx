'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import { Boxes, Check, Eye, EyeOff, Package, ThumbsDown, ThumbsUp } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { can, type OrderStatus, type Permission } from '@/lib/types';
import type { Translate } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { statusLabel } from '@/components/account/StatusPill';
import { Button } from '@/components/ui/Button';

/**
 * What goes under one of Krama's answers: cards for the changes it prepared (team only) and a thumbs up / down.
 * A change happens only when the person presses Confirm: the browser then calls the normal admin endpoint, so the
 * same permission checks, validation and audit log apply as when they do it by hand.
 */

export type ProposedAction = (
  | { id: string; kind: 'order_status'; orderId: string; orderNumber: string; from: OrderStatus; to: OrderStatus }
  | { id: string; kind: 'set_stock'; variantId: string; product: string; color: string; size: string; sku: string; from: number; to: number }
  | { id: string; kind: 'product_visibility'; productId: string; product: string; from: boolean; to: boolean }
) & { state?: 'done' | 'dismissed' };

const NEEDS: Record<ProposedAction['kind'], Permission> = { order_status: 'orders:manage', set_stock: 'inventory:write', product_visibility: 'products:write' };

function apply(a: ProposedAction) {
  switch (a.kind) {
    case 'order_status':
      return api(`/admin/orders/${a.orderId}`, { method: 'PATCH', body: { status: a.to } });
    case 'set_stock':
      return api(`/admin/inventory/${a.variantId}`, { method: 'PATCH', body: { stock: a.to, from: a.from } });
    case 'product_visibility':
      return api('/admin/products/bulk', { method: 'POST', body: { ids: [a.productId], action: a.to ? 'activate' : 'archive' } });
  }
}

function describe(a: ProposedAction, t: Translate) {
  switch (a.kind) {
    case 'order_status':
      return { icon: Package, title: t('assistant.actionOrder', { number: a.orderNumber }), detail: `${statusLabel(a.from, t)} → ${statusLabel(a.to, t)}` };
    case 'set_stock':
      return { icon: Boxes, title: a.product, detail: t('assistant.actionStock', { variant: `${a.color} · ${a.size}`, from: a.from, to: a.to }) };
    case 'product_visibility':
      return { icon: a.to ? Eye : EyeOff, title: a.product, detail: t(a.to ? 'assistant.actionShow' : 'assistant.actionHide') };
  }
}

export function AnswerActions({ actions, onChange }: { actions: ProposedAction[]; onChange: (next: ProposedAction[]) => void }) {
  return (
    <div className="mt-2 space-y-2">
      {actions.map((a, i) => (
        <ActionCard key={a.id} action={a} index={i} onState={(state) => onChange(actions.map((x) => (x.id === a.id ? { ...x, state } : x)))} />
      ))}
    </div>
  );
}

function ActionCard({ action, index, onState }: { action: ProposedAction; index: number; onState: (s: 'done' | 'dismissed') => void }) {
  const { t } = useLocale();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allowed = !!user && can(user, NEEDS[action.kind]);
  const { icon: Icon, title, detail } = describe(action, t);

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await apply(action);
      onState('done');
      toast.success(t('assistant.actionDoneToast', { what: title }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('assistant.actionFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.08 * index, type: 'spring', stiffness: 360, damping: 30 }}
      className={cn(
        'max-w-[92%] rounded-2xl border bg-white/95 p-3.5 shadow-[0_10px_28px_-20px_rgba(30,26,20,.55)]',
        action.state === 'done' ? 'border-sage/50' : action.state === 'dismissed' ? 'border-ink/5 opacity-70' : 'border-ink/10',
      )}
    >
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-stone">
        <Icon className="h-3.5 w-3.5" /> {t('assistant.actionTitle')}
      </p>
      <p className="mt-1.5 text-[14px] font-medium leading-snug">{title}</p>
      <p className="text-[13px] tabular-nums text-ink/70">{detail}</p>
      {error && (
        <p role="alert" className="mt-2 text-[12px] text-danger">
          {error}
        </p>
      )}
      {action.state === 'done' ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-sage-deep">
          <Check className="h-3.5 w-3.5" /> {t('assistant.actionDone')}
        </p>
      ) : action.state === 'dismissed' ? (
        <p className="mt-2.5 text-[12px] text-stone">{t('assistant.actionDismissed')}</p>
      ) : allowed ? (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => void confirm()} loading={busy}>
            <Check className="h-4 w-4" /> {t('assistant.confirm')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onState('dismissed')} disabled={busy}>
            {t('assistant.dismiss')}
          </Button>
        </div>
      ) : (
        <p className="mt-2.5 text-[12px] text-stone">{t('assistant.actionNotAllowed')}</p>
      )}
    </motion.div>
  );
}

/** Thumbs up / down. Only a thumbs-down sends text (this question and answer; the API removes emails and phone numbers). */
export function RateAnswer({ scope, rating, question, answer, tools, onRated }: { scope: 'store' | 'admin'; rating?: 1 | -1; question: string; answer: string; tools?: string[]; onRated: (r: 1 | -1) => void }) {
  const { t, locale } = useLocale();
  const rate = (value: 1 | -1) => {
    onRated(value);
    api('/assistant/feedback', { method: 'POST', body: { scope, rating: value, locale, tools: tools ?? [], ...(value === -1 ? { question, answer } : {}) } }).catch(() => undefined);
  };
  if (rating) {
    return (
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="ml-1 mt-1 flex items-center gap-1 text-[11px] text-stone">
        {rating === 1 ? <ThumbsUp className="h-3 w-3" /> : <ThumbsDown className="h-3 w-3" />} {t(rating === 1 ? 'assistant.thanksUp' : 'assistant.thanksDown')}
      </motion.p>
    );
  }
  return (
    <div className="ml-0.5 mt-0.5 flex items-center text-stone/80">
      <button type="button" onClick={() => rate(1)} aria-label={t('assistant.helpful')} title={t('assistant.helpful')} className="flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-ink/5 hover:text-ink active:scale-90">
        <ThumbsUp className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={() => rate(-1)} aria-label={t('assistant.notHelpful')} title={t('assistant.notHelpfulHint')} className="flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-ink/5 hover:text-ink active:scale-90">
        <ThumbsDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
