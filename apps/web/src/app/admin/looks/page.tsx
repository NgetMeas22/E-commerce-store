'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, ArrowDown, ArrowUp, Pencil, Plus, Shirt, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { can, type AdminLook } from '@/lib/types';
import { pathForLocale } from '@/lib/i18n';
import { cn, formatPrice } from '@/lib/utils';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { ConfirmDialog, PageHeader } from '@/components/admin/AdminKit';
import { ButtonLink } from '@/components/ui/Button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/Misc';
import { LookFigure } from '@/components/looks/TryTheLook';
import { piecesFrom } from '@/components/looks/looks';

const pad = (n: number) => String(n).padStart(2, '0');
const livePieces = (l: AdminLook) => l.pieces.filter((p) => p.product.active).length;

/** Every outfit, in home-page order: show/hide, move up/down, edit or delete. */
export default function AdminLooksPage() {
  const { t, locale } = useLocale();
  const href = (path: string) => pathForLocale(path, locale);
  const canEdit = can(useAuth().user, 'products:write');
  const [looks, setLooks] = useState<AdminLook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<AdminLook | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api<{ looks: AdminLook[] }>('/admin/looks')
      .then((r) => setLooks(r.looks))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const mark = (id: string, on: boolean) =>
    setBusy((b) => {
      const next = new Set(b);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggle = async (look: AdminLook) => {
    const next = !look.active;
    const before = looks;
    setLooks((ls) => ls && ls.map((l) => (l.id === look.id ? { ...l, active: next, live: next && livePieces(l) >= 2 } : l)));
    mark(look.id, true);
    try {
      const r = await api<{ look: AdminLook }>(`/admin/looks/${look.id}`, { method: 'PATCH', body: { active: next } });
      setLooks((ls) => ls && ls.map((l) => (l.id === look.id ? r.look : l)));
      toast.success(next ? t('looks.shown') : t('looks.hiddenToast'));
    } catch (e) {
      setLooks(before);
      toast.error(errorMessage(e));
    } finally {
      mark(look.id, false);
    }
  };

  const move = async (index: number, delta: number) => {
    if (!looks) return;
    const target = index + delta;
    if (target < 0 || target >= looks.length) return;
    const before = looks;
    const next = [...looks];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    setLooks(next);
    try {
      await api('/admin/looks/reorder', { method: 'POST', body: { ids: next.map((l) => l.id) } });
    } catch (e) {
      setLooks(before);
      toast.error(errorMessage(e));
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api(`/admin/looks/${toDelete.id}`, { method: 'DELETE' });
      setLooks((ls) => ls && ls.filter((l) => l.id !== toDelete.id));
      toast.success(t('looks.deleted'));
      setToDelete(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  const newButton = canEdit && (
    <ButtonLink href={href('/admin/looks/new')}>
      <Plus className="h-4 w-4" /> {t('looks.newOutfit')}
    </ButtonLink>
  );

  return (
    <div>
      <PageHeader title={t('looks.outfits')} description={t('looks.listIntro')} actions={newButton || undefined} />

      {error ? (
        <p className="mt-6 rounded-2xl bg-danger/10 px-5 py-3 text-[14px] text-danger">{error}</p>
      ) : !looks ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[380px] rounded-[var(--radius-panel)]" />
          ))}
        </div>
      ) : looks.length === 0 ? (
        <EmptyState icon={<Shirt className="h-7 w-7" />} title={t('looks.empty')} body={t('looks.emptyBody')} action={newButton || undefined} />
      ) : (
        <motion.ul layout className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {looks.map((look, i) => (
              <OutfitCard
                key={look.id}
                look={look}
                number={i + 1}
                first={i === 0}
                last={i === looks.length - 1}
                canEdit={canEdit}
                busy={busy.has(look.id)}
                editHref={href(`/admin/looks/${look.id}`)}
                onToggle={() => toggle(look)}
                onMove={(d) => move(i, d)}
                onDelete={() => setToDelete(look)}
              />
            ))}
          </AnimatePresence>
        </motion.ul>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title={t('looks.deleteTitle', { name: toDelete?.name ?? '' })}
        body={t('looks.deleteBody')}
        confirmLabel={t('delete')}
        tone="danger"
        loading={deleting}
        onConfirm={remove}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

function OutfitCard({
  look,
  number,
  first,
  last,
  canEdit,
  busy,
  editHref,
  onToggle,
  onMove,
  onDelete,
}: {
  look: AdminLook;
  number: number;
  first: boolean;
  last: boolean;
  canEdit: boolean;
  busy: boolean;
  editHref: string;
  onToggle: () => void;
  onMove: (delta: number) => void;
  onDelete: () => void;
}) {
  const { t } = useLocale();
  const pieces = piecesFrom(look.pieces.filter((p) => p.product.active));
  const archived = look.pieces.length - pieces.length;
  const total = pieces.reduce((s, p) => s + p.product.priceCents, 0);
  const count = look.pieces.length;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 380, damping: 34 }}
      className="group flex list-none flex-col overflow-hidden rounded-[var(--radius-panel)] bg-white/60 transition-shadow duration-500 hover:shadow-[0_18px_44px_-30px_rgba(30,26,20,.35)]"
    >
      <Link href={editHref} aria-label={`${t('edit')}: ${look.name}`} className="relative block h-[240px] bg-[linear-gradient(180deg,#f7f6f2_0%,#f1efea_62%,#e8e5de_100%)]">
        <span className="absolute left-4 top-3 text-[12px] font-semibold tabular-nums text-stone">#{pad(number)}</span>
        <span className="absolute right-3 top-3">
          {look.live ? (
            <Badge tone="sage">{t('looks.status.live')}</Badge>
          ) : !look.active ? (
            <Badge tone="dark">{t('looks.status.hidden')}</Badge>
          ) : (
            <Badge tone="warn">{t('looks.status.notShown')}</Badge>
          )}
        </span>
        {pieces.length ? (
          <span className={cn('absolute bottom-4 left-1/2 block w-[88px] -translate-x-1/2 transition duration-500 group-hover:-translate-y-1', !look.active && 'opacity-60 grayscale-[30%]')}>
            <LookFigure look={{ id: look.id, name: look.name, mood: look.mood, pieces }} highlight={null} />
          </span>
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-stone">
            <Shirt className="h-8 w-8" />
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        <Link href={editHref} className="truncate text-[16px] font-semibold tracking-tight hover:underline">
          {look.name}
        </Link>
        {look.mood && <p className="mt-0.5 line-clamp-1 text-[13px] text-stone">{look.mood}</p>}
        <p className="mt-1 text-[12px] tabular-nums text-stone">
          {count === 1 ? t('looks.pieceCountOne') : t('looks.pieceCount', { count })} · {formatPrice(total, { compact: true })}
        </p>
        {(archived > 0 || (look.active && !look.live)) && (
          <p className="mt-2 flex items-start gap-1.5 text-[12px] text-amber-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {archived > 0 && t('looks.archivedCount', { count: archived })}
              {archived > 0 && look.active && !look.live && ' · '}
              {look.active && !look.live && t('looks.notShownWhy')}
            </span>
          </p>
        )}

        <div className="mt-auto flex items-center gap-1 pt-4">
          {canEdit ? (
            <>
              <button
                type="button"
                role="switch"
                aria-checked={look.active}
                aria-label={t('looks.showOnHome')}
                title={t('looks.showOnHome')}
                disabled={busy}
                onClick={onToggle}
                className={cn('relative mr-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60', look.active ? 'bg-sage' : 'bg-ink/15')}
              >
                <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-300', look.active ? 'left-[22px]' : 'left-0.5')} />
              </button>
              <span className="mr-auto hidden text-[12px] text-stone min-[400px]:inline">{look.active ? t('looks.status.on') : t('looks.status.off')}</span>
              <IconAction label={t('looks.moveUp')} disabled={first} onClick={() => onMove(-1)}>
                <ArrowUp className="h-4 w-4" />
              </IconAction>
              <IconAction label={t('looks.moveDown')} disabled={last} onClick={() => onMove(1)}>
                <ArrowDown className="h-4 w-4" />
              </IconAction>
              <Link href={editHref} aria-label={t('edit')} title={t('edit')} className="flex h-9 w-9 items-center justify-center rounded-full text-ink/70 transition hover:bg-white hover:text-ink">
                <Pencil className="h-4 w-4" />
              </Link>
              <IconAction label={t('delete')} onClick={onDelete} danger>
                <Trash2 className="h-4 w-4" />
              </IconAction>
            </>
          ) : (
            <Link href={editHref} className="text-[13px] font-medium underline underline-offset-2">
              {t('looks.viewOutfit')}
            </Link>
          )}
        </div>
      </div>
    </motion.li>
  );
}

function IconAction({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn('flex h-9 w-9 items-center justify-center rounded-full text-ink/70 transition hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent', danger ? 'hover:text-danger' : 'hover:text-ink')}
    >
      {children}
    </button>
  );
}
