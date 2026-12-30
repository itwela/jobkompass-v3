'use client'

import { cn } from "@/lib/utils";
import { bucketPnl, bucketsBetween, bucketOf, flow, groupBy, heat, sum, type DailyRow, type Dim, type Group } from "@/lib/admin/metrics";
import { count, DIM_NAME, pct, secs, short, usd, whole } from "@/lib/admin/names";
import JkSegmented from "../jk-app/jkSegmented";
import { JkFlow, JkHeat, JkStack, Legend } from "./jkAdminCharts";
import { FILTER_DIMS, useAdmin } from "./jkAdminData";
import { FIGURES, JkDelta, JkFigure, JkPanel, JkTable } from "./jkAdminParts";
import { useStack } from "./jkAdminOverview";

export function DimTabs({ value, onChange, dims = FILTER_DIMS }: { value: Dim; onChange: (d: Dim) => void; dims?: Dim[] }) {
  return (
    <div role="radiogroup" aria-label="Split by" className="-mx-5 flex gap-x-5 overflow-x-auto px-5 [scrollbar-width:none] lg:mx-0 lg:px-0">
      {dims.map((d) => (
        <button key={d} type="button" role="radio" aria-checked={d === value} onClick={() => onChange(d)} className={cn("shrink-0 border-b-2 pb-1.5 text-[13.5px] font-medium outline-none transition-colors focus-visible:text-foreground", d === value ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{DIM_NAME[d]}</button>
      ))}
    </div>
  );
}

const FLOW: Dim[] = ["surface", "trigger", "model"];

export default function JkAdminSpend() {
  const { rows, prevRows, param, set, name, color, range, grain, setFilter, filters, people, days } = useAdmin();
  const by = FILTER_DIMS.find((d) => d === param("by")) ?? "trigger";
  const unit = param("unit") === "calls" ? "calls" : "costUsd";
  const stack = useStack(by, unit, true);
  const t = sum(rows), p = sum(prevRows);
  const groups = groupBy(rows, by);
  const buckets = bucketsBetween(range.from, range.to, grain);
  const perBucket = (f: (r: DailyRow) => number) => { const v = buckets.map(() => 0); for (const r of rows) { const i = buckets.indexOf(bucketOf(r.day, grain)); if (i >= 0) v[i] += f(r); } return v; };
  const f = flow(rows, FLOW, 6);
  const failed = t.errors + t.timeouts, each = t.runs ? t.costUsd / t.runs : 0, eachBefore = p.runs ? p.costUsd / p.runs : 0;
  const tokens = t.inputTokens + t.outputTokens;
  const open = (g: Group) => (by === "userId" && people.some((x) => x.id === g.key) ? set({ person: g.key }, true) : setFilter(by, filters[by]?.includes(g.key) ? [] : [g.key]));
  const revenue = bucketPnl(days, "month").reduce((a, d) => a + d.revenue, 0);
  const heatUnit = param("heat") === "calls" ? "calls" : "cost";
  if (!rows.length) return null;
  return (
    <>
      <div data-enter className={cn(FIGURES, "xl:grid-cols-6")}>
        <JkFigure i={0} label="Spend" value={usd(t.costUsd)} spark={perBucket((r) => r.costUsd)} sub={<JkDelta now={t.costUsd} before={p.costUsd} goodWhen="down" label="before" />} />
        <JkFigure i={1} label="Calls" value={short(t.calls)} spark={perBucket((r) => r.calls)} sub={<JkDelta now={t.calls} before={p.calls} goodWhen="either" label="before" />} />
        <JkFigure i={2} label="Cost per action" value={usd(each)} sub={<JkDelta now={each} before={eachBefore} goodWhen="down" label="before" />} />
        <JkFigure i={3} label="Failed" value={pct(t.calls ? failed / t.calls : 0)} sub={<span className="text-muted-foreground">{count(t.errors, "error")}, {count(t.timeouts, "timeout")}</span>} />
        <JkFigure i={4} label="Wasted" value={usd(t.rejectedCostUsd)} sub={<span className="text-muted-foreground">{count(t.rejected, "answer")} paid for and unusable</span>} />
        <JkFigure i={5} label="Average wait" value={secs(t.calls ? t.latencyMs / t.calls : 0)} sub={<span className="text-muted-foreground">{short(tokens)} tokens, {pct(t.inputTokens ? t.cachedTokens / t.inputTokens : 0)} of input reused</span>} />
      </div>

      <JkPanel
        i={2} title={`${unit === "costUsd" ? "Spend" : "Calls"} by ${DIM_NAME[by].toLowerCase()}`} sheet={stack.sheet} file={`${unit === "costUsd" ? "spend" : "calls"}-by-${DIM_NAME[by].toLowerCase().replace(/ /g, "-")}`} className="border-b border-border"
        right={<JkSegmented size="sm" ariaLabel="Show" value={unit} onChange={(v) => set({ unit: v === "calls" ? "calls" : null })} options={[{ value: "costUsd", label: "Dollars" }, { value: "calls", label: "Calls" }]} className="mr-1" />}
      >
        <div className="mb-6"><DimTabs value={by} onChange={(d) => set({ by: d === "trigger" ? null : d })} /></div>
        <JkStack label={`AI use by ${DIM_NAME[by]} over time`} height={300} {...stack} {...(unit === "calls" ? { format: whole, axis: short } : {})} />
        <Legend className="mb-7 mt-4" items={stack.series} />
        <JkTable
          rows={groups} rowKey={(g) => g.key} onRow={open} limit={12} sort={{ col: 1, desc: true }} empty="Nothing here."
          columns={[
            { head: DIM_NAME[by], value: (g) => name(by, g.key).toLowerCase(), cell: (g) => <span className="flex items-start gap-2.5"><span aria-hidden className="mt-[5px] size-2 shrink-0 rounded-[3px]" style={{ background: color(by, g.key) }} /><span className="min-w-0 break-words font-medium text-foreground">{name(by, g.key)}</span></span> },
            { head: "Spend", num: true, value: (g) => g.totals.costUsd, cell: (g) => usd(g.totals.costUsd) },
            { head: "Share", num: true, hide: "sm", value: (g) => g.totals.costUsd, cell: (g) => pct(t.costUsd ? g.totals.costUsd / t.costUsd : 0) },
            { head: "Actions", num: true, hide: "md", value: (g) => g.totals.runs, cell: (g) => whole(g.totals.runs) },
            { head: "Calls", num: true, hide: "sm", value: (g) => g.totals.calls, cell: (g) => whole(g.totals.calls) },
            { head: "Per call", num: true, value: (g) => g.totals.costUsd / g.totals.calls, cell: (g) => usd(g.totals.costUsd / g.totals.calls) },
            { head: "Tokens", num: true, hide: "lg", value: (g) => g.totals.inputTokens + g.totals.outputTokens, cell: (g) => short(g.totals.inputTokens + g.totals.outputTokens) },
            { head: "Wait", num: true, hide: "lg", value: (g) => g.totals.latencyMs / g.totals.calls, cell: (g) => secs(g.totals.latencyMs / g.totals.calls) },
            { head: "Failed", num: true, hide: "md", value: (g) => (g.totals.errors + g.totals.timeouts) / g.totals.calls, cell: (g) => pct((g.totals.errors + g.totals.timeouts) / g.totals.calls) },
            { head: "Wasted", num: true, hide: "lg", value: (g) => g.totals.rejectedCostUsd, cell: (g) => usd(g.totals.rejectedCostUsd) },
          ]}
        />
      </JkPanel>

      <JkPanel i={3} className="border-b border-border" title="Follow the money" note="Where the request came from, what it was for, and which model answered." sheet={{ head: ["From", "To", "Spend ($)"], rows: f.links.map((l) => { const [ac, ...a] = l.from.split(":"), [bc, ...b] = l.to.split(":"); return [name(FLOW[+ac], a.join(":")), name(FLOW[+bc], b.join(":")), l.value]; }) }} file="follow-the-money">
        <JkFlow {...f} columns={FLOW.map((d) => DIM_NAME[d])} nameOf={(c, k) => name(FLOW[c], k)} colorOf={(c, k) => (c === 2 ? "var(--muted-foreground)" : color(FLOW[c], k))} />
      </JkPanel>

      <div className="grid xl:grid-cols-[7fr_5fr]">
        <JkPanel i={4} title="When it happens" note="Every hour of the week, New York time." right={<JkSegmented size="sm" ariaLabel="Shade by" value={heatUnit} onChange={(v) => set({ heat: v === "calls" ? "calls" : null })} options={[{ value: "cost", label: "Dollars" }, { value: "calls", label: "Calls" }]} />}>
          <JkHeat label="AI use by hour of the week" grid={heat(rows, heatUnit)} format={heatUnit === "cost" ? usd : (n) => count(n, "call")} />
        </JkPanel>
        <JkPanel i={5} title="Tokens" note="What the money bought." className="border-t border-border xl:border-l xl:border-t-0">
          <dl className="divide-y divide-border text-[13.5px]">
            {([["Sent to the model", t.inputTokens], ["Of those, reused at a discount", t.cachedTokens], ["Written by the model", t.outputTokens], ["Of those, spent thinking", t.reasoningTokens]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-3 first:pt-0"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums text-foreground">{whole(v)}</dd></div>)}
            <div className="flex justify-between gap-4 py-3"><dt className="text-muted-foreground">Average price per million tokens</dt><dd className="tabular-nums text-foreground">{usd(tokens ? (t.costUsd / tokens) * 1e6 : 0)}</dd></div>
            {revenue > 0 && <div className="flex justify-between gap-4 py-3"><dt className="text-muted-foreground">Share of all revenue in this range</dt><dd className="tabular-nums text-foreground">{pct(t.costUsd / revenue)}</dd></div>}
          </dl>
        </JkPanel>
      </div>
    </>
  );
}
