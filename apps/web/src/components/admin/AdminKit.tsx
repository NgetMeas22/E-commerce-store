'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { Pagination as PaginationData, Role } from '@/lib/types';
import { categoryName, type Locale, type Translate, type TranslationKey, type TranslationVars } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useT } from '@/components/providers/LocaleProvider';

/* ---------- Translation helpers ---------- */

/** English needs a singular: `plural(t, n, 'admin.count.ordersOne', 'admin.count.orders')` gives "1 order" / "3 orders". */
export const plural = (t: Translate, n: number, one: TranslationKey, many: TranslationKey, vars?: TranslationVars) => t(n === 1 ? one : many, { count: n, ...vars });

/**
 * Put React nodes (code, bold text, swatches) into a translated sentence: `rich(t('admin.ai.off'), { key: <code>…</code> })`.
 * `t()` without vars leaves `{name}` placeholders in place, so each language keeps its own word order.
 */
export function rich(template: string, nodes: Record<string, React.ReactNode>) {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return name && name in nodes ? <Fragment key={i}>{nodes[name]}</Fragment> : part;
  });
}

const ROLE_KEYS: Record<Role, TranslationKey> = { CUSTOMER: 'admin.role.CUSTOMER', STAFF: 'admin.role.STAFF', ADMIN: 'admin.role.ADMIN', SUPER_ADMIN: 'admin.role.SUPER_ADMIN' };
export const roleLabel = (t: Translate, role: Role) => t(ROLE_KEYS[role]);

/** Category names that arrive without a slug (inventory rows, AI matches): the built-in ones are translated by name. */
export const categoryLabel = (t: Translate, name: string, slug?: string | null) => categoryName(t, slug ?? name.trim().toLowerCase(), name);

/** Locale for back-office dates. */
export const dateLocale = (locale: Locale) => (locale === 'km' ? 'km-KH' : 'en-GB');

/* ---------- State ---------- */

/**
 * List state (page, sort, filters, search) kept in the URL, so views are shareable and Back works.
 * Values equal to the defaults are left out of the URL. Changing anything but `page` returns to page 1.
 */
export function useListParams<T extends Record<string, string>>(defaults: T) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const defaultsRef = useRef(defaults);
  const params = useMemo(() => {
    const out = { ...defaultsRef.current };
    for (const k of Object.keys(out) as (keyof T)[]) {
      const v = search.get(k as string);
      if (v !== null) out[k] = v as T[keyof T];
    }
    return out;
  }, [search]);
  const set = useCallback(
    (patch: Partial<T>) => {
      const next = new URLSearchParams(search.toString());
      const entries = Object.entries('page' in patch ? patch : { ...patch, page: '1' });
      for (const [k, v] of entries) {
        if (v === undefined || v === '' || v === defaultsRef.current[k]) next.delete(k);
        else next.set(k, String(v));
      }
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false });
    },
    [search, pathname, router],
  );
  return [params, set] as const;
}

/** Fetch a list endpoint whenever its params change. Keeps the previous rows visible while reloading. */
export function useAdminList<T>(path: string, params: Record<string, string | undefined>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(params);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<T>(path, { params: JSON.parse(key) })
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [path, key, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, setData, loading, error, reload };
}

/** Selected row ids; cleared whenever the visible rows change. */
export function useSelection(rowIds: string[] | undefined) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const key = rowIds?.join(',');
  useEffect(() => setSelected(new Set()), [key]);
  return [selected, setSelected] as const;
}

/* ---------- Layout ---------- */

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[clamp(28px,4vw,52px)] font-semibold leading-none tracking-[-0.045em]">{title}</h1>
        {description && <p className="mt-2 max-w-xl text-[14px] text-stone">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Toolbar({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 flex flex-wrap items-center gap-2">{children}</div>;
}

/** Search box that reports changes after the user pauses typing. */
export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  const t = useT();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text.trim()), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <label className={cn('flex h-10 w-full min-w-0 items-center gap-2 rounded-full bg-white/70 px-4 focus-within:ring-2 focus-within:ring-ink/15 sm:w-auto', className)}>
      <Search className="h-4 w-4 shrink-0 text-stone" />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="w-full min-w-0 bg-transparent text-[14px] outline-none sm:w-52" />
      {text && (
        <button type="button" aria-label={t('admin.kit.clearSearch')} onClick={() => setText('')} className="rounded-full p-0.5 text-stone hover:text-ink">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </label>
  );
}

export function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 min-w-0 max-w-full cursor-pointer rounded-full border border-ink/10 bg-white/70 pl-4 pr-8 text-[13px] font-medium outline-none hover:bg-white focus:ring-2 focus:ring-ink/15"
    >
      {children}
    </select>
  );
}

/** Pill tabs with counts and a sliding active background. */
export function Tabs<V extends string>({
  value,
  onChange,
  items,
  layoutId,
}: {
  value: V;
  onChange: (v: V) => void;
  items: { value: V; label: string; count?: number }[];
  layoutId: string;
}) {
  return (
    <div role="tablist" className="no-scrollbar mt-6 flex gap-1.5 overflow-x-auto">
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              'relative flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition-[background-color,transform] duration-200 active:scale-95',
              active ? 'text-paper' : 'bg-white/60 hover:bg-white',
            )}
          >
            {active && <motion.span layoutId={layoutId} className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
            <span className="relative">{t.label}</span>
            {t.count !== undefined && <span className={cn('relative rounded-full px-1.5 text-[11px] tabular-nums', active ? 'bg-white/15' : 'bg-ink/5 text-stone')}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Table ---------- */

/** Inset left edge on a row's first cell: sage while hovered, solid when selected. Cheap (box-shadow only). */
const rowEdge = (selected?: boolean) =>
  cn(
    'transition-shadow duration-200',
    selected ? 'shadow-[inset_3px_0_0_0_var(--color-sage)]' : 'shadow-[inset_0_0_0_0_transparent] group-hover/row:shadow-[inset_3px_0_0_0_var(--color-sage)]',
  );

export type Column<T> = {
  key: string;
  header: React.ReactNode;
  /** Server sort key; makes the header clickable. */
  sort?: string;
  className?: string;
  cell: (row: T) => React.ReactNode;
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  sort,
  dir,
  onSort,
  selected,
  onSelect,
  onRowClick,
  empty,
  minWidth = 760,
  label,
  busyIds,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  sort?: string;
  dir?: string;
  onSort?: (sort: string, dir: 'asc' | 'desc') => void;
  selected?: Set<string>;
  onSelect?: (next: Set<string>) => void;
  onRowClick?: (row: T) => void;
  empty: React.ReactNode;
  minWidth?: number;
  label: string;
  /** Rows being changed right now (deleting, archiving…): they pulse and can't be clicked until it's done. */
  busyIds?: Set<string>;
}) {
  const t = useT();
  const ids = rows?.map(rowKey) ?? [];
  const allSelected = !!selected && ids.length > 0 && ids.every((id) => selected.has(id));
  const someSelected = !!selected && ids.some((id) => selected.has(id));
  const span = columns.length + (onSelect ? 1 : 0);

  const toggle = (id: string) => {
    if (!selected || !onSelect) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelect(next);
  };

  return (
    <div className="relative mt-4 overflow-x-auto rounded-[var(--radius-panel)] bg-white/60">
      {/* Reloading: a thin bar runs along the top of the table */}
      {loading && rows && (
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] overflow-hidden">
          <span className="absolute inset-y-0 w-1/3 animate-[table-progress_1.1s_ease-in-out_infinite] rounded-full bg-sage" />
        </span>
      )}
      <table className="w-full text-left text-[14px]" style={{ minWidth }} aria-label={label} aria-busy={loading}>
        <thead className="border-b border-ink/5 text-[12px] text-stone">
          <tr>
            {onSelect && (
              <th className="w-12 py-3 pl-5">
                <input
                  type="checkbox"
                  aria-label={t('admin.kit.selectAll')}
                  className="h-4 w-4 cursor-pointer accent-ink"
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected && !allSelected;
                  }}
                  onChange={() => onSelect(allSelected ? new Set() : new Set(ids))}
                />
              </th>
            )}
            {columns.map((c, i) => {
              const active = c.sort && sort === c.sort;
              return (
                <th key={c.key} scope="col" aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('whitespace-nowrap py-3 pr-3 font-medium', i === 0 && !onSelect && 'pl-5', i === columns.length - 1 && 'pr-5', c.className)}>
                  {c.sort && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(c.sort!, active && dir === 'desc' ? 'asc' : 'desc')}
                      className={cn('inline-flex items-center gap-1 rounded-md hover:text-ink', active && 'text-ink')}
                    >
                      {c.header}
                      {active ? dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" />}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className={cn('transition-opacity duration-300', loading && rows && 'opacity-50')}>
          {!rows ? (
            Array.from({ length: 6 }).map((_, i) => (
              <tr key={i} className="border-t border-ink/5">
                <td colSpan={span} className="px-5 py-3">
                  <div className="skeleton h-10 rounded-xl" />
                </td>
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={span} className="px-5 py-14 text-center text-stone">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const id = rowKey(row);
              const isSelected = selected?.has(id);
              const isBusy = busyIds?.has(id);
              return (
                <tr
                  key={id}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  aria-busy={isBusy || undefined}
                  className={cn('group/row border-t border-ink/5 transition-[background-color,opacity] duration-300', onRowClick && 'cursor-pointer', isSelected ? 'bg-sage/10' : 'hover:bg-white/80', isBusy && 'pointer-events-none animate-pulse opacity-50')}
                >
                  {/* The first cell carries a sage edge on hover / selection, so the active row reads at a glance. */}
                  {onSelect && (
                    <td className={cn('py-2.5 pl-5', rowEdge(isSelected))} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={t('admin.kit.selectRow')} className="h-4 w-4 cursor-pointer accent-ink" checked={!!isSelected} onChange={() => toggle(id)} />
                    </td>
                  )}
                  {columns.map((c, i) => (
                    <td key={c.key} className={cn('py-2.5', i === 0 && !onSelect && cn('pl-5', rowEdge(isSelected)), i === columns.length - 1 && 'pr-5', c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ pagination, onPage, onLimit }: { pagination?: PaginationData; onPage: (page: number) => void; onLimit: (limit: number) => void }) {
  const t = useT();
  if (!pagination) return null;
  const { page, pages, total, limit } = pagination;
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1 text-[13px] text-stone">
      <div className="flex items-center gap-3">
        <span className="tabular-nums">{t('admin.kit.range', { from, to, total })}</span>
        <select aria-label={t('admin.kit.rowsPerPage')} value={limit} onChange={(e) => onLimit(Number(e.target.value))} className="h-8 rounded-full border border-ink/10 bg-white/70 px-2 text-[12px] text-ink outline-none">
          {[10, 20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {t('admin.kit.perPage', { count: n })}
            </option>
          ))}
        </select>
      </div>
      <nav aria-label={t('admin.kit.pagination')} className="flex items-center gap-1">
        <button aria-label={t('admin.kit.prevPage')} disabled={page <= 1} onClick={() => onPage(page - 1)} className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white disabled:opacity-30">
          <ChevronLeft className="h-4 w-4" />
        </button>
        {nums.map((n, i) => (
          <span key={n} className="flex items-center">
            {i > 0 && n - nums[i - 1]! > 1 && <span className="px-1">…</span>}
            <button
              onClick={() => onPage(n)}
              aria-current={n === page ? 'page' : undefined}
              className={cn('h-8 min-w-8 rounded-full px-2 text-[13px] tabular-nums transition-colors', n === page ? 'bg-ink font-semibold text-paper' : 'text-ink hover:bg-white')}
            >
              {n}
            </button>
          </span>
        ))}
        <button aria-label={t('admin.kit.nextPage')} disabled={page >= pages} onClick={() => onPage(page + 1)} className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white disabled:opacity-30">
          <ChevronRight className="h-4 w-4" />
        </button>
      </nav>
    </div>
  );
}

/** Floating glass bar that appears while rows are selected. */
export function BulkBar({ count, onClear, children }: { count: number; onClear: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ y: 90, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 90, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="glass fixed inset-x-3 bottom-[84px] z-40 mx-auto flex max-w-fit flex-wrap items-center gap-2 rounded-[26px] p-2 pl-4 md:bottom-6"
          role="toolbar"
          aria-label={t('admin.kit.bulkActions')}
        >
          <span className="text-[13px] font-semibold tabular-nums">{t('admin.kit.selected', { count })}</span>
          <span className="mx-1 h-5 w-px bg-ink/10" />
          {children}
          <button onClick={onClear} aria-label={t('admin.kit.clearSelection')} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5">
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** "4 Dec 2026" (English) or "4 ធ្នូ 2026" (Khmer). Without a locale it keeps the original US English format. */
export const shortDate = (d: string | Date, locale?: Locale) =>
  new Date(d).toLocaleDateString(locale ? dateLocale(locale) : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });

/** "From date – to – To date" filter. Stays on one line, and takes a full row on phones. */
export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (patch: { from?: string; to?: string }) => void }) {
  const t = useT();
  const input = 'h-10 min-w-0 flex-1 rounded-full border border-ink/10 bg-white/70 px-3 text-[13px] outline-none focus:ring-2 focus:ring-ink/15 sm:flex-none sm:px-4';
  return (
    <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
      <input type="date" aria-label={t('admin.kit.fromDate')} value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value })} className={input} />
      <span className="shrink-0 text-[13px] text-stone">{t('admin.kit.dateTo')}</span>
      <input type="date" aria-label={t('admin.kit.toDate')} value={to} min={from || undefined} onChange={(e) => onChange({ to: e.target.value })} className={input} />
    </div>
  );
}
