'use client'

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Loader2, TriangleAlert } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { REMINDER_NAME, SIGNUP_PROBLEMS, STAGES, STAGE_NAME, isSignupProblem, type Reminder, type SetupStep } from "@/convex/accountEventsModel";
import { dayOf, dayStart, REPORT_TZ } from "@/convex/aiUsageModel";
import { cn } from "@/lib/utils";
import { addDays, bucketOf, bucketsBetween, eachDay, grainFor, groupBy, inRange, paidByCustomer, stackBy, sum, type DailyRow } from "@/lib/admin/metrics";
import { bucketTitle, count, dayTitle, modelTitle, pct, planTitle, short, usd, whole } from "@/lib/admin/names";
import { timelineOf } from "@/lib/admin/timeline";
import JkSegmented from "../jk-app/jkSegmented";
import { JkRank, JkStack, Legend } from "./jkAdminCharts";
import { useAdmin, type Person } from "./jkAdminData";
import { JkPanel, JkTable } from "./jkAdminParts";
import { LINK } from "./jkAdminOverview";

const SHOW = [["all", "Everyone"], ["paying", "Paid"], ["free", "Never paid"], ["loss", "Costs more than paid"]] as const;
type Show = (typeof SHOW)[number][0];

const clock = new Intl.DateTimeFormat("en-US", { timeZone: REPORT_TZ, hour: "numeric", minute: "2-digit" });
const moment = (at: number) => `${dayTitle(dayOf(at))}, ${clock.format(at)}`;
const SKIPPED: Record<SetupStep, string> = { resume: "Skipped before adding a resume", job: "Skipped before saving a job", ready: "Skipped before the resume was written" };

export function JkAdminPeople() {
  const { people, all, moneyRows, range, grain, param, set, color, name } = useAdmin();
  const show = (SHOW.find(([id]) => id === param("show"))?.[0] ?? "all") as Show;
  const [find, setFind] = useState("");
  const from = dayStart(range.from), to = dayStart(addDays(range.to, 1));
  const output = useQuery(api.admin.output, { from, to });
  const first = useQuery(api.admin.firstSteps, { from, to, fromDay: range.from, toDay: range.to });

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
  // Setup steps are only known for people who joined after the log began.
  const news = (first?.rows ?? []).map((r) => ({ ...r, person: rows.find((p) => p.id === r.id) }));
  const logged = news.flatMap((r) => (r.stage ? [{ ...r, stage: r.stage }] : []));
  const steps = logged.length
    ? [
        ...STAGES.map((s, i) => ({ name: STAGE_NAME[s], n: logged.filter((r) => STAGES.indexOf(r.stage) >= i).length })),
        { name: "Paid", n: logged.filter((r) => (r.person?.everPaid ?? 0) > 0).length },
      ]
    : [
        { name: "Made an account", n: joined.length },
        { name: "Used AI", n: joined.filter((r) => r.actions > 0).length },
        { name: "Made a document", n: joined.filter((r) => r.docs > 0).length },
        { name: "Paid", n: joined.filter((r) => r.everPaid > 0).length },
      ];
  const failed = Object.entries(first?.failed ?? {}).sort((a, b) => b[1] - a[1]);
  const failedNote = failed.length ? `${count(failed.reduce((a, [, n]) => a + n, 0), "sign-up")} failed: ${failed.map(([k, n]) => `${isSignupProblem(k) ? SIGNUP_PROBLEMS[k].toLowerCase().replace("google", "Google") : k} (${whole(n)})`).join(", ")}.` : "";
  const buckets = bucketsBetween(range.from, range.to, grain);
  const signups = [{ key: "paid", name: "Paid since", color: "var(--plan)", test: (r: (typeof rows)[number]) => r.everPaid > 0 }, { key: "free", name: "Not paid", color: "var(--series-1)", test: (r: (typeof rows)[number]) => r.everPaid === 0 }]
    .map(({ test, ...s }) => ({ ...s, values: buckets.map((b) => joined.filter((r) => test(r) && bucketOf(dayOf(r.joinedAt), grain) === b).length) }));
  const full = buckets.map((b) => bucketTitle(b, grain));
  const sorted = [...rows].sort((a, b) => b.cost - a.cost);
  const cost = sum(all).costUsd, five = sorted.slice(0, 5).reduce((a, r) => a + r.cost, 0);
  const visitors = groupBy(all, "userId").find((g) => g.key === "")?.totals;

  return (
    <>
      <JkPanel
        i={0} title="New people" file="new-people" className="border-b border-border"
        note={<>Newest first. Open someone to see each thing they did. Times are New York. {failedNote}</>}
        sheet={{ head: ["Person", "Joined", "Got to", "Stopped", "Problem", "Last did something"], rows: news.map((r) => [r.person?.name || r.person?.email || r.id, new Date(r.joinedAt).toISOString(), r.stage ? STAGE_NAME[r.stage] : "Not recorded", r.skippedAt ? SKIPPED[r.skippedAt] : "", r.problem ?? "", r.lastAt ? new Date(r.lastAt).toISOString() : ""]) }}
      >
        {first === undefined ? <div className="flex justify-center py-10" role="status" aria-label="Loading"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div> : (
          <JkTable
            rows={news} rowKey={(r) => r.id} onRow={(r) => set({ person: r.id }, true)} limit={12} empty="Nobody joined in this range."
            columns={[
              { head: "Person", cell: (r) => <span className="block max-w-[200px]"><span className="block truncate font-medium text-foreground">{r.person?.name || r.person?.email || name("userId", r.id)}</span><span className="block whitespace-nowrap text-[12px] text-muted-foreground">{moment(r.joinedAt)}</span></span> },
              { head: "Got to", cell: (r) => r.stage ? <span className="block min-w-[130px]"><span className="flex items-center gap-2.5 text-foreground"><Reached n={STAGES.indexOf(r.stage)} />{STAGE_NAME[r.stage]}</span>{r.skippedAt && <span className="mt-0.5 block text-[12px] text-muted-foreground">{SKIPPED[r.skippedAt]}</span>}{r.problem && <span className="mt-0.5 block text-[12px] text-destructive md:hidden">{r.problem}</span>}</span> : <span className="text-muted-foreground">Joined before steps were recorded</span> },
              { head: "What went wrong", hide: "md", cell: (r) => r.problem ? <span className="block max-w-[360px] text-destructive">{r.problem}</span> : <span className="text-muted-foreground">{r.stage ? "Nothing" : ""}</span> },
              { head: "Last did something", num: true, hide: "sm", cell: (r) => (r.lastAt ? moment(r.lastAt) : "") },
            ]}
          />
        )}
      </JkPanel>
      <div className="grid border-b border-border xl:grid-cols-[7fr_5fr]">
        <JkPanel i={0} title={`${count(joined.length, "new account")}`} note={`${whole(people.length)} in total.`} sheet={{ head: ["", ...signups.map((s) => s.name)], rows: full.map((f, i) => [f, ...signups.map((s) => s.values[i])]) }} file="new-accounts">
          <JkStack label="New accounts over time" labels={buckets.map((b) => (grain === "month" ? bucketTitle(b, grain).slice(0, 3) : dayTitle(b)))} full={full} series={signups} height={330} format={whole} axis={(n) => (Number.isInteger(n) ? String(n) : "")} />
          <Legend className="mt-4" items={signups} />
        </JkPanel>
        <JkPanel i={1} title="How far new people got" note={!logged.length ? "Of everyone who joined in this range." : logged.length < joined.length ? `Of the ${whole(logged.length)} who joined since setup steps were recorded. ${whole(joined.length - logged.length)} joined before that.` : "Of everyone who joined in this range."} className="border-t border-border xl:border-l xl:border-t-0">
          <JkRank empty="Nobody joined in this range." format={whole} rows={steps[0].n ? steps.map((s, i) => ({ key: s.name, name: s.name, value: s.n, color: s.name === "Paid" ? "var(--plan)" : "var(--series-1)", detail: i ? `${pct(s.n / steps[0].n)} of new accounts` : undefined })) : []} />
        </JkPanel>
      </div>
      <Reminders />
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

/** Reminder emails: who is next, what went out and who came back (convex/reminders.ts). */
function Reminders() {
  const { people, name, set } = useAdmin();
  const got = useQuery(api.reminders.overview, {});
  if (!got) return null;
  const who = (id: string) => { const p = people.find((x) => x.id === id); return p?.name || p?.email || name("userId", id); };
  const title = (k: string) => REMINDER_NAME[k as Reminder] ?? k;
  const back = got.sent.filter((s) => s.cameBackAt).length;
  const rows = [
    ...got.next.map((n) => ({ key: `n${n.id}`, id: n.id, kind: n.kind as string, at: null as number | null, state: `Away since ${dayTitle(dayOf(n.lastSeenAt))}`, good: false })),
    ...got.sent.map((s) => ({ key: `s${s.id}${s.at}`, id: s.id, kind: s.kind, at: s.at as number | null, state: s.cameBackAt ? `Came back ${dayTitle(dayOf(s.cameBackAt))}` : "Not back yet", good: !!s.cameBackAt })),
  ];
  const status = !got.on ? "Reminders are off, so nothing is being sent. The people below would get one if they were on." : !got.hasAddress ? "Nothing is being sent: a postal address is needed first." : "They go out once a day, around 10 AM.";
  return (
    <JkPanel
      i={2} title="Reminder emails" file="reminders" className="border-b border-border"
      note={<>{status} {got.sent.length > 0 && <>{whole(back)} of {whole(got.sent.length)} came back after one. </>}{got.off > 0 && <>{count(got.off, "person", "people")} turned them off.</>}</>}
      sheet={{ head: ["Person", "Email", "Sent", "After"], rows: rows.map((r) => [who(r.id), title(r.kind), r.at ? new Date(r.at).toISOString() : "", r.state]) }}
    >
      <JkTable
        rows={rows} rowKey={(r) => r.key} onRow={(r) => set({ person: r.id }, true)} limit={12} empty="Nobody is due one."
        columns={[
          { head: "Person", cell: (r) => <span className="block max-w-[200px] truncate font-medium text-foreground">{who(r.id)}</span> },
          { head: "Email", cell: (r) => title(r.kind) },
          { head: "Sent", num: true, cell: (r) => (r.at ? moment(r.at) : <span className="text-muted-foreground">{got.on && got.hasAddress ? "Next" : "Waiting"}</span>) },
          { head: "After", num: true, hide: "sm", cell: (r) => <span className={r.good ? "text-ok" : "text-muted-foreground"}>{r.state}</span> },
        ]}
      />
    </JkPanel>
  );
}

/** Five marks, filled up to the stage reached. The words beside it say which. */
function Reached({ n }: { n: number }) {
  return <span aria-hidden className="hidden shrink-0 gap-[3px] sm:flex">{STAGES.map((s, i) => <span key={s} className={cn("h-3 w-[3px] rounded-full", i <= n ? "bg-brand" : "bg-track")} />)}</span>;
}

/** Everything one person did, newest first. */
function WhatTheyDid({ got }: { got: NonNullable<ReturnType<typeof useQuery<typeof api.admin.person>>> }) {
  const { name, set } = useAdmin();
  const [open, setOpen] = useState(false);
  const days = useMemo(() => timelineOf(got.events, got.aiCalls, { trigger: (t) => name("trigger", t), surface: (s) => name("surface", s) }), [got, name]);
  const total = days.reduce((a, d) => a + d.lines.length, 0);
  const shown = open ? days : days.reduce<typeof days>((a, d) => { const left = 14 - a.reduce((n, x) => n + x.lines.length, 0); return left > 0 ? [...a, { ...d, lines: d.lines.slice(0, left) }] : a; }, []);
  return (
    <section className="border-b border-border px-6 py-6">
      <h3 className="text-[15px] font-medium text-foreground">What they did</h3>
      {!total ? <p className="mt-3 text-[13.5px] text-muted-foreground">Nothing recorded yet.</p> : shown.map((d) => (
        <div key={d.day} className="mt-5">
          <p className="text-[12px] text-muted-foreground">{dayTitle(d.day, true)}</p>
          <ol className="mt-1">
            {d.lines.map((l) => (
              <li key={l.key} className="grid grid-cols-[72px_1fr] gap-3 border-b border-border py-2.5 text-[13.5px] leading-[18px] last:border-0">
                <span className="tabular-nums text-muted-foreground">{clock.format(l.at)}</span>
                <span className={cn("flex min-w-0 gap-2", l.bad ? "text-destructive" : "text-foreground")}>
                  {l.bad && <TriangleAlert aria-label="Problem" className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />}
                  {l.runId ? <button type="button" className={cn(LINK, "text-left", l.bad && "text-destructive")} onClick={() => set({ person: null, run: l.runId! }, true)}>{l.text}</button> : <span>{l.text}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {!open && total > 14 && <button type="button" className={cn(LINK, "mt-4")} onClick={() => setOpen(true)}>Show all {whole(total)}</button>}
    </section>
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
      <WhatTheyDid got={got} />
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
