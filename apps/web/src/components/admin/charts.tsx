'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion, type Transition } from 'motion/react';
import { cn } from '@/lib/utils';
import { translator, type Locale, type Translate } from '@/lib/i18n';
import { useLocale } from '@/components/providers/LocaleProvider';
import { dateLocale } from './AdminKit';

type I18n = { t: Translate; locale: Locale };
const ENGLISH: I18n = { t: translator('en'), locale: 'en' };

/*
 * Dashboard charts, hand-built in SVG to the KRAMA look. Specs: 2px lines with a 10% area wash,
 * bars <= 24px with 4px rounded data-ends and a square baseline, 1px solid recessive grid,
 * >= 8px markers with a 2px surface ring, text in text colours (never the series colour),
 * a crosshair/hover tooltip on every chart, keyboard access, and a hidden data table.
 * Palette validated with the dataviz checks on the card surface (#fbfaf7).
 *
 * Motion: marks draw or grow in the first time they scroll into view; the crosshair, hover band
 * and tooltip glide between data points on a spring. All of it is skipped under reduced motion.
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
  REFUNDED: { color: '#8b6fd6', text: '#ffffff' },
} as const;

const EASE_OUT = [0.16, 1, 0.3, 1] as const;
/** Pointer-following parts (crosshair, hover band, tooltip). */
const GLIDE: Transition = { type: 'spring', stiffness: 520, damping: 42, mass: 0.6 };
const INSTANT: Transition = { duration: 0 };

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ width: Math.round(entry!.contentRect.width), height: Math.round(entry!.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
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

/**
 * `current`: the bucket still in progress (today / this week / this month), labelled so a partial dip isn't misread.
 * Pass `{ t, locale }` for the visitor's language (English when left out).
 */
export function bucketLabel(date: string, unit: 'day' | 'week' | 'month', long = false, current = false, { t, locale }: I18n = ENGLISH) {
  if (current) {
    const now = t(unit === 'day' ? 'admin.chart.today' : unit === 'week' ? 'admin.chart.thisWeek' : 'admin.chart.thisMonth');
    return long ? t('admin.chart.soFar', { period: now }) : now;
  }
  const d = parseDay(date);
  const loc = dateLocale(locale);
  if (unit === 'month') return d.toLocaleDateString(loc, long ? { month: 'long', year: 'numeric' } : { month: 'short' });
  if (unit === 'week') {
    const day = d.toLocaleDateString(loc, { month: 'short', day: 'numeric' });
    return long ? t('admin.chart.weekOf', { date: day }) : day;
  }
  return d.toLocaleDateString(loc, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
}

const TIP_W = 196;

/** Beside the hovered x (right of it, or left near the right edge), so the tooltip never covers the mark it describes. */
function besideX(x: number, width: number, gap = 14) {
  const left = x + gap + TIP_W <= width ? x + gap : x - gap - TIP_W;
  return Math.max(0, Math.min(width - TIP_W, left));
}

function Tooltip({ left, top = 0, reduce, children }: { left: number; top?: number; reduce: boolean; children: React.ReactNode }) {
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0, x: left, y: top + 6, scale: 0.97 }}
      animate={{ opacity: 1, x: left, y: top, scale: 1 }}
      exit={{ opacity: 0, y: top + 4, scale: 0.98, transition: { duration: reduce ? 0 : 0.12 } }}
      transition={reduce ? INSTANT : { ...GLIDE, opacity: { duration: 0.15 } }}
      className="pointer-events-none absolute left-0 top-0 z-10 rounded-2xl border border-ink/5 bg-white/95 px-3.5 py-2.5 text-[12px] shadow-[0_16px_40px_-14px_rgba(30,26,20,.4)] backdrop-blur"
      style={{ width: TIP_W }}
    >
      {children}
    </motion.div>
  );
}

const LineKey = ({ color }: { color: string }) => <span className="inline-block h-[2px] w-3 shrink-0 rounded-full" style={{ background: color }} />;

const TipRow = ({ label, value, strong, keyColor }: { label: string; value: string; strong?: boolean; keyColor?: string }) => (
  <p className={cn('flex items-center justify-between gap-2', strong ? 'mt-1' : 'mt-0.5 text-stone')}>
    <span className="flex items-center gap-1.5 text-stone">
      {keyColor && <LineKey color={keyColor} />} {label}
    </span>
    {strong ? <strong className="text-[14px] tabular-nums text-ink">{value}</strong> : <span className="tabular-nums">{value}</span>}
  </p>
);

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
  const [ref, { width }] = useSize<HTMLDivElement>();
  const i18n = useLocale();
  const { t } = i18n;
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const reduce = !!useReducedMotion();
  const gradient = `trend-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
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
  const drawn = inView || reduce;
  const glide = reduce ? INSTANT : GLIDE;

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
            if (e.key === 'Home') setActive(0);
            if (e.key === 'End') setActive(last);
          }}
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={VIZ.accent} stopOpacity={0.16} />
              <stop offset="100%" stopColor={VIZ.accent} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={VIZ.grid} strokeWidth={1} />
              <text x={pad.l - 10} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={VIZ.axis}>
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            // Regular ticks, minus one that would crowd the final "Today" label.
            (i % every === 0 && last - i >= Math.ceil(every * 0.6)) || i === last ? (
              <text
                key={p.date}
                x={x(i)}
                y={height - 8}
                textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}
                fontSize={11}
                fill={shown === i ? '#121212' : VIZ.axis}
                className="transition-[fill] duration-200"
              >
                {bucketLabel(p.date, unit, false, i === last, i18n)}
              </text>
            ) : null,
          )}
          <motion.path
            d={area}
            fill={`url(#${gradient})`}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: drawn ? 1 : 0 }}
            transition={{ delay: reduce ? 0 : 0.45, duration: reduce ? 0 : 0.8, ease: EASE_OUT }}
          />
          <motion.path
            d={line('prev')}
            fill="none"
            stroke={VIZ.muted}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: drawn ? 1 : 0 }}
            transition={{ duration: reduce ? 0 : 1.1, ease: EASE_OUT }}
          />
          <motion.path
            d={line('value')}
            fill="none"
            stroke={VIZ.accent}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: drawn ? 1 : 0 }}
            transition={{ delay: reduce ? 0 : 0.15, duration: reduce ? 0 : 1.3, ease: EASE_OUT }}
          />
          {/* Latest point, with a soft "live" pulse while nothing is hovered. */}
          <AnimatePresence>
            {shown === null && drawn && (
              <motion.g key="latest" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: reduce ? 0 : 1.1, duration: 0.3 }}>
                {!reduce && (
                  <motion.circle
                    cx={x(last)}
                    cy={y(points[last]!.value)}
                    fill={VIZ.accent}
                    initial={{ r: 4, opacity: 0.35 }}
                    animate={{ r: 12, opacity: 0 }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                  />
                )}
                <circle cx={x(last)} cy={y(points[last]!.value)} r={4} fill={VIZ.accent} stroke={VIZ.surface} strokeWidth={2} />
              </motion.g>
            )}
          </AnimatePresence>
          {/* Crosshair: snaps to the nearest bucket and glides there. */}
          <AnimatePresence>
            {shown !== null && (
              <motion.g
                key="crosshair"
                initial={{ opacity: 0, x: x(shown) }}
                animate={{ opacity: 1, x: x(shown) }}
                exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.15 } }}
                transition={{ ...glide, opacity: { duration: reduce ? 0 : 0.15 } }}
                className="pointer-events-none"
              >
                <line x1={0} x2={0} y1={pad.t} y2={pad.t + ih} stroke="#121212" strokeOpacity={0.25} strokeWidth={1} />
                <motion.circle cx={0} r={4} fill={VIZ.muted} stroke={VIZ.surface} strokeWidth={2} initial={{ cy: y(points[shown]!.prev) }} animate={{ cy: y(points[shown]!.prev) }} transition={glide} />
                <motion.circle cx={0} r={5} fill={VIZ.accent} stroke={VIZ.surface} strokeWidth={2} initial={{ cy: y(points[shown]!.value) }} animate={{ cy: y(points[shown]!.value) }} transition={glide} />
              </motion.g>
            )}
          </AnimatePresence>
        </svg>
      )}
      <AnimatePresence>
        {shown !== null && points[shown] && (
          <Tooltip key="tip" left={besideX(x(shown), width)} reduce={reduce}>
            <p className="text-stone">{bucketLabel(points[shown]!.date, unit, true, shown === last, i18n)}</p>
            <TipRow strong label={t('admin.word.thisPeriod')} keyColor={VIZ.accent} value={format(points[shown]!.value)} />
            <TipRow label={t('admin.chart.previous')} keyColor={VIZ.muted} value={format(points[shown]!.prev)} />
            <Change now={points[shown]!.value} before={points[shown]!.prev} suffix={t('admin.chart.vsPrevious')} />
          </Tooltip>
        )}
      </AnimatePresence>
      <DataTable
        caption={label}
        rows={points.map((p, i) => [bucketLabel(p.date, unit, true, i === last, i18n), format(p.value), format(p.prev)])}
        head={[t('admin.chart.period'), t('admin.word.thisPeriod'), t('admin.word.previousPeriod')]}
      />
    </div>
  );
}

/** Small change chip for tooltips: "+32% vs previous". Text colour only, never the series colour. */
function Change({ now, before, suffix }: { now: number; before: number; suffix: string }) {
  if (!before) return null;
  const change = (now - before) / before;
  return (
    <p className="mt-1.5 border-t border-ink/5 pt-1.5 text-[11px] text-stone">
      <span className={cn('font-semibold tabular-nums', change >= 0 ? 'text-success' : 'text-danger')}>
        {change >= 0 ? '+' : '−'}
        {Math.abs(change * 100).toFixed(Math.abs(change) < 0.1 && change !== 0 ? 1 : 0)}%
      </span>{' '}
      {suffix}
    </p>
  );
}

/* ---------- Columns (one value per bucket) ---------- */

export function ColumnChart({
  points,
  unit,
  format,
  label,
  height = 200,
  fill = false,
  details,
}: {
  points: { date: string; value: number; prev?: number }[];
  unit: 'day' | 'week' | 'month';
  format: (n: number) => string;
  label: string;
  /** Fixed height in px (ignored with `fill`). */
  height?: number;
  /** Grow to the height of the parent flex column (e.g. to match a taller card beside it). */
  fill?: boolean;
  /** Extra tooltip rows for a bucket, e.g. its revenue. */
  details?: (index: number) => { label: string; value: string }[];
}) {
  const [ref, size] = useSize<HTMLDivElement>();
  const i18n = useLocale();
  const { t } = i18n;
  const inView = useInView(ref, { once: true, amount: 0.25 });
  const reduce = !!useReducedMotion();
  const [active, setActive] = useState<number | null>(null);
  const width = size.width;
  const h = fill ? Math.max(200, size.height) : height;
  const avg = points.length ? points.reduce((s, p) => s + p.value, 0) / points.length : 0;
  const showAvg = avg > 0 && points.length > 1;
  // A right gutter holds the average's label, so it never sits on top of a bar.
  const pad = { l: 36, r: showAvg ? 50 : 8, t: 22, b: 28 };
  const iw = Math.max(1, width - pad.l - pad.r);
  const ih = h - pad.t - pad.b;
  const max = niceMax(Math.max(...points.map((p) => p.value), 0));
  const band = iw / Math.max(1, points.length);
  const bw = Math.max(2, Math.min(24, band * 0.62));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const base = pad.t + ih;
  const cx = (i: number) => pad.l + band * i + band / 2;
  const peak = points.reduce((best, p, i) => (p.value > (points[best]?.value ?? -1) ? i : best), 0);
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(iw / 70))));
  const last = points.length - 1;
  const shown = active !== null && active <= last ? active : null;
  const avgText = avg < 10 ? avg.toFixed(1) : Math.round(avg).toLocaleString('en-US');
  const grown = inView || reduce;
  const stagger = Math.min(0.03, 0.6 / Math.max(1, points.length));
  const glide = reduce ? INSTANT : GLIDE;
  const ready = width > 0 && (!fill || size.height > 0);

  /** Rounded top (data end), square bottom (baseline). */
  const bar = (x: number, top: number) => {
    const bh = base - top;
    const r = Math.min(4, bw / 2, bh);
    const x0 = x - bw / 2;
    if (bh <= 0) return '';
    return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`;
  };

  const pick = (clientX: number, rect: DOMRect) => {
    const i = Math.floor((clientX - rect.left - pad.l) / band);
    setActive(Math.max(0, Math.min(last, i)));
  };

  return (
    <div ref={ref} className={cn('relative', fill && 'min-h-[260px] flex-1')} style={fill ? undefined : { height }}>
      {ready && (
        <svg
          width={width}
          height={h}
          role="img"
          aria-label={label}
          tabIndex={0}
          className={cn('block overflow-visible rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ink/20', fill && 'absolute inset-0')}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(last)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? last) - 1));
            if (e.key === 'ArrowRight') setActive((a) => Math.min(last, (a ?? last) + 1));
            if (e.key === 'Home') setActive(0);
            if (e.key === 'End') setActive(last);
          }}
        >
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t * max)} y2={y(t * max)} stroke={VIZ.grid} strokeWidth={1} />
              <text x={pad.l - 8} y={y(t * max)} dy="0.32em" textAnchor="end" fontSize={11} fill={VIZ.axis}>
                {Math.round(t * max).toLocaleString('en-US')}
              </text>
            </g>
          ))}

          {/* Hover band behind the active column; glides between columns. */}
          <AnimatePresence>
            {shown !== null && (
              <motion.rect
                key="band"
                x={0}
                y={pad.t - 8}
                width={band}
                height={ih + 8}
                rx={Math.min(10, band / 2)}
                fill="#121212"
                className="pointer-events-none"
                initial={{ opacity: 0, x: cx(shown) - band / 2 }}
                animate={{ opacity: 0.045, x: cx(shown) - band / 2 }}
                exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.15 } }}
                transition={{ ...glide, opacity: { duration: reduce ? 0 : 0.15 } }}
              />
            )}
          </AnimatePresence>

          {points.map((p, i) => (
            <motion.path
              key={p.date}
              d={bar(cx(i), y(p.value))}
              fill={VIZ.accent}
              style={{ originY: 1 }}
              initial={reduce ? false : { scaleY: 0, fillOpacity: 1 }}
              animate={{ scaleY: grown ? 1 : 0, fillOpacity: shown === null || shown === i ? 1 : 0.32 }}
              transition={{
                scaleY: reduce ? INSTANT : { delay: i * stagger, type: 'spring', stiffness: 170, damping: 22 },
                fillOpacity: { duration: reduce ? 0 : 0.2 },
              }}
            />
          ))}

          {/* Average reference line: dashed so it never reads as a data series. */}
          {showAvg && (
            <motion.g
              className="pointer-events-none"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: grown ? 1 : 0 }}
              transition={{ delay: reduce ? 0 : 0.75, duration: 0.4 }}
            >
              <title>{t(unit === 'day' ? 'admin.chart.avgPer.day' : unit === 'week' ? 'admin.chart.avgPer.week' : 'admin.chart.avgPer.month', { value: avgText })}</title>
              <line x1={pad.l} x2={width - pad.r + 4} y1={y(avg)} y2={y(avg)} stroke="#121212" strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 4" />
              <text x={width - pad.r + 8} y={y(avg)} dy="-0.25em" fontSize={10.5} fontWeight={600} fill={VIZ.axis}>
                {t('admin.chart.avg')}
              </text>
              <text x={width - pad.r + 8} y={y(avg)} dy="1.05em" fontSize={11} fontWeight={600} fill="#121212" className="tabular-nums">
                {avgText}
              </text>
            </motion.g>
          )}

          {/* Selective direct label: the peak only, while nothing is hovered. */}
          <AnimatePresence>
            {shown === null && points[peak] && points[peak]!.value > 0 && grown && (
              <motion.text
                key="peak"
                x={cx(peak)}
                y={y(points[peak]!.value) - 7}
                textAnchor="middle"
                fontSize={11}
                fontWeight={600}
                fill="#121212"
                stroke={VIZ.surface}
                strokeWidth={3}
                paintOrder="stroke"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ delay: reduce ? 0 : 0.6, duration: 0.25 }}
              >
                {format(points[peak]!.value)}
              </motion.text>
            )}
          </AnimatePresence>

          {points.map((p, i) =>
            // Regular ticks, minus one that would crowd the final "Today" label.
            (i % every === 0 && last - i >= Math.ceil(every * 0.6)) || i === last ? (
              <text key={p.date} x={cx(i)} y={h - 8} textAnchor="middle" fontSize={11} fill={shown === i ? '#121212' : VIZ.axis} className="transition-[fill] duration-200">
                {bucketLabel(p.date, unit, false, i === last, i18n)}
              </text>
            ) : null,
          )}
        </svg>
      )}
      <AnimatePresence>
        {shown !== null && points[shown] && (
          <Tooltip key="tip" left={besideX(cx(shown) + bw / 2 - 4, width)} top={8} reduce={reduce}>
            <p className="text-stone">{bucketLabel(points[shown]!.date, unit, true, shown === last, i18n)}</p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">{format(points[shown]!.value)}</p>
            {details?.(shown).map((d) => <TipRow key={d.label} label={d.label} value={d.value} />)}
            {points[shown]!.prev !== undefined && <TipRow label={t('admin.word.previousPeriod')} value={format(points[shown]!.prev!)} />}
            <Change now={points[shown]!.value} before={avg} suffix={t('admin.chart.vsAverage', { value: avgText })} />
          </Tooltip>
        )}
      </AnimatePresence>
      <DataTable
        caption={label}
        rows={points.map((p, i) => [bucketLabel(p.date, unit, true, i === last, i18n), format(p.value), ...(details?.(i).map((d) => d.value) ?? [])])}
        head={[t('admin.chart.period'), t('admin.chart.value'), ...(points.length && details ? details(0).map((d) => d.label) : [])]}
      />
    </div>
  );
}

/* ---------- Segmented bar (parts of a whole) ---------- */

export function SegmentedBar({ parts, label }: { parts: { key: string; label: string; value: number; color: string; text: string }[]; label: string }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const reduce = !!useReducedMotion();
  const [active, setActive] = useState<string | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const visible = parts.filter((p) => p.value > 0);
  const share = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  const gaps = Math.max(0, visible.length - 1) * 2;

  return (
    <div>
      {/* The whole bar wipes in from the baseline (left) once. */}
      <motion.div
        ref={ref}
        role="img"
        aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}
        className="relative flex h-7 gap-[2px]"
        initial={reduce ? false : { clipPath: 'inset(0 100% 0 0)' }}
        animate={{ clipPath: inView || reduce ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)' }}
        transition={{ duration: reduce ? 0 : 1, ease: EASE_OUT }}
      >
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
                className="flex h-full items-center rounded-[4px] px-2 text-[11px] font-semibold tabular-nums outline-none transition-[opacity,filter] duration-200 hover:brightness-105 focus-visible:ring-2 focus-visible:ring-ink/30"
                style={{ flex: `${p.value} 0 0`, background: p.color, color: p.text, opacity: active && active !== p.key ? 0.45 : 1 }}
              >
                {px >= 38 ? `${share(p.value)}%` : ''}
              </div>
            );
          })
        )}
      </motion.div>
      <ul className="mt-4 space-y-1 text-[13px]">
        {parts.map((p) => (
          <li
            key={p.key}
            onPointerEnter={() => p.value > 0 && setActive(p.key)}
            onPointerLeave={() => setActive(null)}
            className={cn(
              '-mx-2 flex items-center gap-2.5 rounded-xl px-2 py-1 transition-[background-color,opacity] duration-200',
              active === p.key && 'bg-white/90',
              active && active !== p.key && 'opacity-60',
            )}
          >
            <span className={cn('h-2.5 w-2.5 shrink-0 rounded-[3px] transition-transform duration-200', active === p.key && 'scale-125')} style={{ background: p.color }} />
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

export function BarList({
  items,
  format,
  label,
  shareLabel: shareLabelProp,
}: {
  items: { key: string; label: string; value: number; detail?: string }[];
  format: (n: number) => string;
  label: string;
  /** Wording after the share on hover, e.g. "of revenue". */
  shareLabel?: string;
}) {
  const t = useLocale().t;
  const shareLabel = shareLabelProp ?? t('admin.chart.ofTotal');
  const ref = useRef<HTMLUListElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  const reduce = !!useReducedMotion();
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(...items.map((i) => i.value), 1);
  const total = items.reduce((s, i) => s + i.value, 0);
  const grown = inView || reduce;

  return (
    <ul ref={ref} aria-label={label} className="-mx-2 space-y-1" onPointerLeave={() => setActive(null)}>
      {items.map((i, idx) => {
        const on = active === i.key;
        const dim = active !== null && !on;
        const pct = total ? (i.value / total) * 100 : 0;
        const pctText = `${pct < 1 && pct > 0 ? '<1' : Math.round(pct)}%`;
        return (
          <li
            key={i.key}
            tabIndex={0}
            onPointerEnter={() => setActive(i.key)}
            onFocus={() => setActive(i.key)}
            onBlur={() => setActive(null)}
            aria-label={`${i.label}: ${format(i.value)}, ${pctText} ${shareLabel}${i.detail ? `, ${i.detail}` : ''}`}
            className={cn(
              'rounded-2xl px-2 py-2 outline-none transition-[background-color,opacity,translate,box-shadow] duration-300 ease-[var(--ease-out-expo)] focus-visible:ring-2 focus-visible:ring-ink/20',
              on && 'bg-white/90 shadow-[0_12px_28px_-18px_rgba(30,26,20,.45)] motion-safe:-translate-y-0.5',
              dim && 'opacity-55',
            )}
          >
            <div className="mb-1.5 flex items-baseline gap-3 text-[13px]">
              <span className={cn('min-w-0 flex-1 truncate transition-colors duration-200', on ? 'text-ink' : 'text-ink-soft')}>{i.label}</span>
              {/* Revealed on hover/focus; space is reserved so nothing shifts. */}
              <span
                aria-hidden
                className={cn('shrink-0 text-[12px] tabular-nums text-stone transition-[opacity,translate] duration-300', on ? 'translate-x-0 opacity-100' : 'translate-x-1 opacity-0')}
              >
                <span className="font-semibold text-ink-soft">{pctText}</span> {shareLabel}
                {i.detail ? ` · ${i.detail}` : ''}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-ink">{format(i.value)}</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-[5px] bg-ink/[0.05]">
              {/* Square at the baseline (left), rounded data-end (right). */}
              <motion.div
                className={cn('relative h-full overflow-hidden rounded-r-[4px] transition-[filter] duration-300', on && 'brightness-[1.18] saturate-[1.1]')}
                style={{ background: VIZ.accent }}
                initial={reduce ? false : { width: '0%' }}
                animate={{ width: grown ? `${Math.max(1.5, (i.value / max) * 100)}%` : '0%' }}
                transition={{ delay: reduce ? 0 : idx * 0.07, duration: reduce ? 0 : 0.9, ease: EASE_OUT }}
              >
                {/* Light sweep across the hovered bar. */}
                {!reduce && (
                  <motion.span
                    aria-hidden
                    className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-white/0 via-white/40 to-white/0"
                    initial={false}
                    animate={on ? { left: ['-35%', '105%'], opacity: 1 } : { left: '-35%', opacity: 0 }}
                    transition={on ? { duration: 0.8, ease: 'easeInOut' } : { duration: 0 }}
                  />
                )}
              </motion.div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Sparkline (stat tiles) ---------- */

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const reduce = !!useReducedMotion();
  const w = 120;
  const h = 36;
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const x = (i: number) => 4 + (i / (values.length - 1)) * (w - 8);
  const y = (v: number) => h - 5 - (v / max) * (h - 10);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const drawn = inView || reduce;
  return (
    // Shrinks with its container (a long value beside it takes priority), up to 120px.
    <svg ref={ref} viewBox={`0 0 ${w} ${h}`} className={cn('h-9 w-full min-w-0 max-w-[120px] overflow-visible', className)} aria-hidden>
      <motion.path
        d={d}
        fill="none"
        stroke={VIZ.muted}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: drawn ? 1 : 0 }}
        transition={{ delay: reduce ? 0 : 0.25, duration: reduce ? 0 : 1.1, ease: EASE_OUT }}
      />
      <motion.circle
        cx={x(values.length - 1)}
        cy={y(values.at(-1)!)}
        r={4}
        fill={VIZ.accent}
        stroke={VIZ.surface}
        strokeWidth={2}
        style={{ originX: 0.5, originY: 0.5 }}
        initial={reduce ? false : { scale: 0 }}
        animate={{ scale: drawn ? 1 : 0 }}
        transition={{ delay: reduce ? 0 : 1.15, type: 'spring', stiffness: 500, damping: 18 }}
      />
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
