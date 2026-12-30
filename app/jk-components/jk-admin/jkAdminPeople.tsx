'use client'

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { dayOf, dayStart } from "@/convex/aiUsageModel";
import { cn } from "@/lib/utils";
import { addDays, bucketOf, bucketsBetween, eachDay, grainFor, groupBy, inRange, paidByCustomer, stackBy, sum, type DailyRow } from "@/lib/admin/metrics";
import { bucketTitle, count, dayTitle, modelTitle, pct, planTitle, short, usd, whole } from "@/lib/admin/names";
import JkSegmented from "../jk-app/jkSegmented";
import { JkRank, JkStack, Legend } from "./jkAdminCharts";
import { useAdmin, type Person } from "./jkAdminData";
import { JkPanel, JkTable } from "./jkAdminParts";
import { LINK } from "./jkAdminOverview";

const SHOW = [["all", "Everyone"], ["paying", "Paid"], ["free", "Never paid"], ["loss", "Costs more than paid"]] as const;
type Show = (typeof SHOW)[number][0];

export function JkAdminPeople() {
  const { people, all, moneyRows, range, grain, param, set, color, name } = useAdmin();
  const show = (SHOW.find(([id]) => id === param("show"))?.[0] ?? "all") as Show;
  const [find, setFind] = useState("");
  const from = dayStart(range.from), to = dayStart(addDays(range.to, 1));
  const output = useQuery(api.admin.output, { from, to });

  const rows = useMemo(() => {
    const paid = paidByCustomer(moneyRows.filter((m) => m.at >= from && m.at < to)), ever = paidByCustomer(moneyRows);
    const use = new Map(groupBy(all, "userId").map((g) => [g.key, g.totals]));
    const docs = new Map<string, number>();
    for (const d of output?.documents ?? []) docs.set(d.userId, (docs.get(d.userId) ?? 0) + 1);
    return people.map((p) => {
      const m = p.customerId ? paid.get(p.customerId) : undefined, u = use.get(p.id);
      const net = (m?.paid ?? 0) - (m?.fees ?? 0), cost = u?.costUsd ?? 0;
      return { ...p, paid: m?.paid ?? 0, cost, kept: net - cost, actions: u?.runs ?? 0, docs: docs.get(p.id) ?? 0, everPaid: p.customerId ? ever.get(p.customerId)?.payments ?? 0 : 0 };
    });
  }, [people, all, moneyRows, from, to, output]);

  const q = find.trim().toLowerCase();
  const list = rows.filter((r) => (show === "all" || (show === "paying" ? r.everPaid > 0 : show === "free" ? r.everPaid === 0 : r.kept < 0)) && (!q || [r.name, r.email].some((v) => v?.toLowerCase().includes(q))));
  const joined = rows.filter((r) => inRange(dayOf(r.joinedAt), range));
  const steps = [
    { name: "Made an account", n: joined.length },
    { name: "Used AI", n: joined.filter((r) => r.actions > 0).length },
    { name: "Made a document", n: joined.filter((r) => r.docs > 0).length },
    { name: "Paid", n: joined.filter((r) => r.everPaid > 0).length },
  ];
  const buckets = bucketsBetween(range.from, range.to, grain);
  const signups = [{ key: "paid", name: "Paid since", color: "var(--plan)", test: (r: (typeof rows)[number]) => r.everPaid > 0 }, { key: "free", name: "Not paid", color: "var(--series-1)", test: (r: (typeof rows)[number]) => r.everPaid === 0 }]
    .map(({ test, ...s }) => ({ ...s, values: buckets.map((b) => joined.filter((r) => test(r) && bucketOf(dayOf(r.joinedAt), grain) === b).length) }));
  const full = buckets.map((b) => bucketTitle(b, grain));
  const sorted = [...rows].sort((a, b) => b.cost - a.cost);
  const cost = sum(all).costUsd, five = sorted.slice(0, 5).reduce((a, r) => a + r.cost, 0);
  const visitors = groupBy(all, "userId").find((g) => g.key === "")?.totals;

  return (
    <>
      <div className="grid border-b border-border xl:grid-cols-[7fr_5fr]">
        <JkPanel i={0} title={`${count(joined.length, "new account")}`} note={`${whole(people.length)} in total.`} sheet={{ head: ["", ...signups.map((s) => s.name)], rows: full.map((f, i) => [f, ...signups.map((s) => s.values[i])]) }} file="new-accounts">
          <JkStack label="New accounts over time" labels={buckets.map((b) => (grain === "month" ? bucketTitle(b, grain).slice(0, 3) : dayTitle(b)))} full={full} series={signups} height={230} format={whole} axis={(n) => (Number.isInteger(n) ? String(n) : "")} />
          <Legend className="mt-4" items={signups} />
        </JkPanel>
        <JkPanel i={1} title="How far new people got" note="Of everyone who joined in this range." className="border-t border-border xl:border-l xl:border-t-0">
          <JkRank empty="Nobody joined in this range." format={whole} rows={joined.length ? steps.map((s, i) => ({ key: s.name, name: s.name, value: s.n, color: i === 3 ? "var(--plan)" : "var(--series-1)", detail: i ? `${pct(s.n / joined.length)} of new accounts` : undefined })) : []} />
        </JkPanel>
      </div>
      <JkPanel
        i={2} title="Everyone" file="people"
        note={<>{cost > 0 && <>The five heaviest users are {pct(five / cost)} of AI spend. </>}{visitors && visitors.costUsd > 0 && <>Visitors without an account cost {usd(visitors.costUsd)} on top. </>}Paid and cost are for the range you picked.</>}
        sheet={{ head: ["Person", "Email", "Plan", "Joined", "Last seen", "Actions", "Documents", "Paid ($)", "AI cost ($)", "Kept ($)"], rows: list.map((r) => [r.name ?? "", r.email ?? "", planTitle(r.plan), dayOf(r.joinedAt), r.lastSignInAt ? dayOf(r.lastSignInAt) : "", r.actions, r.docs, r.paid, r.cost, r.kept]) }}
      >
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0"><JkSegmented size="sm" ariaLabel="Show" value={show} onChange={(v) => set({ show: v === "all" ? null : v })} options={SHOW.map(([value, label]) => ({ value, label }))} /></div>
          <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a person" placeholder="Name or email" className="h-9 w-full rounded-full border border-input bg-card px-4 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:text-[16px] sm:w-56" />
        </div>
        <JkTable
          rows={list} rowKey={(r) => r.id} onRow={(r) => set({ person: r.id }, true)} limit={25} empty={q || show !== "all" ? "Nobody matches." : "No accounts yet."} sort={{ col: 6, desc: true }}
          columns={[
            { head: "Person", value: (r) => (r.name || r.email || "").toLowerCase(), cell: (r) => <span className="block min-w-0 max-w-[260px]"><span className="block truncate font-medium text-foreground">{r.name || r.email || name("userId", r.id)}</span>{r.name && r.email && <span className="block truncate text-[12px] text-muted-foreground">{r.email}</span>}</span> },
            { head: "Plan", hide: "sm", value: (r) => planTitle(r.plan), cell: (r) => <span className="flex items-center gap-2 whitespace-nowrap"><span aria-hidden className="size-2 rounded-[3px]" style={{ background: color("plan", r.plan) }} />{planTitle(r.plan)}{r.status === "trialing" && <span className="text-muted-foreground">in trial</span>}{r.status === "past_due" && <span className="text-destructive">card failing</span>}</span> },
            { head: "Joined", num: true, hide: "md", value: (r) => r.joinedAt, cell: (r) => dayTitle(dayOf(r.joinedAt)) },
            { head: "Last seen", num: true, hide: "lg", value: (r) => r.lastSignInAt ?? 0, cell: (r) => (r.lastSignInAt ? dayTitle(dayOf(r.lastSignInAt)) : "") },
            { head: "Actions", num: true, hide: "md", value: (r) => r.actions, cell: (r) => whole(r.actions) },
            { head: "Paid", num: true, hide: "sm", value: (r) => r.paid, cell: (r) => usd(r.paid) },
            { head: "AI cost", num: true, value: (r) => r.cost, cell: (r) => usd(r.cost) },
            { head: "Kept", num: true, value: (r) => r.kept, cell: (r) => <span className={cn("font-medium", r.kept < 0 ? "text-destructive" : r.kept > 0 ? "text-ok" : "text-muted-foreground")}>{usd(r.kept, { sign: true })}</span> },
          ]}
        />
      </JkPanel>
    </>
  );
}

export function JkPersonSheet({ id }: { id: string }) {
  const { people, moneyRows, name, set, today, customerKeys, trackingSince } = useAdmin();
  const got = useQuery(api.admin.person, { id });
  const p: Person | undefined = people.find((x) => x.id === id);
  if (got === undefined || (!p && !people.length)) return <div className="flex justify-center py-40" role="status" aria-label="Loading"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  if (!got || !p) return <p className="px-6 py-24 text-[14px] text-muted-foreground">This account does not exist, or it was deleted.</p>;
  const daily = got.daily as DailyRow[];
  const t = sum(daily);
  const mine = p.customerId ? moneyRows.filter((m) => m.customerId === p.customerId) : [];
  const paid = mine.reduce((a, m) => a + m.gross, 0), fees = mine.reduce((a, m) => a + m.fee, 0), kept = paid - fees - t.costUsd;
  const first = [dayOf(p.joinedAt), addDays(today, -29)].sort()[0];
  const from = daily.length ? [first, daily.reduce((a, r) => (r.day < a ? r.day : a), today)].sort()[0] : first;
  const grain = grainFor(from, today);
  const buckets = [...new Set(eachDay(from, today).map((d) => bucketOf(d, grain)))];
  const st = stackBy(daily, "trigger", buckets, grain, 4);
  const colors = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-other)"];
  const series = st.keys.map((k, i) => ({ key: k, name: name("trigger", k), color: colors[i], values: st.values[i] }));
  const keys = customerKeys.filter((k) => k.userId === id);
  const models = groupBy(daily, "model");
  return (
    <div className="pb-14">
      <header className="border-b border-border px-6 pb-6 pt-7 pr-16">
        <h2 className="break-words text-[24px] font-medium leading-[29px] tracking-[-0.4px] text-foreground">{p.name || p.email || name("userId", id)}</h2>
        <p className="mt-1 break-all text-[13.5px] text-muted-foreground">{p.email}</p>
        <p className="mt-3 text-[13.5px] leading-[19px] text-foreground">{planTitle(p.plan)}{p.status === "trialing" ? ", in trial" : p.status === "past_due" ? ", card failing" : ""}. Joined {dayTitle(dayOf(p.joinedAt), true)}{p.lastSignInAt ? `, last signed in ${dayTitle(dayOf(p.lastSignInAt), true)}` : ""}.</p>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
          <button type="button" className={LINK} onClick={() => set({ view: "calls", person: null, range: "all", "f.userId": id }, true)}>See their calls</button>
          <button type="button" className={LINK} onClick={() => set({ view: "spend", person: null, range: "all", "f.userId": id }, true)}>See their spend</button>
          {p.customerId && <a className={LINK} target="_blank" rel="noreferrer" href={`https://dashboard.stripe.com/customers/${encodeURIComponent(p.customerId)}`}>Open in Stripe</a>}
        </p>
      </header>
      <section className="border-b border-border px-6 py-6">
        <p className="text-[13px] text-muted-foreground">Since they joined, {kept < 0 ? "they cost you" : "you kept"}</p>
        <p className={cn("mt-1 text-[52px] font-medium leading-none tracking-[-0.045em]", kept < 0 ? "text-destructive" : "text-foreground")}>{usd(Math.abs(kept))}</p>
        <p className="mt-3 text-[13px] leading-[18px] text-muted-foreground">{usd(paid)} paid, {usd(fees)} to Stripe, {usd(t.costUsd)} on AI.{trackingSince && dayOf(p.joinedAt) < trackingSince ? ` AI is counted from ${dayTitle(trackingSince, true)}.` : ""}</p>
      </section>
      <section className="border-b border-border px-6 py-6">
        <h3 className="mb-4 text-[15px] font-medium text-foreground">AI cost over time</h3>
        {daily.length ? <><JkStack label="AI cost over time" height={200} labels={buckets.map((b) => (grain === "month" ? bucketTitle(b, grain).slice(0, 3) : dayTitle(b)))} full={buckets.map((b) => bucketTitle(b, grain))} series={series} /><Legend className="mt-3" items={series} /></> : <p className="text-[13.5px] text-muted-foreground">No AI use recorded.</p>}
      </section>
      {daily.length > 0 && (
        <section className="border-b border-border px-6 py-6">
          <h3 className="mb-3 text-[15px] font-medium text-foreground">What they use it for</h3>
          <JkRank empty="" rows={groupBy(daily, "trigger").map((g) => ({ key: g.key, name: name("trigger", g.key), value: g.totals.costUsd, color: "var(--series-1)", detail: `${count(g.totals.runs, "time")}, ${usd(g.totals.runs ? g.totals.costUsd / g.totals.runs : 0)} each` }))} />
        </section>
      )}
      <section className="px-6 py-6">
        <dl className="divide-y divide-border text-[13.5px]">
          {([["Actions", whole(t.runs)], ["Calls to a model", whole(t.calls)], ["Failed calls", whole(t.errors + t.timeouts)], ["Tokens", short(t.inputTokens + t.outputTokens)], ["Documents made", whole(got.documents)], ["Models used", models.map((m) => modelTitle(m.key)).join(", ") || "None"], ["CLI keys", whole(got.cliKeys)], ["Chrome extension keys", whole(got.extensionKeys)]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3 first:pt-0"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 break-words text-right tabular-nums text-foreground">{v}</dd></div>)}
          {keys.map((k) => <div key={k.id} className="flex justify-between gap-6 py-3"><dt className="min-w-0 truncate text-muted-foreground">{k.name}{k.active ? "" : ", removed"}</dt><dd><button type="button" className={LINK} onClick={() => set({ view: "calls", person: null, range: "all", "f.clientKeyId": k.id }, true)}>See its calls</button></dd></div>)}
          <div className="flex justify-between gap-6 py-3"><dt className="shrink-0 text-muted-foreground">Account id</dt><dd className="min-w-0 break-all text-right font-mono text-[12px] text-foreground">{id}</dd></div>
        </dl>
      </section>
    </div>
  );
}
