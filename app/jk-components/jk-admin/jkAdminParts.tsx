'use client'

import { useState } from "react";
import { Download, Table2, ChartNoAxesColumn } from "lucide-react";
import { cn } from "@/lib/utils";
import { pct, usd } from "@/lib/admin/names";
import { change } from "@/lib/admin/metrics";
import JkSectionLabel from "../jk-app/jkSectionLabel";
import { JkSparkline } from "../jk-performance/jkCharts";

export const enter = (i: number) => ({ "--i": i }) as React.CSSProperties;

export interface Column<R> { head: string; cell: (r: R) => React.ReactNode; value?: (r: R) => string | number; num?: boolean; hide?: "sm" | "md" | "lg" }

const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden xl:table-cell" };

/** The one table. Columns with `value` sort. Rows with onRow open something. */
export function JkTable<R>({ rows, columns, rowKey, onRow, empty, sort: initial, limit }: {
  rows: R[]; columns: Column<R>[]; rowKey: (r: R) => string; onRow?: (r: R) => void; empty: string; sort?: { col: number; desc: boolean }; limit?: number;
}) {
  const [sort, setSort] = useState(initial);
  const [shown, setShown] = useState(limit ?? Infinity);
  const by = sort && columns[sort.col]?.value;
  const list = by ? [...rows].sort((a, b) => { const x = by(a), y = by(b); return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1); }) : rows;
  if (!rows.length) return <p className="py-10 text-[13.5px] text-muted-foreground">{empty}</p>;
  return (
    <>
      <div className="-mx-5 overflow-x-auto px-5 lg:-mx-8 lg:px-8">
        <table className="w-full border-collapse text-[13.5px] leading-[18px]">
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={c.head} scope="col" aria-sort={sort?.col === i ? (sort.desc ? "descending" : "ascending") : undefined} className={cn("whitespace-nowrap border-b border-border-strong pb-2.5 pl-3.5 text-left text-[12px] font-medium text-muted-foreground first:pl-0 sm:pl-5 sm:first:pl-0", c.num && "text-right", c.hide && HIDE[c.hide])}>
                  {c.value ? (
                    <button type="button" className={cn("rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50", sort?.col === i && "text-foreground")} onClick={() => setSort({ col: i, desc: sort?.col === i ? !sort.desc : !!c.num })}>
                      {c.head}{sort?.col === i && <span aria-hidden> {sort.desc ? "↓" : "↑"}</span>}
                    </button>
                  ) : c.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, shown).map((r) => (
              <tr
                key={rowKey(r)} tabIndex={onRow ? 0 : undefined}
                onClick={onRow && (() => onRow(r))} onKeyDown={onRow && ((e) => { if (e.key === "Enter") onRow(r); })}
                className={cn("border-b border-border outline-none last:border-0", onRow && "cursor-pointer transition-colors hover:bg-accent/50 focus-visible:bg-accent/50")}
              >
                {columns.map((c) => <td key={c.head} className={cn("py-3 pl-3.5 align-top first:pl-0 sm:pl-5 sm:first:pl-0", c.num ? "whitespace-nowrap text-right tabular-nums" : "min-w-0", c.hide && HIDE[c.hide])}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > shown && <button type="button" onClick={() => setShown((n) => n + (limit ?? 25))} className="mt-4 rounded-sm text-[13px] font-medium text-foreground underline decoration-border-strong underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50">Show more, {list.length - shown} left</button>}
    </>
  );
}

export interface Sheet { head: string[]; rows: (string | number)[][] }

/** Quoted, and never able to start a formula in a spreadsheet (names come from customers). */
const csvCell = (v: string | number) => { const s = typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function saveCsv(name: string, sheet: Sheet) {
  const url = URL.createObjectURL(new Blob([[sheet.head, ...sheet.rows].map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `jobkompass-${name}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ICON = "flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";

/** One block of a view: a question, its answer, and the same numbers as a table or a file. */
export function JkPanel({ title, note, right, sheet, file, children, className, i = 0 }: {
  title: string; note?: React.ReactNode; right?: React.ReactNode; sheet?: Sheet; file?: string; children: React.ReactNode; className?: string; i?: number;
}) {
  const [table, setTable] = useState(false);
  return (
    <section data-enter className={cn("min-w-0 px-5 py-7 lg:px-8", className)}>
      <div className="jk-enter" style={enter(i % 2)}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:flex-nowrap">
        <div className="min-w-0 max-w-[620px]">
          <h2 className="text-[17px] font-medium leading-[22px] tracking-[-0.2px] text-foreground">{title}</h2>
          {note && <p className="mt-1 text-[13px] leading-[18px] text-muted-foreground">{note}</p>}
        </div>
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1">
          {right}
          {sheet && <button type="button" className={ICON} aria-pressed={table} aria-label={table ? "Show the chart" : "Show the numbers"} title={table ? "Show the chart" : "Show the numbers"} onClick={() => setTable(!table)}>{table ? <ChartNoAxesColumn className="size-4" /> : <Table2 className="size-4" />}</button>}
          {sheet && file && <button type="button" className={ICON} aria-label={`Download ${title} as a spreadsheet`} title="Download as a spreadsheet" onClick={() => saveCsv(file, sheet)}><Download className="size-4" /></button>}
        </div>
      </div>
      {table && sheet ? (
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-[13px]">
            <thead><tr>{sheet.head.map((h, k) => <th key={h} scope="col" className={cn("sticky top-0 whitespace-nowrap bg-background py-2 pr-5 font-medium text-muted-foreground last:pr-0", k ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
            <tbody>{sheet.rows.map((r, k) => <tr key={k} className="border-t border-border">{r.map((c, j) => <td key={j} className={cn("py-2 pr-5 last:pr-0", j ? "whitespace-nowrap text-right tabular-nums" : "text-left")}>{typeof c === "number" && /\$/.test(sheet.head[j]) ? usd(c) : typeof c === "number" ? c.toLocaleString("en-US") : c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
      </div>
    </section>
  );
}

/** Change against the period before. `goodWhen` decides the colour; the words carry it too. */
export function JkDelta({ now, before, goodWhen, label }: { now: number; before: number; goodWhen: "up" | "down" | "either"; label: string }) {
  const c = change(now, before);
  if (c === null) return <span className="text-muted-foreground">{now === 0 ? `Nothing ${label} either` : `Nothing ${label}`}</span>;
  if (Math.abs(c) < 0.005) return <span className="text-muted-foreground">Same as {label}</span>;
  const good = goodWhen === "either" ? null : (c > 0) === (goodWhen === "up");
  return (
    <span className="text-muted-foreground">
      <span className={cn("font-medium", good === null ? "text-foreground" : good ? "text-ok" : "text-destructive")}>{Math.abs(c) > 9.99 ? "Over 10x" : pct(Math.abs(c))} {c > 0 ? "more" : "less"}</span> than {label}
    </span>
  );
}

export function JkFigure({ label, value, sub, spark, color, i = 0, className }: { label: string; value: string; sub?: React.ReactNode; spark?: number[]; color?: string; i?: number; className?: string }) {
  return (
    <div className={cn("jk-enter min-w-0", className)} style={enter(i)}>
      <JkSectionLabel as="h3" tone="muted" className="tracking-[1.2px]">{label}</JkSectionLabel>
      <p className={cn("mt-2.5 whitespace-nowrap font-medium leading-none tracking-[-0.03em] text-foreground", value.length > 7 ? "text-[26px] lg:text-[32px]" : "text-[30px] lg:text-[38px]")}>{value}</p>
      {sub && <p className="mt-2 text-[12.5px] leading-[17px]">{sub}</p>}
      {spark && spark.length > 1 && <div className="mt-3 hidden sm:block"><JkSparkline values={spark} color={color ?? "var(--series-1)"} label={label} /></div>}
    </div>
  );
}

/** A row of figures split by hairlines; wraps without orphans. */
export const FIGURES = "grid grid-cols-2 gap-x-6 gap-y-8 border-b border-border px-5 py-7 md:grid-cols-3 lg:px-8";

export function JkNotice({ tone = "info", children, action }: { tone?: "info" | "warn" | "bad"; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "note"} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-muted/60 px-5 py-3 text-[13px] leading-[18px] text-foreground lg:px-8">
      <span aria-hidden className={cn("h-4 w-[3px] shrink-0 rounded-full", tone === "bad" ? "bg-destructive" : tone === "warn" ? "bg-warn" : "bg-brand")} />
      <span className="min-w-0 flex-1 basis-[240px]">{children}</span>
      {action}
    </div>
  );
}
