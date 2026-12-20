"use client";

// Small, dependency-free SVG charts for the income analysis dashboard.
// Every chart has a hover / keyboard tooltip and a table view; colors are
// assigned by role (see .ia-viz in globals.css), never cycled.

import { useEffect, useRef, useState, type ReactNode } from "react";

export const SERIES = [1, 2, 3, 4, 5, 6].map((n) => `var(--series-${n})`);

export type Series = { key: string; name: string; color: string; values: (number | null)[] };
type Extra = { label: string; value: string };

// ---------- helpers ----------

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    setW(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (min === max) max = min === 0 ? 1 : min + Math.abs(min) * 0.1;
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}

export function compactMoney(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "-" : "";
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "")}k`;
  return `${s}$${Math.round(a)}`;
}

// A bar from the baseline to the value, rounded only at the data end.
function barPath(x: number, w: number, yBase: number, yEnd: number, round: boolean): string {
  const h = Math.abs(yEnd - yBase);
  if (h < 0.5 || w <= 0) return "";
  const r = round ? Math.min(4, w / 2, h) : 0;
  const up = yEnd < yBase;
  if (up) {
    return `M${x},${yBase}V${yEnd + r}Q${x},${yEnd} ${x + r},${yEnd}H${x + w - r}Q${x + w},${yEnd} ${x + w},${yEnd + r}V${yBase}Z`;
  }
  return `M${x},${yBase}V${yEnd - r}Q${x},${yEnd} ${x + r},${yEnd}H${x + w - r}Q${x + w},${yEnd} ${x + w},${yEnd - r}V${yBase}Z`;
}

const approxTextW = (s: string, px = 11) => s.length * px * 0.6;

// ---------- frame: title, legend, table toggle ----------

export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  children,
  wide,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: { name: string; color: string; dashed?: boolean }[];
  table: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <figure className={`ia-chart${wide ? " wide" : ""}`}>
      <figcaption className="ia-chart-head">
        <div>
          <div className="ia-chart-title">{title}</div>
          {subtitle && <div className="ia-hint">{subtitle}</div>}
        </div>
        <button type="button" className="ia-link" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
          {showTable ? "Chart" : "Table"}
        </button>
      </figcaption>
      {legend && legend.length > 1 && !showTable && (
        <div className="ia-legend">
          {legend.map((l) => (
            <span key={l.name}>
              <i className={l.dashed ? "dashed" : ""} style={{ background: l.dashed ? undefined : l.color, borderColor: l.color }} />
              {l.name}
            </span>
          ))}
        </div>
      )}
      {showTable ? <div className="table-wrap ia-chart-table">{table}</div> : children}
    </figure>
  );
}

// Simple data table for a chart: one row per category.
export function SeriesTable({
  categories,
  series,
  fmt,
  extra,
  firstHeader = "",
}: {
  categories: string[];
  series: Series[];
  fmt: (n: number) => string;
  extra?: { name: string; values: string[] }[];
  firstHeader?: string;
}) {
  return (
    <table className="data ia-table">
      <thead>
        <tr>
          <th>{firstHeader}</th>
          {series.map((s) => (
            <th key={s.key} className="num">{s.name}</th>
          ))}
          {extra?.map((e) => (
            <th key={e.name} className="num">{e.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {categories.map((c, i) => (
          <tr key={c}>
            <td>{c}</td>
            {series.map((s) => (
              <td key={s.key} className="num">{s.values[i] === null ? "—" : fmt(s.values[i] as number)}</td>
            ))}
            {extra?.map((e) => (
              <td key={e.name} className="num">{e.values[i]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------- tooltip ----------

function Tooltip({ x, y, width, title, rows, extra }: { x: number; y: number; width: number; title: string; rows: { name: string; color: string; value: string; dashed?: boolean }[]; extra?: Extra[] }) {
  const tipW = 200;
  const left = Math.max(0, Math.min(width - tipW, x + 12 > width - tipW ? x - tipW - 12 : x + 12));
  return (
    <div className="ia-tip" style={{ left, top: Math.max(0, y) }} role="presentation">
      <b>{title}</b>
      {rows.map((r) => (
        <div key={r.name} className="ia-tip-row">
          <span>
            <i className={r.dashed ? "dashed" : ""} style={{ background: r.dashed ? undefined : r.color, borderColor: r.color }} />
            {r.name}
          </span>
          <span>{r.value}</span>
        </div>
      ))}
      {extra?.map((e) => (
        <div key={e.label} className="ia-tip-row ia-tip-extra">
          <span>{e.label}</span>
          <span>{e.value}</span>
        </div>
      ))}
    </div>
  );
}

// Hover / focus index shared by the bar and line charts.
function useHover(n: number) {
  const [idx, setIdx] = useState<number | null>(null);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") setIdx((i) => (i === null ? 0 : Math.min(n - 1, i + 1)));
    else if (e.key === "ArrowLeft") setIdx((i) => (i === null ? n - 1 : Math.max(0, i - 1)));
    else if (e.key === "Escape") setIdx(null);
    else return;
    e.preventDefault();
  };
  return { idx, setIdx, onKey };
}

type RefLine = { value: number; label: string };
type Marker = { after: number; label: string }; // vertical dashed line after category index

const M = { top: 14, bottom: 26, right: 12 };

// ---------- bar chart (stacked or grouped, handles negatives) ----------

export function BarChart({
  categories,
  series,
  stacked = false,
  fmt,
  axisFmt,
  height = 220,
  refLines = [],
  markers = [],
  tooltipExtra,
  label,
}: {
  categories: string[];
  series: Series[]; // stacked: first series sits on the baseline
  stacked?: boolean;
  fmt: (n: number) => string;
  axisFmt: (n: number) => string;
  height?: number;
  refLines?: RefLine[];
  markers?: Marker[];
  tooltipExtra?: (i: number) => Extra[];
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const n = categories.length;
  const { idx, setIdx, onKey } = useHover(n);

  // Domain
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    if (stacked) {
      let p = 0;
      let q = 0;
      for (const s of series) {
        const v = s.values[i] ?? 0;
        if (v >= 0) p += v;
        else q += v;
      }
      hi = Math.max(hi, p);
      lo = Math.min(lo, q);
    } else {
      for (const s of series) {
        const v = s.values[i] ?? 0;
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
      }
    }
  }
  for (const r of refLines) {
    hi = Math.max(hi, r.value);
    lo = Math.min(lo, r.value);
  }
  const ticks = niceTicks(lo, hi);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const left = Math.max(...ticks.map((t) => approxTextW(axisFmt(t)))) + 10;
  const plotW = Math.max(10, width - left - M.right);
  const plotH = height - M.top - M.bottom;
  const y = (v: number) => M.top + ((yMax - v) / (yMax - yMin || 1)) * plotH;
  const band = plotW / Math.max(1, n);
  const groupW = Math.min(band * 0.7, stacked ? 56 : 28 * series.length);
  const barW = stacked ? groupW : Math.max(2, (groupW - 2 * (series.length - 1)) / series.length);
  const labelEvery = Math.max(1, Math.ceil(approxTextW(categories.reduce((a, c) => (c.length > a.length ? c : a), "")) / band + 0.3));

  const bars: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = left + band * i + (band - groupW) / 2;
    if (stacked) {
      let pos = 0;
      let negv = 0;
      // Outermost segment on each side gets the rounded end.
      const lastPos = [...series].reverse().find((s) => (s.values[i] ?? 0) > 0)?.key;
      const lastNeg = [...series].reverse().find((s) => (s.values[i] ?? 0) < 0)?.key;
      for (const s of series) {
        const v = s.values[i] ?? 0;
        if (v === 0) continue;
        const from = v > 0 ? pos : negv;
        const to = from + v;
        if (v > 0) pos = to;
        else negv = to;
        // 2px surface gap between stacked segments
        const gap = from === 0 ? 0 : 1;
        const yb = y(from) + (v > 0 ? -gap : gap);
        const ye = y(to) + (v > 0 ? gap : -gap);
        const d = barPath(x0, barW, yb, ye, s.key === (v > 0 ? lastPos : lastNeg));
        if (d) bars.push(<path key={`${s.key}-${i}`} d={d} fill={s.color} opacity={idx === null || idx === i ? 1 : 0.45} />);
      }
    } else {
      series.forEach((s, k) => {
        const v = s.values[i];
        if (v === null || v === 0) return;
        const d = barPath(x0 + k * (barW + 2), barW, y(0), y(v), true);
        if (d) bars.push(<path key={`${s.key}-${i}`} d={d} fill={s.color} opacity={idx === null || idx === i ? 1 : 0.45} />);
      });
    }
  }

  const pick = (clientX: number, rect: DOMRect) => {
    const i = Math.floor((clientX - rect.left - left) / band);
    setIdx(i >= 0 && i < n ? i : null);
  };

  return (
    <div className="ia-plot" ref={ref}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setIdx(null)}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setIdx(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} className={t === 0 ? "ia-axis" : "ia-grid"} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="ia-tick">{axisFmt(t)}</text>
            </g>
          ))}
          {idx !== null && <rect x={left + band * idx} y={M.top} width={band} height={plotH} className="ia-hoverband" />}
          {bars}
          {refLines.map((r) => (
            <g key={r.label}>
              <line x1={left} x2={left + plotW} y1={y(r.value)} y2={y(r.value)} className="ia-ref" />
              <text x={left + plotW} y={y(r.value) - 4} textAnchor="end" className="ia-ref-label">{r.label}</text>
            </g>
          ))}
          {markers.map((m) => {
            const x = left + band * (m.after + 1);
            const anchorEnd = x > left + plotW * 0.6;
            return (
              <g key={m.label}>
                <line x1={x} x2={x} y1={M.top} y2={M.top + plotH} className="ia-ref" />
                <text x={x + (anchorEnd ? -4 : 4)} y={M.top + 10} textAnchor={anchorEnd ? "end" : "start"} className="ia-ref-label">{m.label}</text>
              </g>
            );
          })}
          {categories.map((c, i) =>
            i % labelEvery === 0 || i === idx ? (
              <text key={c} x={left + band * i + band / 2} y={height - 8} textAnchor="middle" className={`ia-tick${i === idx ? " on" : ""}`}>{c}</text>
            ) : null
          )}
        </svg>
      )}
      {idx !== null && width > 0 && (
        <Tooltip
          x={left + band * idx + band / 2}
          y={M.top}
          width={width}
          title={categories[idx]}
          rows={(stacked ? [...series].reverse() : series).map((s) => ({ name: s.name, color: s.color, value: s.values[idx] === null ? "—" : fmt(s.values[idx] as number) }))}
          extra={tooltipExtra?.(idx)}
        />
      )}
    </div>
  );
}

// ---------- line chart ----------

export function LineChart({
  categories,
  series,
  fmt,
  axisFmt,
  height = 220,
  domain,
  refLines = [],
  fillBetween,
  tooltipExtra,
  label,
}: {
  categories: string[];
  series: Series[];
  fmt: (n: number) => string;
  axisFmt: (n: number) => string;
  height?: number;
  domain?: [number, number];
  refLines?: RefLine[];
  fillBetween?: [string, string, string]; // upper series key, lower series key, fill color
  tooltipExtra?: (i: number) => Extra[];
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const n = categories.length;
  const { idx, setIdx, onKey } = useHover(n);
  const vals = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const lo0 = domain ? domain[0] : Math.min(0, ...vals, ...refLines.map((r) => r.value));
  const hi0 = domain ? domain[1] : Math.max(0, ...vals, ...refLines.map((r) => r.value));
  const ticks = niceTicks(lo0, hi0);
  const yMin = domain ? domain[0] : ticks[0];
  const yMax = domain ? domain[1] : ticks[ticks.length - 1];
  const left = Math.max(...ticks.map((t) => approxTextW(axisFmt(t)))) + 10;
  // Room on the right for end-of-line names.
  const right = Math.min(120, Math.max(...series.map((s) => approxTextW(s.name))) + 14);
  const plotW = Math.max(10, width - left - right);
  const plotH = height - M.top - M.bottom;
  const y = (v: number) => M.top + ((yMax - v) / (yMax - yMin || 1)) * plotH;
  const x = (i: number) => left + (n <= 1 ? plotW / 2 : (plotW * i) / (n - 1));
  const labelEvery = Math.max(1, Math.ceil((approxTextW(categories.reduce((a, c) => (c.length > a.length ? c : a), "")) + 8) / (plotW / Math.max(1, n - 1))));

  const pathFor = (s: Series) => {
    let d = "";
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i)},${y(v)}`;
      pen = true;
    });
    return d;
  };

  // Put a reference line's name above the line, or below it if a series starts just above.
  const refLabelY = (v: number) => {
    const crowded = series.some((s) => {
      const first = s.values.find((x) => x !== null);
      return first !== undefined && first !== null && y(first) < y(v) && y(v) - y(first) < 16;
    });
    return crowded ? y(v) + 13 : y(v) - 4;
  };

  let fill: ReactNode = null;
  if (fillBetween) {
    const up = series.find((s) => s.key === fillBetween[0]);
    const dn = series.find((s) => s.key === fillBetween[1]);
    if (up && dn) {
      const pts = up.values.map((v, i) => (v === null || dn.values[i] === null ? null : i)).filter((i): i is number => i !== null);
      if (pts.length > 1) {
        const d =
          `M${pts.map((i) => `${x(i)},${y(up.values[i] as number)}`).join("L")}` +
          `L${[...pts].reverse().map((i) => `${x(i)},${y(dn.values[i] as number)}`).join("L")}Z`;
        fill = <path d={d} fill={fillBetween[2]} opacity={0.14} />;
      }
    }
  }

  // End labels, nudged apart so they don't collide.
  const ends = series
    .map((s) => {
      const lastI = s.values.map((v, i) => (v === null ? -1 : i)).reduce((a, b) => Math.max(a, b), -1);
      return lastI < 0 ? null : { s, yy: y(s.values[lastI] as number), xx: x(lastI) };
    })
    .filter((e): e is { s: Series; yy: number; xx: number } => e !== null)
    .sort((a, b) => a.yy - b.yy);
  for (let k = 1; k < ends.length; k++) if (ends[k].yy - ends[k - 1].yy < 13) ends[k].yy = ends[k - 1].yy + 13;

  const pick = (clientX: number, rect: DOMRect) => {
    if (n === 0) return;
    const rel = clientX - rect.left - left;
    const i = n <= 1 ? 0 : Math.round((rel / plotW) * (n - 1));
    setIdx(i >= 0 && i < n ? i : null);
  };

  return (
    <div className="ia-plot" ref={ref}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setIdx(null)}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setIdx(null)}
        >
          {ticks.filter((t) => t >= yMin && t <= yMax).map((t) => (
            <g key={t}>
              <line x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} className={t === 0 ? "ia-axis" : "ia-grid"} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="ia-tick">{axisFmt(t)}</text>
            </g>
          ))}
          {fill}
          {refLines.map((r) => (
            <g key={r.label}>
              <line x1={left} x2={left + plotW} y1={y(r.value)} y2={y(r.value)} className="ia-ref" />
              <text x={left + 4} y={refLabelY(r.value)} className="ia-ref-label">{r.label}</text>
            </g>
          ))}
          {idx !== null && <line x1={x(idx)} x2={x(idx)} y1={M.top} y2={M.top + plotH} className="ia-crosshair" />}
          {series.map((s) => (
            <path key={s.key} d={pathFor(s)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {series.map((s) =>
            s.values.map((v, i) =>
              v === null || (n > 8 && i !== idx) ? null : (
                <circle key={`${s.key}-${i}`} cx={x(i)} cy={y(v)} r={i === idx ? 5 : 4} fill={s.color} className="ia-dot" />
              )
            )
          )}
          {ends.map((e) => (
            <text key={e.s.key} x={e.xx + 8} y={e.yy} dy="0.32em" className="ia-endlabel">{e.s.name}</text>
          ))}
          {categories.map((c, i) =>
            i % labelEvery === 0 || i === idx ? (
              <text key={c} x={x(i)} y={height - 8} textAnchor="middle" className={`ia-tick${i === idx ? " on" : ""}`}>{c}</text>
            ) : null
          )}
        </svg>
      )}
      {idx !== null && width > 0 && (
        <Tooltip
          x={x(idx)}
          y={M.top}
          width={width}
          title={categories[idx]}
          rows={series.map((s) => ({ name: s.name, color: s.color, value: s.values[idx] === null ? "—" : fmt(s.values[idx] as number) }))}
          extra={tooltipExtra?.(idx)}
        />
      )}
    </div>
  );
}

// ---------- horizontal stacked bars (one row per party) ----------

export function HBarChart({
  rows,
  segments,
  fmt,
  axisFmt,
  marker,
  label,
}: {
  rows: { name: string; values: number[]; marker?: number }[];
  segments: { key: string; name: string; color: string }[];
  fmt: (n: number) => string;
  axisFmt: (n: number) => string;
  marker?: string; // name of the per-row marker (e.g. "Put in")
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [idx, setIdx] = useState<number | null>(null);
  const rowH = 34;
  const top = 6;
  const bottom = 24;
  const height = top + rows.length * rowH + bottom;
  let lo = 0;
  let hi = 0;
  for (const r of rows) {
    hi = Math.max(hi, r.values.filter((v) => v > 0).reduce((a, b) => a + b, 0), r.marker ?? 0);
    lo = Math.min(lo, r.values.filter((v) => v < 0).reduce((a, b) => a + b, 0));
  }
  const ticks = niceTicks(lo, hi);
  const xMin = ticks[0];
  const xMax = ticks[ticks.length - 1];
  const left = Math.min(150, Math.max(...rows.map((r) => approxTextW(r.name, 12))) + 12);
  const plotW = Math.max(10, width - left - 16);
  const x = (v: number) => left + ((v - xMin) / (xMax - xMin || 1)) * plotW;
  const barH = 18;

  return (
    <div className="ia-plot" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} onPointerLeave={() => setIdx(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line y1={top} y2={top + rows.length * rowH} x1={x(t)} x2={x(t)} className={t === 0 ? "ia-axis" : "ia-grid"} />
              <text y={height - 8} x={x(t)} textAnchor="middle" className="ia-tick">{axisFmt(t)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const yy = top + i * rowH + (rowH - barH) / 2;
            let pos = 0;
            let negv = 0;
            const lastPos = segments.map((s, k) => (r.values[k] > 0 ? k : -1)).reduce((a, b) => Math.max(a, b), -1);
            const lastNeg = segments.map((s, k) => (r.values[k] < 0 ? k : -1)).reduce((a, b) => Math.max(a, b), -1);
            return (
              <g key={r.name} onPointerEnter={() => setIdx(i)} opacity={idx === null || idx === i ? 1 : 0.5}>
                <rect x={0} y={top + i * rowH} width={width} height={rowH} fill="transparent" />
                <text x={left - 8} y={yy + barH / 2} dy="0.32em" textAnchor="end" className="ia-rowlabel">{r.name}</text>
                {segments.map((s, k) => {
                  const v = r.values[k];
                  if (!v) return null;
                  const from = v > 0 ? pos : negv;
                  const to = from + v;
                  if (v > 0) pos = to;
                  else negv = to;
                  const gap = from === 0 ? 0 : 1;
                  const a = x(from) + (v > 0 ? gap : -gap);
                  const b = x(to) + (v > 0 ? -gap : gap);
                  const round = k === (v > 0 ? lastPos : lastNeg);
                  const rr = round ? Math.min(4, Math.abs(b - a)) : 0;
                  const xa = Math.min(a, b);
                  const w = Math.abs(b - a);
                  if (w < 0.5) return null;
                  // rounded on the data end only
                  const d =
                    v > 0
                      ? `M${xa},${yy}H${xa + w - rr}Q${xa + w},${yy} ${xa + w},${yy + rr}V${yy + barH - rr}Q${xa + w},${yy + barH} ${xa + w - rr},${yy + barH}H${xa}Z`
                      : `M${xa + w},${yy}H${xa + rr}Q${xa},${yy} ${xa},${yy + rr}V${yy + barH - rr}Q${xa},${yy + barH} ${xa + rr},${yy + barH}H${xa + w}Z`;
                  return <path key={s.key} d={d} fill={s.color} />;
                })}
                {r.marker !== undefined && r.marker > 0 && (
                  <line x1={x(r.marker)} x2={x(r.marker)} y1={yy - 4} y2={yy + barH + 4} className="ia-marker" />
                )}
              </g>
            );
          })}
        </svg>
      )}
      {idx !== null && width > 0 && (
        <Tooltip
          x={left + plotW / 2}
          y={top + idx * rowH + rowH}
          width={width}
          title={rows[idx].name}
          rows={segments.map((s, k) => ({ name: s.name, color: s.color, value: fmt(rows[idx].values[k]) }))}
          extra={[
            ...(marker && rows[idx].marker !== undefined ? [{ label: marker, value: fmt(rows[idx].marker as number) }] : []),
            { label: "Total back", value: fmt(rows[idx].values.reduce((a, b) => a + b, 0)) },
          ]}
        />
      )}
    </div>
  );
}
