'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { ProductDraft } from '@/lib/admin-types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';

/**
 * "Fill in with AI": sends the first photos to the API, which asks Claude to draft the listing.
 * The owner reviews everything and always sets the price themselves.
 */
export function AiAssist({ assetIds, onDraft, highlight }: { assetIds: string[]; onDraft: (draft: ProductDraft) => void; highlight?: boolean }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    api<{ enabled: boolean }>('/admin/ai/status')
      .then((r) => setEnabled(r.enabled))
      .catch(() => setEnabled(false));
  }, []);

  const run = async () => {
    setBusy(true);
    setNotes('');
    try {
      const { draft } = await api<{ draft: ProductDraft }>('/admin/ai/product-draft', { method: 'POST', body: { assetIds: assetIds.slice(0, 4), hint: hint || undefined } });
      onDraft(draft);
      setNotes(draft.notes);
      toast.success('Draft filled in. Review it, then set your price and stock.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn('rounded-[22px] p-5 transition-shadow', highlight ? 'bg-ink text-paper shadow-[var(--shadow-lift)]' : 'bg-white/70')}>
      <div className="flex items-center gap-2">
        <Sparkles className={cn('h-4 w-4', highlight ? 'text-tag' : 'text-sage-deep')} />
        <p className="text-[15px] font-semibold">AI assist</p>
      </div>

      {enabled === false ? (
        <p className={cn('mt-2 text-[13px] leading-relaxed', highlight ? 'text-paper/70' : 'text-stone')}>
          AI auto-fill is off. Add <code className="rounded bg-black/10 px-1">ANTHROPIC_API_KEY</code> to <code className="rounded bg-black/10 px-1">apps/api/.env</code> and restart the API.
          Until then, uploading a photo still pre-fills its colour.
        </p>
      ) : (
        <>
          <p className={cn('mt-2 text-[13px] leading-relaxed', highlight ? 'text-paper/70' : 'text-stone')}>
            Upload photos, then let AI write the name, description, category, colours, sizes and details. You review everything and set the price.
          </p>
          <input
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            maxLength={300}
            placeholder="Anything it should know? e.g. 100% linen, made in Cambodia"
            aria-label="Notes for the AI"
            className={cn('mt-3 h-10 w-full rounded-full px-4 text-[13px] outline-none', highlight ? 'bg-white/10 text-paper placeholder:text-paper/40 focus:bg-white/15' : 'bg-white focus:ring-2 focus:ring-ink/15')}
          />
          <Button onClick={run} loading={busy} disabled={!assetIds.length || enabled === null} variant={highlight ? 'light' : 'primary'} className="mt-3 w-full">
            <Sparkles className="h-4 w-4" />
            {!assetIds.length ? 'Upload a photo first' : busy ? 'Reading your photos…' : 'Fill in with AI'}
          </Button>
          <AnimatePresence>
            {busy && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <div className="mt-3 space-y-1.5">
                  {[0.9, 0.7, 0.8].map((w, i) => (
                    <div key={i} className={cn('h-2.5 rounded-full', highlight ? 'bg-white/10' : 'skeleton')} style={{ width: `${w * 100}%` }} />
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      {notes && (
        <p className={cn('mt-3 flex gap-2 rounded-2xl p-3 text-[12px] leading-relaxed', highlight ? 'bg-white/10 text-paper/80' : 'bg-amber-50 text-amber-900')}>
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <span className="font-semibold">Please check: </span>
            {notes}
          </span>
        </p>
      )}
    </div>
  );
}
