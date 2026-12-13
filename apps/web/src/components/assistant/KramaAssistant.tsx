'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUp, MessageCircleHeart, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { stripLocale, type TranslationKey } from '@/lib/i18n';
import { can, type ProductListItem } from '@/lib/types';
import { pickImage } from '@/lib/media';
import { cn, formatPrice } from '@/lib/utils';
import { useBag } from '@/components/providers/BagProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { useScrollLock } from '@/components/providers/UIProvider';
import { ProductThumb } from '@/components/product/ProductMedia';
import { AnswerActions, RateAnswer, type ProposedAction } from './AnswerExtras';

/**
 * Krama, the assistant, in two places:
 * - scope "store": the shopping assistant. Finds products, helps with sizes and outfits, tracks orders and answers store
 *   questions (read-only).
 * - scope "admin": the team assistant in the back office. Answers about sales, orders, stock and customers within the
 *   person's role, explains the back office, and prepares changes that happen only when the person presses Confirm.
 * Khmer or English. The conversation lives in this browser tab only (sessionStorage); each message sends the last few
 * turns to the API. Every answer can be rated with a thumbs up or down.
 */

type Scope = 'store' | 'admin';
type Message = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  products?: ProductListItem[];
  actions?: ProposedAction[];
  tools?: string[];
  rating?: 1 | -1;
  failed?: boolean;
};
type Status = { enabled: boolean; name: string; support: { url: string; email: string } };
type Reply = { reply: string; products?: ProductListItem[]; actions?: ProposedAction[]; tools?: string[] };

const STORE_KEYS: Record<Scope, string> = { store: 'krama.chat.v1', admin: 'krama.team.v1' };
const STORE_CHIPS: TranslationKey[] = ['assistant.chipFind', 'assistant.chipSize', 'assistant.chipOutfit', 'assistant.chipOrder'];
const MAX_KEPT = 30;
const SENT_TURNS = 12;
const HIDDEN_ON = ['/admin', '/checkout', '/login', '/register', '/forgot-password', '/reset-password', '/verify-email'];
const uid = () => Math.random().toString(36).slice(2, 10);

const load = (key: string): Message[] => {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Message[]).slice(-MAX_KEPT) : [];
  } catch {
    return [];
  }
};
const save = (key: string, messages: Message[]) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(messages.slice(-MAX_KEPT)));
  } catch {
    /* private mode: the chat just won't survive a reload */
  }
};

export function KramaAssistant({ scope = 'store' }: { scope?: Scope }) {
  const pathname = stripLocale(usePathname());
  const { t, locale } = useLocale();
  const { user } = useAuth();
  const bag = useBag();
  const team = scope === 'admin';
  const key = STORE_KEYS[scope];
  const reduce = useReducedMotion();
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [mobileViewport, setMobileViewport] = useState<{ top: number; height: number; keyboardOpen: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useScrollLock(open && mobileViewport !== null);

  useEffect(() => {
    api<Status>('/assistant/status')
      .then(setStatus)
      .catch(() => setStatus(null));
    setMessages(load(key));
  }, [key]);

  useEffect(() => save(key, messages), [key, messages]);

  // Newest message in view; focus the box when the chat opens.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }, [messages, sending, open, reduce]);
  useEffect(() => {
    if (!open) return;
    // Opening the chat on a phone should not immediately cover it with the keyboard.
    const id = setTimeout(() => {
      if (window.matchMedia('(min-width: 768px)').matches) inputRef.current?.focus();
    }, 250);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(id);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const updateViewport = () => {
      if (!viewport || window.matchMedia('(min-width: 768px)').matches) {
        setMobileViewport(null);
        return;
      }
      setMobileViewport({ top: viewport.offsetTop, height: viewport.height, keyboardOpen: window.innerHeight - viewport.height > 120 });
    };
    updateViewport();
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [open]);

  const send = useCallback(
    async (text: string, history: Message[] = messages) => {
      const clean = text.trim().slice(0, 1000);
      if (!clean || sending) return;
      const mine: Message = { id: uid(), role: 'user', text: clean };
      const base = history.filter((m) => !m.failed);
      setMessages([...base, mine]);
      setInput('');
      setSending(true);
      try {
        const turns = [...base, mine].slice(-SENT_TURNS).map((m) => ({ role: m.role, text: m.text }));
        const r = await api<Reply>(team ? '/assistant/admin/chat' : '/assistant/chat', { method: 'POST', body: { locale, messages: turns } });
        setMessages((list) => [...list, { id: uid(), role: 'assistant', text: r.reply, products: r.products, actions: r.actions?.length ? r.actions : undefined, tools: r.tools }]);
      } catch (e) {
        // Known problems in the visitor's language; anything else gets the plain "couldn't answer".
        const code = e instanceof ApiError ? e.code : '';
        const text = code === 'ASSISTANT_BUSY' ? t('assistant.busy') : code === 'RATE_LIMITED' ? t('assistant.tooFast') : code === 'ASSISTANT_OFF' ? t('assistant.off') : t('assistant.error');
        setMessages((list) => [...list, { id: uid(), role: 'assistant', text, failed: true }]);
      } finally {
        setSending(false);
      }
    },
    [messages, sending, locale, t, team],
  );

  const update = (id: string, patch: Partial<Message>) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  /** The question an answer replied to (for a thumbs-down). */
  const questionBefore = (id: string) => {
    const i = messages.findIndex((m) => m.id === id);
    return [...messages.slice(0, i)].reverse().find((m) => m.role === 'user')?.text ?? '';
  };

  const retry = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    const idx = messages.lastIndexOf(lastUser);
    void send(lastUser.text, messages.slice(0, idx));
  };

  if (!status?.enabled || (!team && HIDDEN_ON.some((p) => pathname.startsWith(p)))) return null;
  const support = status.support;
  const supportHref = support.url || (support.email ? `mailto:${support.email}` : '');
  const fresh = messages.length === 0;
  const onProduct = pathname.startsWith('/product/');
  const firstName = user?.name.split(' ')[0] ?? '';
  // Team: suggestions that fit what this person's role can see and do.
  const chips: TranslationKey[] = team
    ? ([
        user && can(user, 'reports:view') ? 'assistant.chipSales' : null,
        'assistant.chipShip',
        'assistant.chipLow',
        user && can(user, 'orders:refund') ? 'assistant.chipRefund' : 'assistant.chipPayments',
        user && can(user, 'reports:view') ? null : 'assistant.chipStockHow',
      ].filter(Boolean) as TranslationKey[])
    : STORE_CHIPS;
  const greeting = team ? t(user && can(user, 'reports:view') ? 'assistant.teamGreetingSales' : 'assistant.teamGreeting', { name: firstName }) : t('assistant.greeting');

  return (
    <>
      {/* Launcher: above the phone dock, bottom-right on desktop */}
      <AnimatePresence>
        {!open && !(bag.open && !team) && (
          <motion.button
            key="launcher"
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t('assistant.open')}
            aria-haspopup="dialog"
            initial={{ opacity: 0, scale: 0.6, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.6, y: 20 }}
            transition={{ type: 'spring', stiffness: 380, damping: 26 }}
            // Store, phones: a round button above the dock, the home hero's arrows and the product page's buy bar.
            // Desktop: a labelled pill bottom-right, lifted above the product page's buy bar there. Back office: bottom-right.
            className={cn(
              'group fixed right-3 z-[45] flex items-center gap-3 rounded-full bg-ink p-1 text-paper ring-1 ring-white/10',
              'shadow-[0_18px_40px_-16px_rgba(18,18,18,.65)] transition-[translate,box-shadow] duration-300 ease-[var(--ease-out-expo)] hover:shadow-[0_24px_48px_-16px_rgba(18,18,18,.7)] motion-safe:hover:-translate-y-0.5',
              'md:right-6 md:p-1.5 md:pr-5',
              team ? 'bottom-[max(16px,env(safe-area-inset-bottom))] md:bottom-6' : cn(onProduct ? 'bottom-[calc(max(12px,env(safe-area-inset-bottom))+120px)] md:bottom-24' : 'bottom-[calc(max(12px,env(safe-area-inset-bottom))+84px)] md:bottom-6'),
            )}
          >
            <motion.span
              className="relative block"
              animate={reduce ? undefined : { y: [0, -1.5, 0] }}
              transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
            >
              {!reduce && fresh && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-sage/50 [animation-duration:2.6s]" />}
              <KramaMark className="h-10 w-10 text-[17px] transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:-rotate-6 md:h-11 md:w-11 md:text-[18px]" />
            </motion.span>
            <span className="hidden flex-col items-start leading-tight md:flex">
              <span className="flex items-center gap-1.5 text-[14px] font-semibold">
                {t('assistant.open')}
                <Sparkles aria-hidden className="h-3.5 w-3.5 text-[#e9d9a8] transition-transform duration-500 group-hover:rotate-12 group-hover:scale-110" />
              </span>
              <span className="text-[11px] text-paper/55">{t(team ? 'assistant.teamTagline' : 'assistant.tagline')}</span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <motion.div
            key="mobile-chat-background"
            aria-hidden="true"
            className="fixed inset-0 z-[69] bg-paper md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <motion.section
            key="panel"
            role="dialog"
            aria-modal="false"
            aria-label={t('assistant.dialog')}
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            style={{ transformOrigin: 'bottom right', ...(mobileViewport ? { top: mobileViewport.top, height: mobileViewport.height, bottom: 'auto' } : {}) }}
            className="fixed inset-0 z-[70] flex min-h-0 flex-col overflow-hidden bg-paper/95 backdrop-blur-xl md:inset-auto md:bottom-6 md:right-6 md:h-[min(620px,calc(100dvh-120px))] md:w-[390px] md:rounded-[28px] md:border md:border-white/70 md:shadow-[0_30px_80px_-24px_rgba(30,26,20,.45)]"
          >
            {/* Header */}
            <header className="flex items-center gap-3 border-b border-ink/5 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] md:pt-3">
              <span className="relative shrink-0">
                <KramaMark className="h-10 w-10 text-[17px]" />
                <span aria-hidden className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-paper bg-emerald-500" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold leading-tight">{status.name}</p>
                <p className="truncate text-[12px] text-stone">{t(team ? 'assistant.teamSubtitle' : 'assistant.subtitle')}</p>
              </div>
              {!fresh && (
                <button type="button" onClick={() => setMessages([])} aria-label={t('assistant.newChat')} title={t('assistant.newChat')} className="flex h-9 w-9 items-center justify-center rounded-full text-stone transition hover:bg-ink/5 hover:text-ink">
                  <Plus className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} aria-label={t('close')} className="flex h-9 w-9 items-center justify-center rounded-full text-stone transition hover:bg-ink/5 hover:text-ink">
                <X className="h-4 w-4" />
              </button>
            </header>

            {/* Conversation */}
            <div ref={listRef} data-lenis-prevent className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4" aria-live="polite">
              <Bubble role="assistant">{greeting}</Bubble>
              {fresh && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {chips.map((k, i) => (
                    <motion.button
                      key={k}
                      type="button"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.15 + i * 0.06 }}
                      onClick={() => void send(t(k))}
                      className="rounded-full border border-ink/10 bg-white/80 px-3 py-1.5 text-[12px] font-medium transition hover:-translate-y-0.5 hover:border-ink/30 hover:bg-white"
                    >
                      {t(k)}
                    </motion.button>
                  ))}
                </div>
              )}
              {messages.map((m) => (
                <div key={m.id}>
                  <Bubble role={m.role} failed={m.failed}>
                    <RichText text={m.text} />
                  </Bubble>
                  {m.failed && (
                    <button type="button" onClick={retry} className="ml-1 mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-ink/70 hover:text-ink">
                      <RotateCcw className="h-3 w-3" /> {t('retry')}
                    </button>
                  )}
                  {!!m.products?.length && <ProductStrip products={m.products} />}
                  {team && !!m.actions?.length && <AnswerActions actions={m.actions} onChange={(actions) => update(m.id, { actions })} />}
                  {m.role === 'assistant' && !m.failed && (
                    <RateAnswer scope={scope} rating={m.rating} question={questionBefore(m.id)} answer={m.text} tools={m.tools} onRated={(rating) => update(m.id, { rating })} />
                  )}
                </div>
              ))}
              {sending && <Typing label={t('assistant.typing')} />}
            </div>

            {/* Composer */}
            <div className={cn('shrink-0 border-t border-ink/5 bg-paper px-3 pt-3', mobileViewport?.keyboardOpen ? 'pb-2' : 'pb-[max(10px,env(safe-area-inset-bottom))]')}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(input);
                }}
                className="flex items-end gap-2 rounded-[22px] border border-ink/10 bg-white/90 py-1.5 pl-4 pr-1.5 focus-within:border-ink/30"
              >
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  maxLength={1000}
                  placeholder={t(team ? 'assistant.teamPlaceholder' : 'assistant.placeholder')}
                  aria-label={t(team ? 'assistant.teamPlaceholder' : 'assistant.placeholder')}
                  onChange={(e) => {
                    setInput(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 110)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                  className="max-h-[110px] min-h-[36px] min-w-0 flex-1 resize-none bg-transparent py-2 text-[16px] outline-none placeholder:text-stone/70 md:text-[14px]"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || sending}
                  aria-label={t('assistant.send')}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition hover:bg-black disabled:opacity-30"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </form>
              <div className={cn('mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-stone', supportHref ? 'justify-between' : 'justify-center')}>
                <span className={cn('min-w-0', supportHref && !team ? 'flex-1' : 'text-center')}>{t(team ? 'assistant.teamDisclaimer' : 'assistant.disclaimer')}</span>
                {supportHref && !team && (
                  <a href={supportHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-ink underline-offset-2 hover:underline">
                    <MessageCircleHeart className="h-3.5 w-3.5" /> {t('assistant.human')}
                  </a>
                )}
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}

/** Krama's mark: the logo's "K." on a cream disc, ringed with the woven checks of a krama scarf. Size it with className. */
function KramaMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('flex items-center justify-center rounded-full shadow-[inset_0_0_0_1px_rgba(18,18,18,.08)]', className)}
      style={{
        backgroundColor: '#efe8da',
        backgroundImage: 'linear-gradient(90deg, rgba(93,107,80,.42) 50%, transparent 50%), linear-gradient(rgba(93,107,80,.42) 50%, transparent 50%)',
        backgroundSize: '6px 6px',
      }}
    >
      <span className="flex h-[70%] w-[70%] items-center justify-center rounded-full bg-paper pl-[2px] font-extrabold leading-none tracking-[-0.06em] text-ink shadow-[0_1px_3px_rgba(18,18,18,.18)]">
        K<span className="text-sage">.</span>
      </span>
    </span>
  );
}

function Bubble({ role, failed, children }: { role: 'user' | 'assistant'; failed?: boolean; children: React.ReactNode }) {
  const mine = role === 'user';
  return (
    <motion.div initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] whitespace-pre-wrap break-words rounded-[20px] px-3.5 py-2.5 text-[14px] leading-relaxed',
          mine ? 'rounded-br-md bg-ink text-paper' : failed ? 'rounded-bl-md bg-danger/10 text-danger' : 'rounded-bl-md bg-white/90 text-ink shadow-[0_6px_20px_-14px_rgba(30,26,20,.35)]',
        )}
      >
        {children}
      </div>
    </motion.div>
  );
}

function Typing({ label }: { label: string }) {
  return (
    <div className="flex justify-start" aria-label={label}>
      <div className="flex items-center gap-1 rounded-[20px] rounded-bl-md bg-white/90 px-4 py-3">
        {[0, 1, 2].map((i) => (
          <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-ink/50" animate={{ y: [0, -4, 0], opacity: [0.5, 1, 0.5] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
        ))}
      </div>
    </div>
  );
}

/** **bold**, "- " bullet lines, [text](/internal) links and bare /account/… /product/… paths. Nothing else is interpreted. */
function RichText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => {
        const bullet = /^\s*[-*•]\s+/.test(line);
        // A blank line right before a list adds no space: the list starts its own line anyway.
        if (!line.trim() && /^\s*[-*•]\s+/.test(lines[i + 1] ?? '')) return null;
        const content = inline(line.replace(/^\s*[-*•]\s+/, ''));
        return (
          <Fragment key={i}>
            {bullet ? (
              <span className="flex gap-2">
                <span aria-hidden className="text-stone">•</span>
                <span>{content}</span>
              </span>
            ) : (
              content
            )}
            {i < lines.length - 1 && !bullet && '\n'}
          </Fragment>
        );
      })}
    </>
  );
}

const TOKEN = /(\*\*[^*]+\*\*|\[[^\]]+\]\(\/[^)\s]*\)|\/(?:account\/orders|product|category)\/[\w-]+|\/(?:shop|outfits|bag|wishlist)\b)/g;
function inline(text: string): React.ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    if (!part) return null;
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    const md = /^\[([^\]]+)\]\((\/[^)\s]*)\)$/.exec(part);
    if (md) return <Link key={i} href={md[2]!} className="font-medium underline underline-offset-2">{md[1]}</Link>;
    if (part.startsWith('/')) return <Link key={i} href={part} className="font-medium underline underline-offset-2">{part}</Link>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Products Krama picked, with a quick size pick and Add to bag (the usual fly-to-bag animation). */
function ProductStrip({ products }: { products: ProductListItem[] }) {
  return (
    <div data-lenis-prevent className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
      {products.map((p, i) => (
        <motion.div key={p.id} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.08 * i, type: 'spring', stiffness: 360, damping: 30 }}>
          <ChatProduct product={p} />
        </motion.div>
      ))}
    </div>
  );
}

function ChatProduct({ product }: { product: ProductListItem }) {
  const { t } = useLocale();
  const bag = useBag();
  const thumb = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState(false);
  const colour = product.colors.find((c) => c.inStock) ?? product.colors[0];
  const photo = pickImage(product.images, colour?.name);
  const variants = product.variants.filter((v) => v.color === colour?.name);
  const oneSize = variants.length === 1;

  const add = async (variantId: string) => {
    const ok = await bag.add(variantId, 1, { from: thumb.current, art: product.art, color: colour?.hex, image: photo?.url, productName: product.name });
    if (ok) setPicking(false);
  };

  return (
    <div className="w-40 shrink-0 rounded-2xl bg-white/90 p-2 shadow-[0_8px_24px_-18px_rgba(30,26,20,.5)]">
      <Link href={`/product/${product.slug}${colour ? `?color=${encodeURIComponent(colour.name)}` : ''}`} className="block">
        <div ref={thumb}>
          <ProductThumb src={photo} art={product.art} hex={colour?.hex ?? '#cccccc'} alt={product.name} sizes="150px" className="aspect-[4/5] h-auto w-full rounded-xl" />
        </div>
        <p className="mt-2 truncate px-0.5 text-[13px] font-medium">{product.name}</p>
        <p className="px-0.5 text-[12px] tabular-nums text-stone">
          {formatPrice(product.priceCents)}
          {product.compareAtCents && <span className="ml-1 line-through">{formatPrice(product.compareAtCents)}</span>}
        </p>
      </Link>
      <AnimatePresence initial={false} mode="wait">
        {picking ? (
          <motion.div key="sizes" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <p className="mt-2 px-0.5 text-[11px] text-stone">{t('assistant.pickSize')}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={v.stock < 1 || bag.pending.has(v.id)}
                  onClick={() => void add(v.id)}
                  className={cn('h-7 min-w-8 rounded-full px-2 text-[11px] font-medium transition', v.stock > 0 ? 'bg-paper-deep hover:bg-ink hover:text-paper' : 'bg-paper-deep/50 text-stone/50 line-through')}
                >
                  {v.size === 'One Size' ? '1' : v.size}
                </button>
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.div key="actions" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-2 flex gap-1">
            <Link href={`/product/${product.slug}`} className="flex h-8 flex-1 items-center justify-center rounded-full border border-ink/10 text-[12px] font-medium transition hover:border-ink/30">
              {t('assistant.view')}
            </Link>
            <button
              type="button"
              disabled={!product.inStock}
              onClick={() => (oneSize && variants[0] ? void add(variants[0].id) : setPicking(true))}
              className="flex h-8 flex-1 items-center justify-center rounded-full bg-ink text-[12px] font-medium text-paper transition hover:bg-black disabled:opacity-40"
            >
              {product.inStock ? t('assistant.add') : t('soldOut')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
