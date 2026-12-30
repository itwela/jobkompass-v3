'use client'

import { usePaginatedQuery, useQuery } from "convex/react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { dayStart, REPORT_TZ } from "@/convex/aiUsageModel";
import { cn } from "@/lib/utils";
import { addDays } from "@/lib/admin/metrics";
import { count, modelTitle, planTitle, rejectedTitle, secs, short, usd, whole } from "@/lib/admin/names";
import JkSegmented from "../jk-app/jkSegmented";
import { FILTER_DIMS, useAdmin } from "./jkAdminData";
import { JkPanel, JkTable } from "./jkAdminParts";
import { LINK } from "./jkAdminOverview";

type Call = Doc<"aiUsage">;
const OUT = [["any", "All"], ["ok", "Worked"], ["failed", "Failed"], ["wasted", "Wasted"]] as const;
const clock = new Intl.DateTimeFormat("en-US", { timeZone: REPORT_TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
const cost = (c: Call) => (c.costUsd === undefined ? (c.status === "ok" ? "No price" : "") : usd(c.costUsd));

function outcome(c: Call): { text: string; bad: boolean } {
  if (c.status === "timeout") return { text: "Timed out", bad: true };
  if (c.status !== "ok") return { text: c.httpStatus === 402 ? "Out of credit" : c.httpStatus === 429 ? "Too many requests" : c.httpStatus ? `Error ${c.httpStatus}` : "No answer", bad: true };
  return c.rejected ? { text: "Not usable", bad: true } : { text: "Worked", bad: false };
}
const Outcome = ({ c }: { c: Call }) => { const o = outcome(c); return <span className={o.bad ? "text-destructive" : "text-muted-foreground"}>{o.text}</span>; };

export function JkAdminCalls() {
  const { filters, range, param, set, name } = useAdmin();
  const wanted = OUT.find(([id]) => id === param("outcome"))?.[0] ?? "any";
  const active = Object.fromEntries(FILTER_DIMS.filter((d) => filters[d]?.length).map((d) => [d, filters[d]]));
  const { results, status, loadMore } = usePaginatedQuery(api.admin.calls, { from: dayStart(range.from), to: dayStart(addDays(range.to, 1)), ...active, ...(wanted === "any" ? {} : { outcome: wanted }) }, { initialNumItems: 60 });
  return (
    <JkPanel
      title="Newest first" note="Open a line to see everything that action did. Times are New York." file="calls"
      right={<div className="mr-1 max-w-full overflow-x-auto [scrollbar-width:none]"><JkSegmented size="sm" ariaLabel="Outcome" value={wanted} onChange={(v) => set({ outcome: v === "any" ? null : v })} options={OUT.map(([value, label]) => ({ value, label }))} className="[&_button]:px-4" /></div>}
      sheet={{ head: ["Time", "Person", "Feature", "AI task", "Where", "Model", "Plan", "Our key", "Customer key", "Outcome", "Tokens in", "Tokens out", "Milliseconds", "Cost ($)", "Call id", "Action id"], rows: results.map((c) => [new Date(c.at).toISOString(), name("userId", c.userId ?? ""), name("trigger", c.trigger), name("step", c.step), name("surface", c.surface), c.model, planTitle(c.plan), c.keyFp ? name("keyFp", c.keyFp) : "", c.clientKeyId ? name("clientKeyId", c.clientKeyId) : "", outcome(c).text, c.inputTokens ?? 0, c.outputTokens ?? 0, c.latencyMs, c.costUsd ?? "", c.callId, c.runId]) }}
    >
      {status === "LoadingFirstPage" ? <div className="flex justify-center py-24" role="status" aria-label="Loading"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div> : (
        <JkTable
          rows={results} rowKey={(c) => c._id} onRow={(c) => set({ run: c.runId }, true)} empty="No calls match. Try a longer range or fewer filters."
          columns={[
            { head: "Time", cell: (c) => { const [date, time] = clock.format(c.at).split(/, (?=\d+:)/); return <span className="block whitespace-nowrap tabular-nums text-foreground">{date}<span className="max-sm:block max-sm:text-[12px] max-sm:text-muted-foreground"><span className="max-sm:hidden">, </span>{time}</span></span>; } },
            { head: "Person", hide: "sm", cell: (c) => <span className="block max-w-[180px] truncate text-foreground">{name("userId", c.userId ?? "")}</span> },
            { head: "What", cell: (c) => <span className="block min-w-[120px]"><span className="block text-foreground">{name("trigger", c.trigger)}</span><span className="block text-[12px] text-muted-foreground">{name("step", c.step)}{c.attempt > 1 ? `, try ${c.attempt}` : ""}</span></span> },
            { head: "Where", hide: "lg", cell: (c) => <span className="block"><span className="block whitespace-nowrap">{name("surface", c.surface)}</span>{c.clientKeyId && <span className="block max-w-[160px] truncate text-[12px] text-muted-foreground">{name("clientKeyId", c.clientKeyId)}</span>}</span> },
            { head: "Model", hide: "md", cell: (c) => <span className="block max-w-[190px] truncate">{modelTitle(c.model)}</span> },
            { head: "Key", hide: "lg", cell: (c) => <span className="whitespace-nowrap">{c.keyFp ? name("keyFp", c.keyFp) : ""}</span> },
            { head: "Tokens", num: true, hide: "lg", cell: (c) => (c.inputTokens === undefined ? "" : `${short(c.inputTokens)} in, ${short(c.outputTokens ?? 0)} out`) },
            { head: "Wait", num: true, hide: "md", cell: (c) => secs(c.latencyMs) },
            { head: "Outcome", hide: "sm", cell: (c) => <span className="whitespace-nowrap"><Outcome c={c} /></span> },
            { head: "Cost", num: true, cell: (c) => <span className={outcome(c).bad ? "text-destructive" : "text-foreground"}>{cost(c) || <span className="sm:hidden">{outcome(c).text}</span>}</span> },
          ]}
        />
      )}
      {(status === "CanLoadMore" || status === "LoadingMore") && <div className="mt-6 flex items-center gap-4"><Button variant="outline" size="sm" disabled={status === "LoadingMore"} onClick={() => loadMore(100)}>Load 100 more</Button><span className="text-[13px] text-muted-foreground">{count(results.length, "call")} so far. The download has only these.</span></div>}
    </JkPanel>
  );
}

/** One action, start to finish: each call as a bar on the same clock. */
export function JkRunSheet({ id }: { id: string }) {
  const { name, set, people } = useAdmin();
  const rows = useQuery(api.admin.run, { id });
  if (rows === undefined) return <div className="flex justify-center py-40" role="status" aria-label="Loading"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  if (!rows?.length) return <p className="px-6 py-24 text-[14px] text-muted-foreground">No call has that id.</p>;
  const a = rows[0];
  const start = Math.min(...rows.map((r) => r.at)), end = Math.max(...rows.map((r) => r.at + r.latencyMs)), span = Math.max(1, end - start);
  const total = rows.reduce((x, r) => x + (r.costUsd ?? 0), 0), wasted = rows.filter((r) => r.rejected).reduce((x, r) => x + (r.costUsd ?? 0), 0);
  const who = a.userId ?? "";
  return (
    <div className="pb-14">
      <header className="border-b border-border px-6 pb-6 pr-16 pt-7">
        <h2 className="text-[24px] font-medium leading-[29px] tracking-[-0.4px] text-foreground">{name("trigger", a.trigger)}</h2>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{clock.format(a.at)}, New York</p>
        <p className="mt-3 text-[13.5px] leading-[19px] text-foreground">
          {people.some((p) => p.id === who) ? <button type="button" className={LINK} onClick={() => set({ person: who, run: null }, true)}>{name("userId", who)}</button> : name("userId", who)}, {planTitle(a.plan)}. From the {name("surface", a.surface).replace(/^(Web|Free)/, (s) => s.toLowerCase())}{a.clientKeyId ? `, key "${name("clientKeyId", a.clientKeyId)}"` : ""}.
        </p>
      </header>
      <section className="grid grid-cols-3 gap-4 border-b border-border px-6 py-6">
        {[["Cost", usd(total)], ["Took", secs(span)], ["Calls", whole(rows.length)]].map(([k, v]) => <div key={k}><p className="text-[12.5px] text-muted-foreground">{k}</p><p className="mt-1 text-[28px] font-medium leading-none tracking-[-0.03em] text-foreground">{v}</p></div>)}
        {wasted > 0 && <p className="col-span-3 text-[13px] text-muted-foreground">{usd(wasted)} of it bought an answer that could not be used.</p>}
      </section>
      <ol className="px-6">
        {rows.map((r) => {
          const o = outcome(r);
          return (
            <li key={r._id} className="border-b border-border py-5 last:border-0">
              <div className="flex items-baseline justify-between gap-4"><p className="text-[14.5px] font-medium text-foreground">{name("step", r.step)}{r.attempt > 1 && <span className="font-normal text-muted-foreground">, try {r.attempt}</span>}</p><p className="shrink-0 text-[14px] tabular-nums text-foreground">{cost(r)}</p></div>
              <div className="relative mt-2.5 h-2.5 rounded-full bg-track"><span className="absolute inset-y-0 rounded-full" style={{ left: `${Math.min(98, ((r.at - start) / span) * 100)}%`, width: `max(5px, ${(r.latencyMs / span) * 100}%)`, maxWidth: `${100 - Math.min(98, ((r.at - start) / span) * 100)}%`, background: o.bad ? "var(--destructive)" : "var(--series-1)" }} /></div>
              <p className="mt-2 text-[12.5px] leading-[18px] text-muted-foreground"><span className={cn("font-medium", o.bad ? "text-destructive" : "text-foreground")}>{o.text}</span> after {secs(r.latencyMs)}. {modelTitle(r.model)}{r.provider ? ` through ${r.provider}` : ""}.{r.rejected ? ` ${rejectedTitle(r.rejected)}.` : ""}{r.finishReason === "length" ? " It ran out of room." : ""}</p>
              {r.inputTokens !== undefined && <p className="mt-0.5 text-[12.5px] leading-[18px] tabular-nums text-muted-foreground">{whole(r.inputTokens)} tokens in{r.cachedTokens ? ` (${whole(r.cachedTokens)} reused)` : ""}, {whole(r.outputTokens ?? 0)} out{r.reasoningTokens ? ` (${whole(r.reasoningTokens)} thinking)` : ""}.</p>}
              <p className="mt-1.5 break-all font-mono text-[11px] leading-4 text-muted-foreground">{r.keyFp && `${name("keyFp", r.keyFp)}, `}{r.generationId ?? r.callId}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
