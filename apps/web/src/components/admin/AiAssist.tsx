'use client';

import Image from 'next/image';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, ArrowRight, Check, Copy, ImageIcon, RotateCcw, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { PriceGuide, ProductDraft, SimilarProduct } from '@/lib/admin-types';
import { uploadLoader } from '@/lib/media';
import { cn, formatPrice } from '@/lib/utils';
import type { TranslationKey } from '@/lib/i18n';
import { Button } from '@/components/ui/Button';
import { ProductThumb } from '@/components/product/ProductMedia';
import { useT } from '@/components/providers/LocaleProvider';
import { categoryLabel, plural, rich } from './AdminKit';

const STEPS: TranslationKey[] = ['admin.ai.step.photos', 'admin.ai.step.name', 'admin.ai.step.colours', 'admin.ai.step.details'];
/** When each step becomes the active one (ms after starting). Drafts usually take 4–12 s. */
const STEP_AT = [0, 1400, 3600, 6400];
const SLOW_AFTER_MS = 14_000;
const EASE = [0.16, 1, 0.3, 1] as const;

type Phase = 'idle' | 'busy' | 'finishing' | 'done';
type Preview = { url: string; blurDataUrl: string | null } | null | undefined;
/** `auto`: started by an upload or a missing field, so it only fills what's still empty. `manual`: the button, fills everything. */
export type DraftMode = 'auto' | 'manual';
export type AiStatus = { enabled: boolean; cutout?: { enabled: boolean; ready: boolean; model: string | null } };

/**
 * "Fill in with AI": sends the first photos to the API, which asks the configured model to draft the listing.
 * The owner reviews everything and always sets the price themselves.
 */
export function AiAssist({
  assetIds,
  preview,
  onDraft,
  highlight,
  trigger = 0,
  onStatus,
  autoFill,
  onAutoFillChange,
}: {
  assetIds: string[];
  /** First photo, shown under the scanning animation while the AI reads it. */
  preview?: Preview;
  onDraft: (draft: ProductDraft, mode: DraftMode) => void;
  highlight?: boolean;
  /** Change this number to start an automatic draft (e.g. right after photos upload). */
  trigger?: number;
  /** Reports what's configured (AI drafts, background removal), so the page can offer it. */
  onStatus?: (status: AiStatus) => void;
  /** "Auto-fill when photos are added" switch. */
  autoFill?: boolean;
  onAutoFillChange?: (on: boolean) => void;
}) {
  const t = useT();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [provider, setProvider] = useState<'gemini' | 'anthropic' | null>(null);
  const [hint, setHint] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<ProductDraft | null>(null);
  const [slow, setSlow] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const dark = !!highlight;

  useEffect(() => {
    api<AiStatus & { provider: 'gemini' | 'anthropic' | null }>('/admin/ai/status')
      .then((r) => {
        setEnabled(r.enabled);
        setProvider(r.provider);
        onStatus?.(r);
      })
      .catch(() => {
        setEnabled(false);
        onStatus?.({ enabled: false });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  // Automatic drafts: run once per trigger, when AI is on, photos exist and nothing is running.
  const runRef = useRef<(mode: DraftMode) => void>(() => undefined);
  const lastTrigger = useRef(trigger);
  useEffect(() => {
    if (!trigger || trigger === lastTrigger.current || !enabled || !assetIds.length) return;
    lastTrigger.current = trigger;
    if (phase === 'busy' || phase === 'finishing') return;
    runRef.current('auto');
  }, [trigger, enabled, assetIds.length, phase]);

  const run = async (mode: DraftMode = 'manual') => {
    const before = result ? 'done' : 'idle';
    clearTimers();
    setPhase('busy');
    setStep(0);
    setSlow(false);
    STEP_AT.forEach((at, i) => i && timers.current.push(setTimeout(() => setStep(i), at)));
    timers.current.push(setTimeout(() => setSlow(true), SLOW_AFTER_MS));
    try {
      const { draft } = await api<{ draft: ProductDraft }>('/admin/ai/product-draft', { method: 'POST', body: { assetIds: assetIds.slice(0, 4), hint: hint.trim() || undefined } });
      clearTimers();
      onDraft(draft, mode);
      setResult(draft);
      setStep(STEPS.length);
      setPhase('finishing');
      timers.current.push(setTimeout(() => setPhase('done'), 750));
      toast.success(t(draft.similar.length ? 'admin.ai.readySimilar' : 'admin.ai.ready'));
    } catch (e) {
      clearTimers();
      setPhase(before);
      toast.error(errorMessage(e));
    }
  };
  runRef.current = run;

  const busy = phase === 'busy' || phase === 'finishing';
  const muted = dark ? 'text-paper/70' : 'text-stone';

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-[22px] p-5 transition-shadow duration-500',
        dark ? 'bg-ink text-paper shadow-[var(--shadow-lift)]' : 'bg-white/70 hover:shadow-[0_18px_40px_-28px_rgba(30,26,20,.4)]',
      )}
    >
      {/* Soft aura that breathes while the AI works */}
      <AnimatePresence>
        {busy && (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-sage/40 blur-3xl"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0.35, 0.7, 0.35], scale: [0.9, 1.1, 0.9] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}
      </AnimatePresence>

      <div className="relative flex items-center gap-2">
        <motion.span animate={busy ? { rotate: [0, 18, -10, 0], scale: [1, 1.15, 1] } : { rotate: 0, scale: 1 }} transition={busy ? { duration: 1.6, repeat: Infinity } : { duration: 0.3 }}>
          <Sparkles className={cn('h-4 w-4', dark ? 'text-tag' : 'text-sage-deep')} />
        </motion.span>
        <p className="text-[15px] font-semibold">{t('admin.ai.title')}</p>
        {enabled && provider && (
          <span className={cn('ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium', dark ? 'bg-white/10 text-paper/70' : 'bg-ink/5 text-stone')}>
            {provider === 'gemini' ? 'Google Gemini' : 'Claude'}
          </span>
        )}
      </div>

      {enabled === false ? (
        <p className={cn('relative mt-2 text-[13px] leading-relaxed', muted)}>
          {rich(t('admin.ai.off'), {
            key: <code className="rounded bg-black/10 px-1">GEMINI_API_KEY</code>,
            file: <code className="rounded bg-black/10 px-1">apps/api/.env</code>,
          })}
        </p>
      ) : (
        <div className="relative">
          <AnimatePresence mode="wait" initial={false}>
            {busy ? (
              <motion.div key="busy" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE }}>
                <Scanner preview={preview} dark={dark} done={phase === 'finishing'} />
                <StepList step={step} dark={dark} />
                <AnimatePresence>
                  {slow && phase === 'busy' && (
                    <motion.p
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className={cn('overflow-hidden pt-3 text-[12px] leading-relaxed', muted)}
                    >
                      {t('admin.ai.slow')}
                    </motion.p>
                  )}
                </AnimatePresence>
              </motion.div>
            ) : (
              <motion.div key="form" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE }}>
                {phase === 'done' && result ? (
                  <FilledSummary draft={result} dark={dark} />
                ) : (
                  <p className={cn('mt-2 text-[13px] leading-relaxed', muted)}>{t('admin.ai.intro')}</p>
                )}
                <HintBox value={hint} onChange={setHint} dark={dark} />
                {phase === 'done' && result ? (
                  <Button onClick={() => run('manual')} disabled={!assetIds.length} variant={dark ? 'light' : 'outline'} className="group mt-3 w-full">
                    <RotateCcw className="h-4 w-4 transition-transform duration-500 group-hover:-rotate-180" />
                    {t('admin.ai.regenerate')}
                  </Button>
                ) : (
                  <button
                    type="button"
                    onClick={() => run('manual')}
                    disabled={!assetIds.length || enabled === null}
                    className={cn(
                      'group relative mt-3 flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-full text-sm font-medium tracking-[-0.01em] transition-[transform,box-shadow,background-color] duration-300 ease-[var(--ease-out-expo)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
                      dark ? 'bg-paper text-ink hover:bg-white hover:shadow-[0_14px_30px_-14px_rgba(247,241,227,.5)]' : 'bg-ink text-paper hover:bg-black hover:shadow-[0_14px_30px_-12px_rgba(0,0,0,.6)]',
                    )}
                  >
                    {/* Light sweep on hover */}
                    <span
                      aria-hidden
                      className={cn(
                        'pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[160%] -skew-x-12 bg-gradient-to-r from-transparent to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[420%]',
                        dark ? 'via-[rgba(125,140,110,.35)]' : 'via-white/35',
                      )}
                    />
                    <Sparkles className="relative h-4 w-4 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110" />
                    <span className="relative">{t(!assetIds.length ? 'admin.word.addPhotoFirst' : 'admin.ai.fill')}</span>
                  </button>
                )}
                {onAutoFillChange && (
                  <label className={cn('mt-3 flex cursor-pointer items-center justify-between gap-3 text-[12px]', muted)}>
                    {t('admin.ai.autoFill')}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!!autoFill}
                      onClick={() => onAutoFillChange(!autoFill)}
                      className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', autoFill ? 'bg-sage' : dark ? 'bg-white/20' : 'bg-ink/15')}
                    >
                      <motion.span layout className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow', autoFill ? 'right-0.5' : 'left-0.5')} transition={{ type: 'spring', stiffness: 600, damping: 32 }} />
                    </button>
                  </label>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <AnimatePresence>
        {result?.notes && !busy && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className={cn('relative mt-3 flex gap-2 overflow-hidden rounded-2xl p-3 text-[12px] leading-relaxed', dark ? 'bg-white/10 text-paper/80' : 'bg-amber-50 text-amber-900')}
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <span className="font-semibold">{t('admin.ai.pleaseCheck')} </span>
              {result.notes}
            </span>
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Two-line notes box that grows with its text instead of cutting the placeholder off. */
function HintBox({ value, onChange, dark }: { value: string; onChange: (v: string) => void; dark: boolean }) {
  const t = useT();
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={2}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      maxLength={300}
      placeholder={t('admin.ai.notesPlaceholder')}
      aria-label={t('admin.ai.notesLabel')}
      className={cn(
        'mt-3 block w-full resize-none rounded-[18px] px-4 py-2.5 text-[13px] leading-snug outline-none transition-[background,box-shadow] duration-300',
        dark ? 'bg-white/10 text-paper placeholder:text-paper/40 hover:bg-white/[.13] focus:bg-white/15' : 'bg-white placeholder:text-stone/80 focus:ring-2 focus:ring-ink/15',
      )}
    />
  );
}

/** The first photo under a moving scan line, a faint measuring grid and viewfinder corners. */
function Scanner({ preview, dark, done }: { preview: Preview; dark: boolean; done: boolean }) {
  const t = useT();
  const reduce = useReducedMotion();
  const line = dark ? 'rgba(247,241,227,' : 'rgba(255,255,255,';
  return (
    <div className={cn('relative mt-3 aspect-[5/4] overflow-hidden rounded-2xl', dark ? 'bg-white/5' : 'bg-paper-deep')}>
      {preview ? (
        <Image
          src={preview.url}
          alt=""
          fill
          sizes="280px"
          loader={uploadLoader}
          placeholder={preview.blurDataUrl ? 'blur' : 'empty'}
          blurDataURL={preview.blurDataUrl ?? undefined}
          className="object-cover"
        />
      ) : (
        <ImageIcon className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 opacity-30" />
      )}
      <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/5 to-black/25" />
      <motion.span
        aria-hidden
        className="absolute inset-0 [background-image:linear-gradient(rgba(255,255,255,.16)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.16)_1px,transparent_1px)] [background-size:18px_18px]"
        animate={{ opacity: done ? 0 : [0.25, 0.6, 0.25] }}
        transition={done ? { duration: 0.4 } : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
      />
      {!reduce && !done && (
        <motion.span
          aria-hidden
          className="absolute inset-x-0 h-24 -translate-y-1/2"
          style={{ background: `linear-gradient(180deg, transparent, ${line}.22) 46%, ${line}.95) 50%, ${line}.22) 54%, transparent)` }}
          animate={{ top: ['0%', '100%'] }}
          transition={{ duration: 1.7, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
        />
      )}
      {/* Viewfinder corners */}
      {['left-2 top-2 border-l-2 border-t-2 rounded-tl-lg', 'right-2 top-2 border-r-2 border-t-2 rounded-tr-lg', 'bottom-2 left-2 border-b-2 border-l-2 rounded-bl-lg', 'bottom-2 right-2 border-b-2 border-r-2 rounded-br-lg'].map((c) => (
        <motion.span
          key={c}
          aria-hidden
          className={cn('absolute h-4 w-4 border-white/85', c)}
          animate={done ? { scale: 1.25, opacity: 0 } : { scale: [1, 0.9, 1], opacity: 1 }}
          transition={done ? { duration: 0.4 } : { duration: 1.4, repeat: Infinity }}
        />
      ))}
      <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
        {done ? (
          <>
            <Check className="h-3 w-3" /> {t('admin.ai.done')}
          </>
        ) : (
          <>
            <motion.span className="h-1.5 w-1.5 rounded-full bg-[#a8d08d]" animate={{ opacity: [1, 0.3, 1] }} transition={{ duration: 1, repeat: Infinity }} />
            {t('admin.ai.reading')}
          </>
        )}
      </span>
    </div>
  );
}

function StepList({ step, dark }: { step: number; dark: boolean }) {
  const t = useT();
  return (
    <ol className="mt-4 space-y-2" aria-live="polite">
      {STEPS.map((label, i) => {
        const state = i < step ? 'done' : i === step ? 'active' : 'todo';
        return (
          <li key={label} className={cn('flex items-center gap-2.5 text-[13px] transition-colors duration-300', state === 'todo' ? (dark ? 'text-paper/35' : 'text-stone/60') : '')}>
            <span
              className={cn(
                'relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-300',
                state === 'done' ? (dark ? 'border-tag bg-tag text-ink' : 'border-ink bg-ink text-paper') : dark ? 'border-white/25' : 'border-ink/20',
              )}
            >
              <AnimatePresence>
                {state === 'done' && (
                  <motion.span initial={{ scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}>
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </motion.span>
                )}
              </AnimatePresence>
              {state === 'active' && (
                <motion.span
                  className={cn('absolute inset-[-3px] rounded-full border-2 border-transparent', dark ? 'border-t-tag' : 'border-t-ink')}
                  animate={{ rotate: 360 }}
                  transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
                />
              )}
            </span>
            <span className={cn(state === 'active' && 'font-medium')}>{t(label)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What the last draft filled in, as small staggered chips. */
function FilledSummary({ draft, dark }: { draft: ProductDraft; dark: boolean }) {
  const t = useT();
  const tagged = draft.images.filter((i) => i.color).length;
  const items = [
    draft.name && `“${draft.name}”`,
    draft.categoryId && t('admin.word.category'),
    draft.colors.length &&
      `${plural(t, draft.colors.length, 'admin.count.coloursOne', 'admin.count.colours')} × ${plural(t, draft.sizes.length, 'admin.count.sizesOne', 'admin.count.sizes')}`,
    draft.description && t('admin.word.description'),
    draft.material && t('admin.word.material'),
    draft.details.length && plural(t, draft.details.length, 'admin.ai.detailsCountOne', 'admin.ai.detailsCount'),
    tagged && plural(t, tagged, 'admin.ai.photoTagsOne', 'admin.ai.photoTags'),
  ].filter(Boolean) as string[];
  return (
    <div className="mt-3">
      <p className={cn('text-[12px] font-medium', dark ? 'text-paper/60' : 'text-stone')}>{t('admin.ai.filled')}</p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {items.map((label, i) => (
          <motion.li
            key={label}
            initial={{ opacity: 0, y: 6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: 0.05 * i, type: 'spring', stiffness: 420, damping: 26 }}
            className={cn('inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-[12px]', dark ? 'bg-white/10 text-paper/85' : 'bg-ink/5 text-ink')}
          >
            <Check className="h-3 w-3 shrink-0 opacity-70" />
            <span className="truncate">{label}</span>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A soft sage ring (and a sparkle) that lights up a field the AI just filled, then fades.
 * Changing `token` replays it, e.g. after Regenerate. 0 = off.
 */
export function AiGlow({
  token,
  delay = 0,
  rounded = 'rounded-[20px]',
  className,
  children,
}: {
  token: number;
  delay?: number;
  rounded?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  return (
    <div className={cn('relative', className)}>
      {children}
      {token > 0 && (
        <span key={token} aria-hidden className="pointer-events-none absolute inset-0">
          <motion.span
            className={cn('absolute -inset-1 ring-2 ring-sage/80', rounded)}
            style={{ boxShadow: '0 0 0 5px rgba(125,140,110,.14), 0 0 26px rgba(125,140,110,.38)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 1, 0] }}
            transition={{ duration: 2.6, times: [0, 0.12, 0.72, 1], delay }}
          />
          <motion.span
            className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-sage text-white shadow-[0_6px_16px_-4px_rgba(93,107,80,.7)]"
            initial={{ opacity: 0, scale: reduce ? 1 : 0.3, rotate: reduce ? 0 : -40 }}
            animate={reduce ? { opacity: [0, 1, 1, 0] } : { opacity: [0, 1, 1, 0], scale: [0.3, 1.15, 1, 0.7], rotate: [-40, 0, 12, 24] }}
            transition={{ duration: 2.4, times: [0, 0.15, 0.7, 1], delay }}
          >
            <Sparkles className="h-3.5 w-3.5" />
          </motion.span>
        </span>
      )}
    </div>
  );
}

/**
 * Shown when the draft looks like a product the store already sells: offer to add the new colour(s)
 * and photos to it instead of creating a near-duplicate listing.
 */
export function SimilarProductCard({
  matches,
  colors,
  onAddToExisting,
  onDismiss,
  className,
}: {
  className?: string;
  matches: SimilarProduct[];
  /** The colours currently in the editor (the owner may have renamed what the AI picked). */
  colors: { name: string; hex: string }[];
  onAddToExisting: (product: SimilarProduct) => Promise<void>;
  onDismiss: () => void;
}) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [adding, setAdding] = useState(false);
  const match = matches[Math.min(index, matches.length - 1)]!;
  const have = new Set(match.colors.map((c) => c.name.toLowerCase()));
  const fresh = colors.filter((c) => !have.has(c.name.toLowerCase()));
  const list = (cs: { name: string }[]) => cs.map((c) => c.name).join(', ');

  const add = async () => {
    setAdding(true);
    try {
      await onAddToExisting(match);
    } finally {
      setAdding(false);
    }
  };

  return (
    <motion.section
      layout
      initial={{ opacity: 0, y: -12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.98, transition: { duration: 0.2 } }}
      transition={{ type: 'spring', stiffness: 320, damping: 30 }}
      aria-label={t('admin.ai.duplicate')}
      className={cn('relative overflow-hidden rounded-[var(--radius-panel)] bg-white/80 p-5 shadow-[0_18px_50px_-30px_rgba(30,26,20,.45)] ring-1 ring-sage/40 sm:p-6', className)}
    >
      <span aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-56 w-56 rounded-full bg-sage/20 blur-3xl" />
      <button type="button" onClick={onDismiss} aria-label={t('admin.ai.dismiss')} className="absolute right-3 top-3 rounded-full p-2 text-stone transition hover:rotate-90 hover:bg-black/5 hover:text-ink">
        <X className="h-4 w-4" />
      </button>
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
        <motion.div key={match.id} initial={{ opacity: 0, rotate: -4, scale: 0.9 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 22 }} className="group shrink-0">
          <ProductThumb
            src={match.image}
            art={match.art}
            hex={match.colors[0]?.hex ?? '#ccc'}
            alt={match.name}
            sizes="96px"
            className="h-24 w-20 rounded-2xl shadow-[0_14px_30px_-16px_rgba(30,26,20,.5)] transition-transform duration-500 group-hover:-rotate-3 group-hover:scale-105"
          />
        </motion.div>
        <div className="min-w-0 flex-1 pr-6">
          <p className="eyebrow flex items-center gap-1.5 text-sage-deep">
            <Copy className="h-3 w-3" /> {t('admin.ai.duplicate')}
          </p>
          <h2 className="mt-1.5 text-[19px] font-semibold leading-tight tracking-tight">
            {t('admin.ai.looksLike', { name: match.name })}
            {!match.active && <span className="ml-2 rounded-full bg-ink/5 px-2 py-0.5 align-middle text-[11px] font-medium text-stone">{t('admin.word.archived')}</span>}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-stone">
            <span>{categoryLabel(t, match.category.name)}</span>
            <span className="flex items-center gap-1">
              {match.colors.slice(0, 6).map((c) => (
                <span key={c.name} title={c.name} className="h-3.5 w-3.5 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.15)]" style={{ background: c.hex }} />
              ))}
              <span className="ml-1">{list(match.colors)}</span>
            </span>
            <span>{plural(t, match.sizes.length, 'admin.count.sizesOne', 'admin.count.sizes')}</span>
          </div>
          <p className="mt-3 text-[14px] leading-relaxed">
            {fresh.length
              ? rich(t('admin.ai.addColours'), {
                  colors: fresh.map((c, i) => (
                    <span key={c.name} className="whitespace-nowrap font-semibold">
                      <span className="mr-1 inline-block h-3 w-3 translate-y-[1px] rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,.15)]" style={{ background: c.hex }} />
                      {c.name}
                      {i < fresh.length - 1 ? ', ' : ''}
                    </span>
                  )),
                })
              : t('admin.ai.alreadyIn', { colors: list(colors) || t('admin.ai.theseColours') })}
          </p>
          {matches.length > 1 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px] text-stone">
              {t('admin.ai.otherMatches')}
              {matches.map((m, i) =>
                i === index ? null : (
                  <button key={m.id} type="button" onClick={() => setIndex(i)} className="rounded-full bg-ink/5 px-2.5 py-1 text-ink transition hover:-translate-y-0.5 hover:bg-ink/10">
                    {m.name}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      </div>
      <div className="relative mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {t('admin.ai.keepNew')}
        </Button>
        <Button size="sm" onClick={add} loading={adding} className="group">
          {t(fresh.length ? (fresh.length > 1 ? 'admin.ai.addAsColours' : 'admin.ai.addAsColour') : 'admin.ai.addPhotosToIt')}
          <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
        </Button>
      </div>
    </motion.section>
  );
}

/** "Similar Tops in your store: $45–$120 · median $68  [Use $68]". The owner still decides. */
export function PriceGuideHint({ guide, onUse, dimmed }: { guide: PriceGuide; onUse: (cents: number) => void; dimmed?: boolean }) {
  const t = useT();
  const median = formatPrice(guide.medianCents, { compact: true });
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-paper/80 px-4 py-3 text-[13px] transition-opacity sm:col-span-2', dimmed && 'opacity-70')}
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-sage-deep" />
      <span className="text-stone">
        {rich(t('admin.ai.priceGuide'), {
          category: categoryLabel(t, guide.categoryName),
          range: (
            <span className="font-medium text-ink">
              {formatPrice(guide.minCents, { compact: true })}
              {guide.maxCents !== guide.minCents && `–${formatPrice(guide.maxCents, { compact: true })}`}
            </span>
          ),
          median: <span className="font-medium text-ink">{median}</span>,
        })}
        <span className="hidden sm:inline"> · {plural(t, guide.count, 'admin.count.itemsOne', 'admin.count.items')}</span>
      </span>
      <button
        type="button"
        onClick={() => onUse(guide.medianCents)}
        className="ml-auto rounded-full bg-ink px-3 py-1.5 text-[12px] font-medium text-paper shadow-[0_6px_16px_-8px_rgba(0,0,0,.5)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_22px_-10px_rgba(0,0,0,.55)] active:translate-y-0 active:scale-95"
      >
        {t('admin.ai.usePrice', { price: median })}
      </button>
    </motion.div>
  );
}
