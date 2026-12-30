'use client'

/**
 * Charts for /admin. Same rules as jk-performance/jkCharts: theme tokens only, drawn in real
 * pixels at the measured width. Every chart answers the pointer and the arrow keys, and sits in
 * a JkPanel that can switch to the same numbers as a table.
 */
import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { ribbon, smoothPath, useWidth } from "../jk-performance/jkCharts";
import { usd } from "@/lib/admin/names";
import type { FlowLink, FlowNode } from "@/lib/admin/metrics";

export interface Series { key: string; name: string; color: string; values: number[] }

const GRID = { stroke: "var(--border)" };
const MONO = "font-mono text-[10px]";

/** Round axis steps that cover lo..hi. */
export function ticksFor(lo: number, hi: number, want = 4): number[] {
  if (hi <= lo) return [0, 1];
  const raw = (hi - lo) / want;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw * 0.999) ?? raw;
  const out: number[] = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}

const axisUsd = (v: number) => {
  const a = Math.abs(v);
  const s = a === 0 ? "$0" : a >= 1000 ? `$${(a / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K` : `$${Number(a.toPrecision(3)).toLocaleString("en-US", { minimumFractionDigits: a < 1 ? 2 : 0, maximumFractionDigits: 4 })}`;
  return v < 0 ? `−${s}` : s;
};

/** Room for the longest dollar label: tiny amounts ("−$0.0015") need more than the usual space. */
const gutter = (base: number, labels: string[]) => Math.max(base, Math.max(...labels.map((l) => l.length)) * 6.1 + 10);

/** Which x labels fit without touching. */
function labelEvery(n: number, width: number, each = 58) {
  return Math.max(1, Math.ceil(n / Math.max(1, Math.floor(width / each))));
}

export function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const right = x > width / 2;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-20 min-w-[168px] max-w-[260px] rounded-2xl border border-input bg-popover/95 px-3.5 py-2.5 text-[12.5px] leading-[18px] text-foreground shadow-lg"
      style={{ top: Math.max(0, y), ...(right ? { right: width - x + 14 } : { left: x + 14 }) }}
    >
      {children}
    </div>
  );
}

export const TipHead = ({ children }: { children: React.ReactNode }) => <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[1px] text-muted-foreground">{children}</p>;

export function TipRow({ color, name, value, strong }: { color?: string; name: string; value: string; strong?: boolean }) {
  return (
    <p className="flex items-center gap-2">
      {color && <span aria-hidden className="size-2 shrink-0 rounded-[3px]" style={{ background: color }} />}
      <span className={cn("min-w-0 flex-1 truncate", strong ? "text-foreground" : "text-muted-foreground")}>{name}</span>
      <span className={cn("shrink-0 tabular-nums", strong && "font-medium")}>{value}</span>
    </p>
  );
}

/** Pointer and arrow keys pick a position; Escape or leaving clears it. */
function usePick(n: number, at: (px: number) => number) {
  const [i, setI] = useState<number | null>(null);
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, v));
  return {
    i: i !== null && i < n ? i : null,
    props: {
      tabIndex: 0,
      onPointerMove: (e: React.PointerEvent) => setI(clamp(at(e.clientX - e.currentTarget.getBoundingClientRect().left))),
      onPointerLeave: () => setI(null),
      onBlur: () => setI(null),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Escape") return setI(null);
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        setI((v) => clamp(v === null ? (step > 0 ? 0 : n - 1) : v + step));
      },
    },
  };
}

export function Legend({ items, className }: { items: { name: string; color: string }[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1 text-[12px] leading-4 text-muted-foreground", className)}>
      {items.map((s) => (
        <li key={s.name} className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[3px]" style={{ background: s.color }} />{s.name}</li>
      ))}
    </ul>
  );
}

const PLOT = "relative w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/* ── Stacked columns ──────────────────────────────────────────────────── */

export function JkStack({ labels, full, series, height = 268, format = usd, axis = axisUsd, label }: {
  labels: string[]; full: string[]; series: Series[]; height?: number; format?: (n: number) => string; axis?: (n: number) => string; label: string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const n = labels.length;
  const totals = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
  const ticks = ticksFor(0, Math.max(...totals, 0));
  const top = ticks[ticks.length - 1];
  const L = gutter(46, ticks.map(axis)), T = 8, B = 24, plotW = Math.max(0, W - L - 4), plotH = height - T - B;
  const slot = plotW / Math.max(1, n);
  const bar = Math.max(2, Math.min(28, slot * 0.68));
  const y = (v: number) => T + plotH - (v / top) * plotH;
  const pick = usePick(n, (px) => Math.floor((px - L) / slot));
  const every = labelEvery(n, plotW);
  return (
    <div ref={ref} className={PLOT} style={{ height }} role="group" aria-label={label} {...pick.props}>
      {W > 0 && (
        <svg width={W} height={height} aria-hidden>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W} y1={y(t)} y2={y(t)} style={t === 0 ? { stroke: "var(--border-strong)" } : GRID} />
              <text x={L - 8} y={y(t) + 3.5} textAnchor="end" className={cn(MONO, "fill-muted-foreground")}>{axis(t)}</text>
            </g>
          ))}
          {labels.map((l, i) => {
            const x = L + slot * i + (slot - bar) / 2;
            const parts = series.map((s) => ({ s, v: s.values[i] })).filter((p) => p.v > 0);
            let base = 0;
            return (
              <g key={i} opacity={pick.i === null || pick.i === i ? 1 : 0.42} className="transition-opacity duration-150">
                {parts.map(({ s, v }, k) => {
                  const y1 = y(base), y0 = y((base += v));
                  const last = k === parts.length - 1;
                  const h = Math.max(0.75, y1 - y0 - (last ? 0 : Math.min(2, (y1 - y0) / 3)));
                  const top0 = y1 - h;
                  const r = last ? Math.min(4, bar / 2, h) : 0;
                  return <path key={s.key} style={{ fill: s.color }} d={`M${x},${top0 + h} V${top0 + r} Q${x},${top0} ${x + r},${top0} H${x + bar - r} Q${x + bar},${top0} ${x + bar},${top0 + r} V${top0 + h} Z`} />;
                })}
                {(n - 1 - i) % every === 0 && <text x={Math.min(L + slot * i + slot / 2, W - 18)} y={height - 6} textAnchor="middle" className={cn(MONO, "fill-muted-foreground")}>{l}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {pick.i !== null && (
        <Tip x={L + slot * pick.i + slot / 2} y={T} width={W}>
          <TipHead>{full[pick.i]}</TipHead>
          <TipRow name="Total" value={format(totals[pick.i])} strong />
          {series.filter((s) => s.values[pick.i!] > 0).map((s) => <TipRow key={s.key} color={s.color} name={s.name} value={format(s.values[pick.i!])} />)}
        </Tip>
      )}
    </div>
  );
}

/* ── Lines ────────────────────────────────────────────────────────────── */

/**
 * One or two lines. `waterline` draws the zero line as break-even and shades above and below it.
 * `mark` puts a gold buoy on one point. `unknownBefore` greys out the days a cost was not tracked.
 */
export function JkLine({ labels, full, series, height = 268, waterline, mark, unknownBefore = 0, unknownLabel, extra, label, format = usd, axis = axisUsd, xEvery }: {
  labels: string[]; full: string[]; series: Series[]; height?: number; waterline?: string; mark?: { i: number; text: string }; unknownBefore?: number; unknownLabel?: string;
  extra?: (i: number) => { name: string; value: string }[]; label: string; format?: (n: number) => string; axis?: (n: number) => string; xEvery?: number;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const uid = useId().replace(/:/g, "");
  const n = labels.length;
  const all = series.flatMap((s) => s.values);
  const ticks = ticksFor(Math.min(0, ...all), Math.max(0, ...all));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const L = gutter(50, ticks.map(axis)), T = 14, B = 24, R = 12, plotW = Math.max(0, W - L - R), plotH = height - T - B;
  const x = (i: number) => L + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => T + plotH - ((v - lo) / (hi - lo)) * plotH;
  const pick = usePick(n, (px) => Math.round(((px - L) / Math.max(1, plotW)) * (n - 1)));
  const every = xEvery ?? labelEvery(n, plotW);
  const main = series[0];
  const line = (s: Series) => smoothPath(s.values.map((v, i) => [x(i), y(v)] as [number, number]));
  const showMark = mark && mark.i >= 0 && mark.i < n;
  return (
    <div ref={ref} className={PLOT} style={{ height }} role="group" aria-label={label} {...pick.props}>
      {W > 0 && n > 0 && (
        <svg width={W} height={height} aria-hidden className="overflow-visible">
          <defs>
            <clipPath id={`${uid}-up`}><rect x={0} y={0} width={W} height={Math.max(0, y(0))} /></clipPath>
            <clipPath id={`${uid}-down`}><rect x={0} y={y(0)} width={W} height={Math.max(0, height - y(0))} /></clipPath>
            <linearGradient id={`${uid}-g`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" style={{ stopColor: main.color, stopOpacity: 0.34 }} /><stop offset="1" style={{ stopColor: main.color, stopOpacity: 0.02 }} /></linearGradient>
            <linearGradient id={`${uid}-r`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" style={{ stopColor: "var(--destructive)", stopOpacity: 0.05 }} /><stop offset="1" style={{ stopColor: "var(--destructive)", stopOpacity: 0.32 }} /></linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} style={t === 0 ? { stroke: "var(--border-strong)" } : GRID} />
              <text x={L - 8} y={y(t) + 3.5} textAnchor="end" className={cn(MONO, "fill-muted-foreground")}>{axis(t)}</text>
            </g>
          ))}
          {unknownBefore > 0 && <rect x={L} y={T} width={x(Math.min(unknownBefore, n - 1)) - L} height={plotH} style={{ fill: "var(--muted)", opacity: 0.7 }} />}
          {unknownBefore > 0 && unknownLabel && x(Math.min(unknownBefore, n - 1)) - L > 150 && <text x={L + 10} y={T + 16} className="fill-muted-foreground text-[11px]">{unknownLabel}</text>}
          {n > 1 && waterline && [["up", "g"], ["down", "r"]].map(([clip, fill]) => <path key={clip} d={`${line(main)} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`} clipPath={`url(#${uid}-${clip})`} fill={`url(#${uid}-${fill})`} />)}
          {waterline && lo < 0 && <text x={W - R} y={y(0) + 13} textAnchor="end" className={cn(MONO, "fill-muted-foreground")}>{waterline}</text>}
          {pick.i !== null && <line x1={x(pick.i)} x2={x(pick.i)} y1={T} y2={T + plotH} style={{ stroke: "var(--border-strong)" }} />}
          {[...series].reverse().map((s) => <path key={s.key} d={line(s)} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: s.color }} />)}
          {labels.map((l, i) => (n - 1 - i) % every === 0 && <text key={i} x={Math.max(L + 12, Math.min(x(i), W - 20))} y={height - 6} textAnchor="middle" className={cn(MONO, "fill-muted-foreground")}>{l}</text>)}
          {showMark && (() => {
            const mx = x(mark.i), my = y(main.values[mark.i]);
            const end = mx > W * 0.6;
            return (
              <g>
                <line x1={mx} x2={mx} y1={T + 4} y2={my} strokeDasharray="2 4" style={{ stroke: "var(--plan)" }} />
                <circle cx={mx} cy={my} r={9} style={{ fill: "var(--plan)", opacity: 0.25 }} />
                <circle cx={mx} cy={my} r={4.5} strokeWidth={2} style={{ fill: "var(--plan)", stroke: "var(--background)" }} />
                <text x={end ? mx - 8 : mx + 8} y={T + 13} textAnchor={end ? "end" : "start"} strokeWidth={4} paintOrder="stroke" style={{ stroke: "var(--background)" }} className="fill-foreground text-[12px] font-medium">{mark.text}</text>
              </g>
            );
          })()}
          {series.map((s) => { const i = pick.i ?? n - 1; return <circle key={s.key} cx={x(i)} cy={y(s.values[i])} r={4.5} strokeWidth={2} style={{ fill: s.color, stroke: "var(--background)" }} />; })}
        </svg>
      )}
      {pick.i !== null && (
        <Tip x={x(pick.i)} y={T} width={W}>
          <TipHead>{full[pick.i]}</TipHead>
          {series.map((s) => <TipRow key={s.key} color={s.color} name={s.name} value={format(s.values[pick.i!])} strong />)}
          {extra?.(pick.i).map((r) => <TipRow key={r.name} {...r} />)}
        </Tip>
      )}
    </div>
  );
}

/* ── Kept or lost, per period ─────────────────────────────────────────── */

export function JkNet({ labels, full, values, extra, height = 220, label }: { labels: string[]; full: string[]; values: number[]; extra: (i: number) => { name: string; value: string; color?: string }[]; height?: number; label: string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const n = labels.length;
  const ticks = ticksFor(Math.min(0, ...values), Math.max(0, ...values));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const L = gutter(50, ticks.map(axisUsd)), T = 8, B = 24, plotW = Math.max(0, W - L - 4), plotH = height - T - B;
  const slot = plotW / Math.max(1, n), bar = Math.max(2, Math.min(28, slot * 0.68));
  const y = (v: number) => T + plotH - ((v - lo) / (hi - lo)) * plotH;
  const pick = usePick(n, (px) => Math.floor((px - L) / slot));
  const every = labelEvery(n, plotW);
  return (
    <div ref={ref} className={PLOT} style={{ height }} role="group" aria-label={label} {...pick.props}>
      {W > 0 && (
        <svg width={W} height={height} aria-hidden>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W} y1={y(t)} y2={y(t)} style={t === 0 ? { stroke: "var(--border-strong)" } : GRID} />
              <text x={L - 8} y={y(t) + 3.5} textAnchor="end" className={cn(MONO, "fill-muted-foreground")}>{axisUsd(t)}</text>
            </g>
          ))}
          {values.map((v, i) => {
            const x = L + slot * i + (slot - bar) / 2, z = y(0), end = y(v), h = Math.abs(end - z), r = Math.min(4, bar / 2, h), up = v > 0 ? 1 : -1;
            return (
              <g key={i} opacity={pick.i === null || pick.i === i ? 1 : 0.42} className="transition-opacity duration-150">
                {h > 0 && <path style={{ fill: v > 0 ? "var(--ok)" : "var(--destructive)" }} d={`M${x},${z} V${end + r * up} Q${x},${end} ${x + r},${end} H${x + bar - r} Q${x + bar},${end} ${x + bar},${end + r * up} V${z} Z`} />}
                {(n - 1 - i) % every === 0 && <text x={Math.min(L + slot * i + slot / 2, W - 18)} y={height - 6} textAnchor="middle" className={cn(MONO, "fill-muted-foreground")}>{labels[i]}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {pick.i !== null && (
        <Tip x={L + slot * pick.i + slot / 2} y={T} width={W}>
          <TipHead>{full[pick.i]}</TipHead>
          <TipRow name={values[pick.i] < 0 ? "Lost" : "Kept"} value={usd(Math.abs(values[pick.i]))} strong />
          {extra(pick.i).map((r) => <TipRow key={r.name} {...r} />)}
        </Tip>
      )}
    </div>
  );
}

/* ── Waterfall: every dollar in, and where it went ────────────────────── */

export interface Fall { name: string; value: number; color: string; note?: string; total?: boolean }

export function JkWaterfall({ steps, label }: { steps: Fall[]; label: string }) {
  const bars = steps.map((s, i) => {
    const before = s.total ? 0 : steps.slice(0, i).reduce((a, x) => a + x.value, 0);
    return { ...s, from: Math.min(before, before + s.value), to: Math.max(before, before + s.value) };
  });
  const lo = Math.min(0, ...bars.map((b) => b.from)), hi = Math.max(0, ...bars.map((b) => b.to));
  const span = hi - lo || 1;
  const pos = (v: number) => ((v - lo) / span) * 100;
  return (
    <ul aria-label={label} className="flex flex-col">
      {bars.map((b) => (
        <li key={b.name} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-2.5 sm:grid-cols-[116px_minmax(0,1fr)_84px]", b.total && "mt-1 border-t border-border-strong pt-3.5")}>
          <span className={cn("text-[13.5px] leading-[18px]", b.total ? "font-medium text-foreground" : "text-muted-foreground")}>{b.name}</span>
          <span className="relative order-last col-span-2 h-[18px] sm:order-none sm:col-span-1">
            <span aria-hidden className="absolute inset-y-[-5px] w-px bg-border-strong" style={{ left: `${pos(0)}%` }} />
            <span aria-hidden className="absolute inset-y-0 rounded-[4px]" style={{ left: `${pos(b.from)}%`, width: b.to > b.from ? `max(2px, ${((b.to - b.from) / span) * 100}%)` : 0, background: b.color }} />
          </span>
          <span className={cn("text-right tabular-nums text-foreground", b.total ? "text-[17px] font-medium" : "text-[14px]")}>{usd(b.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/* ── Ranked bars ──────────────────────────────────────────────────────── */

export interface RankRow { key: string; name: string; value: number; detail?: string; color: string; onClick?: () => void }

export function JkRank({ rows, format = usd, empty }: { rows: RankRow[]; format?: (n: number) => string; empty: string }) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  if (!rows.length) return <p className="py-10 text-[13.5px] text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1">
      {rows.map((r) => {
        const body = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-[13.5px] leading-[18px] text-foreground">{r.name}</span>
              <span className="shrink-0 text-[13.5px] tabular-nums text-foreground">{format(r.value)}</span>
            </span>
            <span className="mt-1.5 block h-1.5 w-full rounded-full bg-track"><span className="block h-full rounded-full" style={{ width: r.value > 0 ? `max(3px, ${(r.value / max) * 100}%)` : 0, background: r.color }} /></span>
            {r.detail && <span className="mt-1.5 block truncate text-[12px] leading-4 text-muted-foreground">{r.detail}</span>}
          </>
        );
        const cls = "block w-full rounded-xl py-2 text-left";
        return <li key={r.key}>{r.onClick ? <button type="button" onClick={r.onClick} className={cn(cls, "-mx-2.5 w-[calc(100%+20px)] px-2.5 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50")}>{body}</button> : <div className={cls}>{body}</div>}</li>;
      })}
    </ul>
  );
}

/* ── Hours of the week ────────────────────────────────────────────────── */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
export const hourTitle = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;

export function JkHeat({ grid, format, label }: { grid: number[][]; format: (n: number) => string; label: string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hit, setHit] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(...grid.flat(), 0);
  const L = 34, GAP = 2, cw = Math.max(0, (W - L) / 24), ch = 24, H = 7 * ch + 20;
  // One hue, light to strong, on a square-root scale so quiet hours still show.
  const fill = (v: number) => (v <= 0 || !max ? "var(--track)" : `color-mix(in oklab, var(--series-1) ${Math.round(16 + 84 * Math.sqrt(v / max))}%, var(--card))`);
  return (
    <div>
      <div
        ref={ref} role="group" aria-label={label} className={PLOT} style={{ height: H }}
        onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); const h = Math.floor((e.clientX - b.left - L) / cw), d = Math.floor((e.clientY - b.top) / ch); setHit(h >= 0 && h < 24 && d >= 0 && d < 7 ? { d, h } : null); }}
        onPointerLeave={() => setHit(null)}
      >
        {W > 0 && (
          <svg width={W} height={H} aria-hidden>
            {grid.map((row, d) => (
              <g key={d}>
                <text x={0} y={d * ch + ch / 2 + 3} className={cn(MONO, "fill-muted-foreground")}>{DAYS[d]}</text>
                {row.map((v, h) => <rect key={h} x={L + h * cw} y={d * ch} width={Math.max(1, cw - GAP)} height={ch - GAP} rx={Math.min(4, cw / 4)} style={{ fill: fill(v), ...(hit?.d === d && hit.h === h ? { stroke: "var(--foreground)", strokeWidth: 1.5 } : {}) }} />)}
              </g>
            ))}
            {[0, 6, 12, 18].map((h) => <text key={h} x={L + h * cw} y={H - 4} className={cn(MONO, "fill-muted-foreground")}>{hourTitle(h)}</text>)}
          </svg>
        )}
        {hit && <Tip x={L + hit.h * cw + cw / 2} y={Math.min(hit.d * ch, H - 74)} width={W}><TipHead>{DAY_NAMES[hit.d]}, {hourTitle(hit.h)}</TipHead><TipRow name="Total" value={format(grid[hit.d][hit.h])} strong /></Tip>}
      </div>
      <div className="mt-3 flex items-center gap-2 text-[11.5px] text-muted-foreground">
        <span>{format(0)}</span>
        <span aria-hidden className="flex gap-[2px]">{[0, 0.05, 0.25, 0.55, 1].map((v) => <span key={v} className="h-2.5 w-5 rounded-[3px]" style={{ background: fill(v * max) }} />)}</span>
        <span>{format(max)} in an hour</span>
      </div>
    </div>
  );
}

/* ── Flow: which door, what for, which model ──────────────────────────── */

export function JkFlow({ nodes, links, total, columns, nameOf, colorOf, height = 340 }: {
  nodes: FlowNode[]; links: FlowLink[]; total: number; columns: string[]; nameOf: (col: number, key: string) => string; colorOf: (col: number, key: string) => string; height?: number;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hot, setHot] = useState<string | null>(null);
  const cols = columns.length;
  const NODE = 8, GAP = 16, TOP = 26;
  const phone = W > 0 && W < 620;
  const layout = useMemo(() => {
    if (!W || !total) return null;
    const right = phone ? 118 : 168;
    const most = Math.max(...columns.map((_, c) => nodes.filter((n) => n.col === c).length));
    const H = Math.max(height, most * 34);
    const k = Math.max(0.0000001, (H - (most - 1) * GAP) / total);
    const x = (c: number) => (c * (W - right - NODE)) / (cols - 1);
    const at = new Map<string, { x: number; y: number; h: number; inY: number; outY: number; node: FlowNode }>();
    for (let c = 0; c < cols; c++) {
      const list = nodes.filter((n) => n.col === c);
      const slots = list.map((n) => Math.max(n.value * k, 18));
      const used = slots.reduce((a, b) => a + b, 0) + (list.length - 1) * GAP;
      let y = TOP + Math.max(0, (H - used) / 2);
      list.forEach((n, i) => { const h = Math.max(n.value * k, 2); const y0 = y + (slots[i] - h) / 2; at.set(n.id, { x: x(c), y: y0, h, inY: y0, outY: y0, node: n }); y += slots[i] + GAP; });
    }
    const bottom = Math.max(...[...at.values()].map((n) => n.y + n.h));
    const rank = new Map(nodes.map((n, i) => [n.id, i]));
    const paths = [...links].sort((a, b) => rank.get(a.from)! - rank.get(b.from)! || rank.get(a.to)! - rank.get(b.to)!).map((l) => {
      const a = at.get(l.from)!, b = at.get(l.to)!, h = l.value * k;
      const d = ribbon(a.x + NODE, a.outY, a.outY + h, b.x, b.inY, b.inY + h);
      a.outY += h; b.inY += h;
      return { ...l, d };
    });
    return { at, paths, H: bottom + 14 };
  }, [W, phone, nodes, links, total, cols, columns, height]);
  const hotNode = hot ? layout?.at.get(hot) : null;
  return (
    <div ref={ref} className="relative w-full" onPointerLeave={() => setHot(null)}>
      {layout && (
        <svg width={W} height={layout.H} role="img" aria-label={`Spend by ${columns.join(", then ")}`} className="overflow-visible">
          {columns.map((c, i) => <text key={c} x={(i * (W - (phone ? 118 : 168) - NODE)) / (cols - 1)} y={9} className="fill-muted-foreground font-mono text-[10px] uppercase tracking-[1px]">{c}</text>)}
          {layout.paths.map((l) => {
            const on = !hot || l.from === hot || l.to === hot;
            const src = layout.at.get(l.from)!.node;
            return <path key={`${l.from}>${l.to}`} d={l.d} className="transition-opacity duration-150" style={{ fill: colorOf(src.col, src.key), opacity: on ? (hot ? 0.55 : 0.32) : 0.07 }} />;
          })}
          {[...layout.at.entries()].map(([id, n]) => (
            <g key={id} tabIndex={0} role="listitem" aria-label={`${nameOf(n.node.col, n.node.key)}, ${usd(n.node.value)}`} className="outline-none" onPointerEnter={() => setHot(id)} onFocus={() => setHot(id)} onBlur={() => setHot(null)}>
              <rect x={n.x - 4} y={n.y - 8} width={phone ? 104 : 164} height={Math.max(n.h + 16, 32)} fill="transparent" />
              <rect x={n.x} y={n.y} width={NODE} height={n.h} rx={Math.min(3, n.h / 2)} style={{ fill: colorOf(n.node.col, n.node.key) }} />
              <text x={n.x + NODE + 8} y={n.y + n.h / 2 - 1} strokeWidth={4} paintOrder="stroke" style={{ stroke: "var(--background)" }} className={cn("fill-foreground font-medium", phone ? "text-[11px]" : "text-[12.5px]")}>{clip(nameOf(n.node.col, n.node.key), phone ? 15 : 23)}</text>
              <text x={n.x + NODE + 8} y={n.y + n.h / 2 + 13} strokeWidth={4} paintOrder="stroke" style={{ stroke: "var(--background)" }} className="fill-muted-foreground text-[11px] tabular-nums">{usd(n.node.value)}</text>
            </g>
          ))}
        </svg>
      )}
      {hotNode && <p role="status" className="mt-1 text-[12.5px] text-muted-foreground">{nameOf(hotNode.node.col, hotNode.node.key)}: {usd(hotNode.node.value)}, {Math.round((hotNode.node.value / total) * 100)}% of the spend shown.</p>}
      {!hotNode && layout && <p className="mt-1 text-[12.5px] text-muted-foreground">Point at a name to follow its money.</p>}
    </div>
  );
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
