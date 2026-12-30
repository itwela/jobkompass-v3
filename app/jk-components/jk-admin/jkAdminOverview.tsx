'use client'

import { bucketPnl, bucketsBetween, brokeEvenOn, groupBy, mrrAt, OTHER, running, stackBy, subPaying, sum, sumPnl, type Dim } from "@/lib/admin/metrics";
import { bucketTitle, count, dayTitle, pct, usd, whole } from "@/lib/admin/names";
import { cn } from "@/lib/utils";
import { JkLine, JkRank, JkStack, JkWaterfall, Legend, type Fall } from "./jkAdminCharts";
import { useAdmin, type ViewId } from "./jkAdminData";
import { enter, FIGURES, JkDelta, JkFigure, JkPanel, type Sheet } from "./jkAdminParts";
import { useProblems } from "./jkAdminProblems";

export const LINK = "rounded-sm text-[13px] font-medium text-foreground underline decoration-border-strong underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50";
/** Money colours: gold is paid money, the rest are what it goes on. */
export const TONE = { revenue: "var(--plan)", refunds: "var(--series-other)", fees: "var(--series-4)", ai: "var(--series-1)", running: "var(--series-5)" };

export function fallsOf(t: { revenue: number; refunds: number; fees: number; ai: number; running: number; net: number }): Fall[] {
  return [
    { name: "Paid to you", value: t.revenue, color: TONE.revenue },
    ...(t.refunds ? [{ name: "Refunds", value: -t.refunds, color: TONE.refunds }] : []),
    { name: "Stripe fees", value: -t.fees, color: TONE.fees },
    { name: "AI", value: -t.ai, color: TONE.ai },
    { name: "Running costs", value: -t.running, color: TONE.running },
    { name: t.net < 0 ? "Lost" : "Kept", value: t.net, color: t.net < 0 ? "var(--destructive)" : "var(--ok)", total: true },
  ];
}

/** The spend chart, split any way. Shared by Overview and AI spend. */
export function useStack(dim: Dim, value: "costUsd" | "calls" = "costUsd", filtered = false) {
  const { all, rows, range, grain, name, color } = useAdmin();
  const buckets = bucketsBetween(range.from, range.to, grain);
  const { keys, values } = stackBy(filtered ? rows : all, dim, buckets, grain, 5, value);
  // The five that have a colour are the five biggest in the range; under a filter, others can take part too.
  const series = keys.map((k, i) => ({ key: k, name: name(dim, k), color: color(dim, k), values: values[i] }));
  const plain = series.filter((s) => s.color === "var(--series-other)" && s.key !== OTHER);
  const merged = plain.length + Number(keys.includes(OTHER)) > 1
    ? [...series.filter((s) => s.color !== "var(--series-other)"), { key: OTHER, name: name(dim, OTHER), color: "var(--series-other)", values: buckets.map((_, b) => series.filter((s) => s.color === "var(--series-other)").reduce((a, s) => a + s.values[b], 0)) }]
    : series;
  const full = buckets.map((b) => bucketTitle(b, grain));
  const sheet: Sheet = { head: [grain === "day" ? "Day" : grain === "week" ? "Week" : "Month", ...merged.map((s) => (value === "costUsd" ? `${s.name} ($)` : s.name)), value === "costUsd" ? "Total ($)" : "Total"], rows: full.map((f, b) => [f, ...merged.map((s) => s.values[b]), merged.reduce((a, s) => a + s.values[b], 0)]) };
  return { labels: buckets.map((b) => (grain === "month" ? bucketTitle(b, grain).slice(0, 3) : dayTitle(b))), full, series: merged, sheet };
}

export default function JkAdminOverview() {
  const d = useAdmin();
  const { hasRevenue, days, prevDays, all, prevAll, grain, moneyRows, subs, set, name, color, range, trackingSince } = d;
  const t = sumPnl(days), p = sumPnl(prevDays);
  const ai = sum(all);
  const line = bucketPnl(days, grain);
  const total = running(line.map((b) => b.net));
  const day = brokeEvenOn(line);
  const mark = day ? line.findIndex((b) => b.day === day) : -1;
  // eslint-disable-next-line react-hooks/purity -- "paying right now"
  const now = Date.now();
  const paying = subs.filter((s) => subPaying(s, now)).length;
  const problems = useProblems();
  const best = days.reduce((a, b) => (b.net > a.net ? b : a)), worst = days.reduce((a, b) => (b.net < a.net ? b : a));
  const stack = useStack("trigger");
  const go = (view: ViewId, extra: Record<string, string> = {}) => set({ view, ...extra }, true);
  const hasMoney = moneyRows.length > 0;
  const unknown = !trackingSince ? line.length : Math.max(0, line.findIndex((b) => b.day >= trackingSince));
  const sentence = !hasRevenue ? "went out. Revenue is unknown, so this is not a profit or a loss." : t.net > 0 ? "left after Stripe, AI and running costs." : t.net < 0 ? "more went out than came in." : "Nothing has moved in this range yet.";

  return (
    <>
      <section data-enter className="grid border-b border-border xl:grid-cols-[minmax(340px,5fr)_8fr]">
        <div className="jk-enter flex flex-col justify-center px-5 pb-2 pt-8 lg:px-8 xl:py-10" style={enter(0)}>
          <p className="text-[14px] font-medium text-muted-foreground">{!hasRevenue ? "Costs" : t.net < 0 ? "Lost" : "Kept"}, {dayTitle(range.from)} to {dayTitle(range.to)}</p>
          <p className={cn("mt-2 whitespace-nowrap text-[clamp(56px,17vw,104px)] font-medium leading-[0.95] tracking-[-0.055em] xl:text-[clamp(72px,7.2vw,116px)]", hasRevenue && t.net < 0 ? "text-destructive" : "text-foreground")}>{usd(Math.abs(t.net))}</p>
          <p className="mt-4 max-w-[400px] text-[15px] leading-[22px] text-foreground">{sentence} {day && <>You broke even on <span className="whitespace-nowrap font-medium">{bucketTitle(day, grain).replace("Week of", "the week of")}</span>.</>}</p>
          <p className="mt-1 text-[13px]">{!hasRevenue || (p.net === 0 && t.net === 0) ? null : <span className="text-muted-foreground">The {count(days.length, "day")} before: <span className="font-medium text-foreground">{p.net < 0 ? `lost ${usd(-p.net)}` : `kept ${usd(p.net)}`}</span></span>}</p>
        </div>
        <div className="jk-enter min-w-0 px-5 pb-7 pt-5 lg:px-8 xl:pl-2" style={enter(1)}>
          <p className="mb-3 text-[13px] text-muted-foreground">Running total. Above the line, this range has paid for itself.</p>
          <JkLine
            label="Kept or lost so far, added up over the range" height={300} waterline="BREAK EVEN"
            labels={line.map((b) => (grain === "month" ? bucketTitle(b.day, grain).slice(0, 3) : dayTitle(b.day)))} full={line.map((b) => bucketTitle(b.day, grain))}
            series={[{ key: "net", name: "Total so far", color: "var(--series-1)", values: total }]}
            mark={mark >= 0 ? { i: mark, text: "Broke even" } : undefined}
            unknownBefore={hasMoney ? unknown : 0} unknownLabel="AI spend not tracked yet"
            extra={(i) => [{ name: "In", value: usd(line[i].revenue) }, { name: "Out", value: usd(line[i].refunds + line[i].fees + line[i].ai + line[i].running) }]}
          />
        </div>
      </section>

      <div data-enter className={cn(FIGURES, "xl:grid-cols-5")}>
        <JkFigure i={2} label="Revenue" value={hasRevenue ? usd(t.revenue) : "Unknown"} spark={line.map((b) => b.revenue)} color="var(--plan)" sub={hasRevenue && <JkDelta now={t.revenue} before={p.revenue} goodWhen="up" label="the period before" />} />
        <JkFigure i={3} label="AI spend" value={usd(t.ai)} spark={line.map((b) => b.ai)} color="var(--series-1)" sub={<JkDelta now={t.ai} before={p.ai} goodWhen="down" label="the period before" />} />
        <JkFigure i={4} label="Kept of each $1" value={!hasRevenue ? "Unknown" : t.revenue > 0 ? usd(t.net / t.revenue) : "None"} sub={<span className="text-muted-foreground">{t.revenue > 0 ? `${usd(t.ai / t.revenue)} went to AI` : !hasRevenue ? "" : "No revenue in this range"}</span>} />
        <JkFigure i={5} label="Paying right now" value={hasRevenue ? whole(paying) : "Unknown"} sub={hasRevenue && <span className="text-muted-foreground">{usd(mrrAt(subs, now))} a month at list price</span>} />
        <JkFigure i={6} label="Cost per action" value={ai.runs ? usd(ai.costUsd / ai.runs) : "None"} sub={<JkDelta now={ai.runs ? ai.costUsd / ai.runs : 0} before={(() => { const b = sum(prevAll); return b.runs ? b.costUsd / b.runs : 0; })()} goodWhen="down" label="the period before" />} className="max-md:col-span-2" />
      </div>

      <div className="grid border-b border-border xl:grid-cols-2">
        <JkPanel i={3} title="Where each dollar went" note="Every payment, and everything taken out of it." sheet={{ head: ["", "Amount ($)"], rows: fallsOf(t).map((f) => [f.name, f.value]) }} file="where-each-dollar-went">
          <JkWaterfall label="Revenue, less each cost" steps={fallsOf(t)} />
          <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-border pt-5">
            {([["Best day", best.net > 0 ? usd(best.net, { sign: true }) : "None", best.net > 0 ? dayTitle(best.day) : "No day made money"], ["Worst day", worst.net < 0 ? usd(worst.net) : "None", worst.net < 0 ? dayTitle(worst.day) : "No day lost money"], ["Days in profit", `${days.filter((x) => x.net > 0).length} of ${days.length}`, t.revenue > 0 ? "By the day it was paid" : ""]] as const).map(([k, v, sub]) => (
              <div key={k} className="min-w-0"><dt className="text-[12.5px] text-muted-foreground">{k}</dt><dd className="mt-1 text-[20px] font-medium leading-6 tracking-[-0.02em] text-foreground">{v}</dd><dd className="mt-0.5 text-[12px] leading-4 text-muted-foreground">{sub}</dd></div>
            ))}
          </dl>
        </JkPanel>
        <JkPanel i={4} title={problems.length ? "Needs you" : "Nothing needs you"} note={problems.length ? "Most urgent first." : "Credit, keys and error rates are all fine."} className="border-t border-border xl:border-l xl:border-t-0">
          <ul className="flex flex-col divide-y divide-border">
            {problems.map((x) => (
              <li key={x.id} className="flex gap-3.5 py-3.5 first:pt-0">
                <span aria-hidden className={cn("mt-0.5 h-4 w-[3px] shrink-0 rounded-full", x.tone === "bad" ? "bg-destructive" : x.tone === "warn" ? "bg-warn" : "bg-brand")} />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium leading-[19px] text-foreground">{x.title}</p>
                  <p className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground">{x.body}</p>
                  {x.href ? <a href={x.href} target="_blank" rel="noreferrer" className={cn(LINK, "mt-1.5 inline-block")}>{x.action}</a> : x.go && <button type="button" onClick={() => go(x.go!.view, x.go!.params)} className={cn(LINK, "mt-1.5")}>{x.action}</button>}
                </div>
              </li>
            ))}
          </ul>
        </JkPanel>
      </div>

      <JkPanel i={5} className="border-b border-border" title="AI spend by feature" note={`${usd(ai.costUsd)} across ${count(ai.calls, "call")}.`} sheet={stack.sheet} file="ai-spend-by-feature" right={<button type="button" className={cn(LINK, "mr-2")} onClick={() => go("spend")}>Open AI spend</button>}>
        <JkStack label="AI spend by feature over time" {...stack} />
        <Legend className="mt-4" items={stack.series} />
      </JkPanel>

      <div className="grid xl:grid-cols-2">
        <JkPanel i={6} title="Who cost the most">
          <JkRank empty="No AI use in this range." rows={groupBy(all, "userId").slice(0, 6).map((g) => ({ key: g.key, name: name("userId", g.key), value: g.totals.costUsd, color: "var(--series-1)", detail: `${count(g.totals.runs, "action")}, ${pct(ai.costUsd ? g.totals.costUsd / ai.costUsd : 0)} of all spend`, onClick: d.people.some((x) => x.id === g.key) ? () => set({ person: g.key }, true) : undefined }))} />
        </JkPanel>
        <JkPanel i={7} title="What cost the most" className="border-t border-border xl:border-l xl:border-t-0">
          <JkRank empty="No AI use in this range." rows={groupBy(all, "trigger").slice(0, 6).map((g) => ({ key: g.key, name: name("trigger", g.key), value: g.totals.costUsd, color: color("trigger", g.key), detail: `${count(g.totals.runs, "time")}, ${usd(g.totals.runs ? g.totals.costUsd / g.totals.runs : 0)} each`, onClick: () => go("spend", { "f.trigger": g.key }) }))} />
        </JkPanel>
      </div>
    </>
  );
}
