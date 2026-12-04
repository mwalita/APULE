/**
 * Small SVG charts (no chart library, so they print and save to PDF exactly as shown).
 * Follows the data-viz rules: thin bars (<= 24px) with a 4px rounded data end and a square baseline,
 * 2px surface gap between stacked segments, hairline gridlines, legend for 2+ series, text in text colours,
 * selective value labels, hover tooltips. Colours are the validated reference palette (blue, orange).
 */
import { Box, Tooltip } from '@mui/material';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export const SERIES = ['#257de0', '#f47230'] as const; // validated: CVD ΔE 26.6, normal ΔE 35.2
const INK = '#191919';
const INK_2 = '#666666';
const GRID = '#e7e7e7';
const AXIS = '#c2c2c2';
const SURFACE = '#ffffff';

export const compactMK = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${+(n / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
  if (a >= 1_000) return `${+(n / 1_000).toFixed(a >= 100_000 ? 0 : 1)}K`;
  return String(n);
};
const fullMK = (n: number) => 'MK ' + n.toLocaleString('en-US');

/** Round tick steps: 1, 2, 2.5, 5 × 10^n. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

function useWidth(fallback = 600) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(Math.max(240, Math.floor(el.getBoundingClientRect().width) || fallback));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, w] as const;
}

/** Path for a bar whose data end (top) has 4px rounded corners and whose baseline end is square. */
function columnPath(x: number, y: number, w: number, h: number, round: boolean) {
  if (h <= 0) return '';
  const r = round ? Math.min(4, h, w / 2) : 0;
  return `M ${x} ${y + h} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h} Z`;
}
function barPath(x: number, y: number, w: number, h: number) {
  if (w <= 0) return '';
  const r = Math.min(4, w, h / 2);
  return `M ${x} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} H ${x} Z`;
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', fontSize: 12, color: INK_2, mb: 0.5 }}>
      {items.map((i) => (
        <Box key={i.label} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: i.color, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }} />
          {i.label}
        </Box>
      ))}
    </Box>
  );
}

const tipBox = (title: string, rows: [string, string, string?][]): ReactNode => (
  <Box sx={{ fontSize: 12, lineHeight: 1.5 }}>
    <Box sx={{ fontWeight: 600, mb: 0.25 }}>{title}</Box>
    {rows.map(([k, v, c]) => (
      <Box key={k} sx={{ display: 'flex', gap: 1.5, justifyContent: 'space-between', alignItems: 'center' }}>
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          {c && <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: c }} />}
          {k}
        </Box>
        <Box sx={{ fontVariantNumeric: 'tabular-nums' }}>{v}</Box>
      </Box>
    ))}
  </Box>
);

export interface ColumnDatum {
  label: string;
  /** short axis label */
  tick?: string;
  values: number[];
}

/**
 * Vertical (stacked) columns over a category axis, e.g. money per day or per month.
 * Labels only the highest column; the axis, tooltip and the table below carry the rest.
 */
export function ColumnChart({ data, series, height = 220, fallbackWidth }: { data: ColumnDatum[]; series: string[]; height?: number; fallbackWidth?: number }) {
  const [ref, width] = useWidth(fallbackWidth);
  const m = { top: 22, right: 8, bottom: 26, left: 48 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const totals = data.map((d) => d.values.reduce((a, v) => a + Math.max(0, v), 0));
  const ticks = niceTicks(Math.max(...totals, 0));
  const top = ticks[ticks.length - 1]!;
  const y = (v: number) => ih - (v / top) * ih;
  const band = iw / Math.max(1, data.length);
  const bw = Math.min(24, band * 0.6);
  const maxI = totals.indexOf(Math.max(...totals));
  const everyNth = Math.ceil((data.length * 44) / iw); // thin out axis labels when crowded

  return (
    <Box ref={ref} sx={{ width: '100%' }}>
      {series.length > 1 && <Legend items={series.map((s, i) => ({ label: s, color: SERIES[i % SERIES.length]! }))} />}
      <svg width={width} height={height} role="img" aria-label={`Column chart: ${series.join(', ')}`} style={{ display: 'block', overflow: 'visible' }}>
        <g transform={`translate(${m.left} ${m.top})`}>
          {ticks.map((t) => (
            <g key={t} transform={`translate(0 ${y(t)})`}>
              <line x1={0} x2={iw} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={-8} dy="0.32em" textAnchor="end" fontSize={11} fill={INK_2} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {compactMK(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = i * band + band / 2;
            let acc = 0;
            const last = d.values.reduce((li, v, k) => (v > 0 ? k : li), -1);
            const segs = d.values.map((v, k) => {
              if (v <= 0) return null;
              const y0 = y(acc);
              acc += v;
              const y1 = y(acc);
              // 2px surface gap between stacked segments
              const gap = k > 0 ? 2 : 0;
              return <path key={k} d={columnPath(cx - bw / 2, y1, bw, y0 - y1 - gap, k === last)} fill={SERIES[k % SERIES.length]} style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }} />;
            });
            return (
              <Tooltip
                key={d.label}
                followCursor
                title={tipBox(d.label, [...d.values.map((v, k) => [series[k]!, fullMK(v), SERIES[k % SERIES.length]] as [string, string, string]), ...(series.length > 1 ? [['Total', fullMK(totals[i]!)] as [string, string]] : [])])}
              >
                <g>
                  <rect x={i * band} y={0} width={band} height={ih} fill="transparent" />
                  {segs}
                  {i === maxI && totals[i]! > 0 && (
                    <text x={cx} y={y(totals[i]!) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill={INK}>
                      {compactMK(totals[i]!)}
                    </text>
                  )}
                  {i % everyNth === 0 && (
                    <text x={cx} y={ih + 16} textAnchor="middle" fontSize={11} fill={INK_2}>
                      {d.tick ?? d.label}
                    </text>
                  )}
                </g>
              </Tooltip>
            );
          })}
        </g>
      </svg>
    </Box>
  );
}

export interface BarDatum {
  label: string;
  value: number;
  /** extra line for the tooltip, e.g. "12 students" */
  note?: string;
}

/** Horizontal ranked bars (single series) with the value at each bar's tip. */
export function BarChart({ data, height, fallbackWidth, valueFormat = fullMK, color = SERIES[0] }: { data: BarDatum[]; height?: number; fallbackWidth?: number; valueFormat?: (n: number) => string; color?: string }) {
  const [ref, width] = useWidth(fallbackWidth);
  const row = 30;
  const h = height ?? data.length * row + 8;
  const labelW = Math.min(170, Math.max(90, ...data.map((d) => d.label.length * 6.6)));
  const valueW = 92;
  const iw = Math.max(40, width - labelW - valueW);
  const max = Math.max(1, ...data.map((d) => d.value));
  const bh = Math.min(18, row - 10);
  return (
    <Box ref={ref} sx={{ width: '100%' }}>
      <svg width={width} height={h} role="img" aria-label="Bar chart" style={{ display: 'block' }}>
        <line x1={labelW} x2={labelW} y1={0} y2={h - 4} stroke={AXIS} strokeWidth={1} shapeRendering="crispEdges" />
        {data.map((d, i) => {
          const w = (Math.max(0, d.value) / max) * iw;
          const yy = i * row + (row - bh) / 2;
          return (
            <Tooltip key={d.label} followCursor title={tipBox(d.label, [[valueFormat === fullMK ? 'Amount' : 'Value', valueFormat(d.value)], ...(d.note ? [['', d.note] as [string, string]] : [])])}>
              <g>
                <rect x={0} y={i * row} width={width} height={row} fill="transparent" />
                <text x={labelW - 8} y={yy + bh / 2} dy="0.32em" textAnchor="end" fontSize={12} fill={INK}>
                  {d.label}
                </text>
                <path d={barPath(labelW, yy, w, bh)} fill={color} style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }} />
                <text x={labelW + w + 6} y={yy + bh / 2} dy="0.32em" fontSize={11} fill={INK_2} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {valueFormat(d.value)}
                </text>
              </g>
            </Tooltip>
          );
        })}
      </svg>
    </Box>
  );
}

export const CHART_SURFACE = SURFACE;

/** Categorical slots in fixed order (validated reference palette); never cycled - extra parts fold into "Other". */
export const CATEGORICAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2'] as const;
const OTHER_COLOUR = '#a3a3a3';

export interface PieDatum {
  label: string;
  value: number;
  /** extra line for the tooltip and legend, e.g. "12 students" */
  note?: string;
}

/** Arc path for a donut slice from angle a0 to a1 (radians, 0 = 12 o'clock, clockwise). */
function arcPath(cx: number, cy: number, r: number, ir: number, a0: number, a1: number) {
  const p = (rad: number, a: number) => `${(cx + rad * Math.sin(a)).toFixed(2)} ${(cy - rad * Math.cos(a)).toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    // full ring: two halves
    return `M ${p(r, 0)} A ${r} ${r} 0 1 1 ${p(r, Math.PI)} A ${r} ${r} 0 1 1 ${p(r, 0)} M ${p(ir, 0)} A ${ir} ${ir} 0 1 0 ${p(ir, Math.PI)} A ${ir} ${ir} 0 1 0 ${p(ir, 0)} Z`;
  }
  return `M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} L ${p(ir, a1)} A ${ir} ${ir} 0 ${large} 0 ${p(ir, a0)} Z`;
}

/**
 * Pie (donut) for one whole split into a few parts, e.g. money by type. Up to 6 slices in fixed colour order,
 * the rest folded into "Other"; 2px surface gap between slices; the legend carries label, value and share,
 * so identity never rests on colour alone. The total sits in the hole.
 */
export function PieChart({ data, size = 168, valueFormat = fullMK, totalLabel = 'Total' }: { data: PieDatum[]; size?: number; valueFormat?: (n: number) => string; totalLabel?: string }) {
  const positive = data.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const parts: (PieDatum & { color: string })[] = positive.slice(0, CATEGORICAL.length).map((d, i) => ({ ...d, color: CATEGORICAL[i]! }));
  const rest = positive.slice(CATEGORICAL.length);
  if (rest.length) {
    // keep "Other" in the last slot so the 6 named parts keep their colours
    if (parts.length === CATEGORICAL.length) rest.unshift(parts.pop()!);
    parts.push({ label: 'Other', value: rest.reduce((a, d) => a + d.value, 0), note: rest.map((d) => d.label).join(', '), color: OTHER_COLOUR });
  }
  const total = parts.reduce((a, d) => a + d.value, 0);
  const r = size / 2;
  const ir = r * 0.6;
  let a = 0;
  const pct = (v: number) => (total ? `${Math.round((v / total) * 1000) / 10}%` : '0%');

  if (!total)
    return (
      <Box sx={{ color: INK_2, fontSize: 13, py: 3, textAlign: 'center' }}>Nothing to show yet.</Box>
    );

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, flexWrap: 'wrap' }}>
      <svg width={size} height={size} role="img" aria-label={`Pie chart: ${parts.map((p) => `${p.label} ${pct(p.value)}`).join(', ')}`} style={{ display: 'block', flexShrink: 0 }}>
        {parts.map((d) => {
          const a0 = a;
          a += (d.value / total) * Math.PI * 2;
          return (
            <Tooltip key={d.label} followCursor title={tipBox(d.label, [[pct(d.value), valueFormat(d.value), d.color], ...(d.note ? [['', d.note] as [string, string]] : [])])}>
              <path
                d={arcPath(r, r, r - 1, ir, a0, a)}
                fill={d.color}
                stroke={SURFACE}
                strokeWidth={parts.length > 1 ? 2 : 0}
                strokeLinejoin="round"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact', cursor: 'default' }}
              />
            </Tooltip>
          );
        })}
        <text x={r} y={r - 6} textAnchor="middle" fontSize={11} fill={INK_2}>
          {totalLabel}
        </text>
        <text x={r} y={r + 12} textAnchor="middle" fontSize={15} fontWeight={600} fill={INK} style={{ fontVariantNumeric: 'tabular-nums' }}>
          {valueFormat === fullMK ? compactMK(total) : valueFormat(total)}
        </text>
      </svg>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, flex: 1, minWidth: 150, fontSize: 13 }}>
        {parts.map((d) => (
          <Box component="li" key={d.label} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.4 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: d.color, flexShrink: 0, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }} />
            <Box sx={{ flex: 1, minWidth: 0, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={d.note ?? d.label}>
              {d.label}
            </Box>
            <Box sx={{ color: INK_2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
              {valueFormat(d.value)} · {pct(d.value)}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
