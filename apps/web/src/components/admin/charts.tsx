'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/*
 * Dashboard charts, hand-built in SVG to the KRAMA look. Specs: 2px lines with a 10% area wash,
 * bars <= 24px with 4px rounded data-ends and a square baseline, 1px solid recessive grid,
 * >= 8px markers with a 2px surface ring, text in text colours (never the series colour),
 * a crosshair/hover tooltip on every chart, keyboard access, and a hidden data table.
 * Palette validated with the dataviz checks on the card surface (#fbfaf7).
 */
export const VIZ = {
  surface: '#fbfaf7',
  accent: '#2f7d3c',
  muted: '#b5afa4',
  grid: 'rgba(18,18,18,0.07)',
  axis: '#8f897f',
} as const;

/** Order-status hues in workflow order (validated: CVD and normal-vision separation pass for adjacent pairs). */
export const STATUS_VIZ = {
  PENDING: { color: '#eda100', text: '#121212' },
  PAID: { color: '#2a78d6', text: '#ffffff' },
  SHIPPED: { color: '#eb6834', text: '#ffffff' },
  DELIVERED: { color: '#1baf7a', text: '#121212' },
  CANCELLED: { color: '#cfcac1', text: '#121212' },
} as const;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A clean axis maximum with four ticks: 0, ¼, ½, ¾, max on round numbers. */
function niceMax(value: number) {
  if (value <= 0) return 4;
  const raw = value / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return step * 4;
}

export function parseDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** `current`: the bucket still in progress (today / this week / this month), labelled so a partial dip isn't misread. */
export function bucketLabel(date: string, unit: 'day' | 'week' | 'month', long = false, current = false) {
  if (current) {
    const now = unit === 'day' ? 'Today' : unit === 'week' ? 'This week' : 'This month';
    return long ? `${now} (so far)` : now;
  }
  const d = parseDay(date);
  if (unit === 'month') return d.toLocaleDateString('en-US', long ? { month: 'long', year: 'numeric' } : { month: 'short' });
  if (unit === 'week') return `${long ? 'Week of ' : ''}${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  return d.toLocaleDateString('en-US', long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
}

function Tooltip({ x, width, children }: { x: number; width: number; children: React.ReactNode }) {
  const w = 190;
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-0 z-10 rounded-2xl border border-ink/5 bg-white/95 px-3.5 py-2.5 text-[12px] shadow-[0_12px_32px_-12px_rgba(30,26,20,.35)] backdrop-blur"
      style={{ left, width: w }}
    >
      {children}
    </div>
  );
}

const LineKey = ({ color }: { color: string }) => <span className="inline-block h-[2px] w-3 shrink-0 rounded-full" style={{ background: color }} />;

export function Legend({ items }: { items: { label: string; color: string; kind?: 'line' | 'box' }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-stone">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.kind === 'box' ? <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} /> : <LineKey color={i.color} />}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/* ---------- Trend (line + area, with the previous period for comparison) ---------- */

type TrendPoint = { date: string; value: number; prev: number };

export function TrendChart({
  points,
  unit,
  format,
  formatAxis,
  label,
  height = 260,
}: {
  points: TrendPoint[];
  unit: 'day' | 'week' | 'month';
  format: (n: number) => string;
  formatAxis: (n: number) => string;
  label: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const pad = { l: 52, r: 16, t: 12, b: 28 };
  const iw = Math.max(1, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const max = niceMax(Math.max(...points.map((p) => Math.max(p.value, p.prev)), 0));
  const x = (i: number) => pad.l + (points.length <= 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = (key: 'value' | 'prev') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
  const area = `${line('value')}L${x(points.length - 1).toFixed(1)},${pad.t + ih}L${x(0).toFixed(1)},${pad.t + ih}Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(iw / 80))));
  const last = points.length - 1;
  // The data can shrink under the pointer (switching 30 days → 12 months): ignore a stale index.
  const shown = active !== null && active <= last ? active : null;

  const pick = (clientX: number, rect: DOMRect) => {
    const i = Math.round(((clientX - rect.left - pad.l) / iw) * (points.length - 1));
    setActive(Math.max(0, Math.min(last, i)));
  };

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && points.length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          className="block overflow-visible rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(last)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? last) - 1));
            if (e.key === 'ArrowRight') setActive((a) => Math.min(last, (a ?? last) + 1));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={VIZ.grid} strokeWidth={1} />
              <text x={pad.l - 10} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={VIZ.axis}>
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % every === 0 || i === last ? (
              <text key={p.date} x={x(i)} y={height - 8} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} fontSize={11} fill={VIZ.axis}>
                {bucketLabel(p.date, unit, false, i === last)}
              </text>
            ) : null,
          )}
          <path d={area} fill={VIZ.accent} fillOpacity={0.1} />
          <path d={line('prev')} fill="none" stroke={VIZ.muted} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <path d={line('value')} fill="none" stroke={VIZ.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {shown === null && <circle cx={x(last)} cy={y(points[last]!.value)} r={4} fill={VIZ.accent} stroke={VIZ.surface} strokeWidth={2} />}
          {shown !== null && (
            <g>
              <line x1={x(shown)} x2={x(shown)} y1={pad.t} y2={pad.t + ih} stroke="#121212" strokeOpacity={0.25} strokeWidth={1} />
              <circle cx={x(shown)} cy={y(points[shown]!.prev)} r={4} fill={VIZ.muted} stroke={VIZ.surface} strokeWidth={2} />
              <circle cx={x(shown)} cy={y(points[shown]!.value)} r={4.5} fill={VIZ.accent} stroke={VIZ.surface} strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {shown !== null && points[shown] && (
        <Tooltip x={x(shown)} width={width}>
          <p className="text-stone">{bucketLabel(points[shown]!.date, unit, true, shown === last)}</p>
          <p className="mt-1 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-stone">
              <LineKey color={VIZ.accent} /> This period
            </span>
            <strong className="text-[14px] tabular-nums text-ink">{format(points[shown]!.value)}</strong>
          </p>
          <p className="mt-0.5 flex items-center justify-between gap-2 text-stone">
            <span className="flex items-center gap-1.5">
              <LineKey color={VIZ.muted} /> Previous
            </span>
            <span className="tabular-nums">{format(points[shown]!.prev)}</span>
          </p>
        </Tooltip>
      )}
      <DataTable caption={label} rows={points.map((p, i) => [bucketLabel(p.date, unit, true, i === last), format(p.value), format(p.prev)])} head={['Period', 'This period', 'Previous period']} />
    </div>
  );
}

/* ---------- Columns (one value per bucket) ---------- */

export function ColumnChart({
  points,
  unit,
  format,
  label,
  height = 200,
}: {
  points: { date: string; value: number; prev?: number }[];
  unit: 'day' | 'week' | 'month';
  format: (n: number) => string;
  label: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const pad = { l: 36, r: 8, t: 18, b: 28 };
  const iw = Math.max(1, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const max = niceMax(Math.max(...points.map((p) => p.value), 0));
  const band = iw / Math.max(1, points.length);
  const bw = Math.max(2, Math.min(24, band * 0.62));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const base = pad.t + ih;
  const peak = points.reduce((best, p, i) => (p.value > (points[best]?.value ?? -1) ? i : best), 0);
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(iw / 70))));

  /** Rounded top (data end), square bottom (baseline). */
  const bar = (cx: number, top: number) => {
    const h = base - top;
    const r = Math.min(4, bw / 2, h);
    const x0 = cx - bw / 2;
    if (h <= 0) return '';
    return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`;
  };

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} className="block overflow-visible" onPointerLeave={() => setActive(null)}>
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t * max)} y2={y(t * max)} stroke={VIZ.grid} strokeWidth={1} />
              <text x={pad.l - 8} y={y(t * max)} dy="0.32em" textAnchor="end" fontSize={11} fill={VIZ.axis}>
                {Math.round(t * max).toLocaleString('en-US')}
              </text>
            </g>
          ))}
          {points.map((p, i) => {
            const cx = pad.l + band * i + band / 2;
            return (
              <g key={p.date}>
                <path d={bar(cx, y(p.value))} fill={VIZ.accent} fillOpacity={active === null || active === i ? 1 : 0.45} />
                {i === peak && p.value > 0 && active === null && (
                  <text x={cx} y={y(p.value) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#121212">
                    {format(p.value)}
                  </text>
                )}
                {(i % every === 0 || i === points.length - 1) && (
                  <text x={cx} y={height - 8} textAnchor="middle" fontSize={11} fill={VIZ.axis}>
                    {bucketLabel(p.date, unit, false, i === points.length - 1)}
                  </text>
                )}
                {/* Hit target: the whole band, not just the painted bar. */}
                <rect
                  x={cx - band / 2}
                  y={pad.t}
                  width={band}
                  height={ih}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${bucketLabel(p.date, unit, true, i === points.length - 1)}: ${format(p.value)}`}
                  className="outline-none"
                  onPointerEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {active !== null && active < points.length && (
        <Tooltip x={pad.l + band * active + band / 2} width={width}>
          <p className="text-stone">{bucketLabel(points[active]!.date, unit, true, active === points.length - 1)}</p>
          <p className="mt-1 text-[14px] font-semibold tabular-nums text-ink">{format(points[active]!.value)}</p>
          {points[active]!.prev !== undefined && <p className="text-stone">Previous period: {format(points[active]!.prev!)}</p>}
        </Tooltip>
      )}
      <DataTable caption={label} rows={points.map((p, i) => [bucketLabel(p.date, unit, true, i === points.length - 1), format(p.value)])} head={['Period', 'Value']} />
    </div>
  );
}

/* ---------- Segmented bar (parts of a whole) ---------- */

export function SegmentedBar({ parts, label }: { parts: { key: string; label: string; value: number; color: string; text: string }[]; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<string | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const visible = parts.filter((p) => p.value > 0);
  const share = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  const gaps = Math.max(0, visible.length - 1) * 2;

  return (
    <div>
      <div ref={ref} role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`} className="relative flex h-7 gap-[2px]">
        {total === 0 ? (
          <div className="h-full w-full rounded-[4px] bg-ink/5" />
        ) : (
          visible.map((p) => {
            const px = ((width - gaps) * p.value) / total;
            return (
              <div
                key={p.key}
                tabIndex={0}
                onPointerEnter={() => setActive(p.key)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(p.key)}
                onBlur={() => setActive(null)}
                aria-label={`${p.label}: ${p.value} (${share(p.value)}%)`}
                className="flex h-full items-center rounded-[4px] px-2 text-[11px] font-semibold tabular-nums outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ink/30"
                style={{ flex: `${p.value} 0 0`, background: p.color, color: p.text, opacity: active && active !== p.key ? 0.55 : 1 }}
              >
                {px >= 38 ? `${share(p.value)}%` : ''}
              </div>
            );
          })
        )}
      </div>
      <ul className="mt-4 space-y-2 text-[13px]">
        {parts.map((p) => (
          <li key={p.key} className={cn('flex items-center gap-2.5 rounded-lg transition-colors', active === p.key && 'bg-ink/[0.03]')}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
            <span className="flex-1 text-ink-soft">{p.label}</span>
            <span className="font-semibold tabular-nums text-ink">{p.value.toLocaleString('en-US')}</span>
            <span className="w-10 text-right tabular-nums text-stone">{share(p.value)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Horizontal bars (rank by magnitude) ---------- */

export function BarList({ items, format, label }: { items: { key: string; label: string; value: number; detail?: string }[]; format: (n: number) => string; label: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul aria-label={label} className="space-y-3.5">
      {items.map((i) => (
        <li key={i.key} className="group" title={i.detail}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate text-ink-soft">{i.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-ink">{format(i.value)}</span>
          </div>
          <div className="h-3 w-full">
            {/* Square at the baseline (left), rounded data-end (right). */}
            <div
              className="h-full rounded-r-[4px] transition-[width,opacity] duration-700 ease-[var(--ease-out-expo)] group-hover:opacity-80"
              style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%`, background: VIZ.accent }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------- Sparkline (stat tiles) ---------- */

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const w = 120;
  const h = 36;
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const x = (i: number) => 4 + (i / (values.length - 1)) * (w - 8);
  const y = (v: number) => h - 5 - (v / max) * (h - 10);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn('h-9 w-[120px]', className)} aria-hidden>
      <path d={d} fill="none" stroke={VIZ.muted} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r={4} fill={VIZ.accent} stroke={VIZ.surface} strokeWidth={2} />
    </svg>
  );
}

/** Screen-reader table with every value a chart draws. */
function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}
