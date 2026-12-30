'use client'

import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { dayStart } from "@/convex/aiUsageModel";
import { cn } from "@/lib/utils";
import { addDays, brokeEvenOn, bucketPnl, cardFee, costOn, customersToBreakEven, daysApart, groupBy, keptPerMonth, mrrAt, running, subPaying, subTrialing, sumPnl, type Cost, type PnlDay } from "@/lib/admin/metrics";
import { bucketTitle, count, dayTitle, pct, planTitle, usd, whole } from "@/lib/admin/names";
import { LIFETIME_PRICE, PREMIUM_MONTHLY, PREMIUM_QUARTERLY } from "../jkPlanData";
import { JkLine, JkNet, JkWaterfall, Legend } from "./jkAdminCharts";
import { useAdmin } from "./jkAdminData";
import { FIGURES, JkDelta, JkFigure, JkPanel, JkTable } from "./jkAdminParts";
import { fallsOf, LINK, TONE } from "./jkAdminOverview";
import { useDailyRate } from "./jkAdminProblems";

const price = (s: string) => Number(s.replace("$", ""));
const FIELD = "h-10 w-full min-w-0 rounded-lg border border-input bg-muted px-3 text-[14px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:text-[16px] dark:[color-scheme:dark]";

export default function JkAdminProfit() {
  const { hasRevenue, days, prevDays, grain, money, subs, costs, all, today, trackingSince, range } = useAdmin();
  const lines = bucketPnl(days, grain);
  const t = sumPnl(days), p = sumPnl(prevDays);
  const other = money.state === "ready" && money.data.connected ? money.data : null;
  const label = (b: PnlDay) => (grain === "month" ? bucketTitle(b.day, grain).slice(0, 3) : dayTitle(b.day));
  const full = lines.map((b) => bucketTitle(b.day, grain));
  const ins = running(lines.map((b) => b.revenue - b.refunds)), outs = running(lines.map((b) => b.fees + b.ai + b.running));
  const crossed = brokeEvenOn(lines);
  const mark = crossed ? lines.findIndex((b) => b.day === crossed) : -1;
  // eslint-disable-next-line react-hooks/purity -- "right now"
  const now = Date.now();
  // The value at the end of each bucket, never later than now.
  const ends = lines.map((b, i) => Math.min(now, dayStart(i + 1 < lines.length ? lines[i + 1].day : addDays(range.to, 1)) - 1));
  const mrr = ends.map((at) => mrrAt(subs, at)), payers = ends.map((at) => subs.filter((s) => subPaying(s, at)).length);
  const trialing = subs.filter((s) => subTrialing(s, now)), ending = subs.filter((s) => subPaying(s, now) && s.cancelsAt);
  const byPlan = groupBy(all, "plan");
  const good = lines.filter((b) => b.net > 0).length;
  const unknown = trackingSince ? Math.max(0, lines.findIndex((b) => b.day >= trackingSince)) : lines.length;
  const period = grain === "day" ? "Day" : grain === "week" ? "Week" : "Month";
  const months = bucketPnl(days, grain === "day" && days.length > 14 ? "week" : grain).reverse();
  const tableGrain = grain === "day" && days.length > 14 ? "week" : grain;

  // Without Stripe there is no profit to show, only the bills.
  if (!hasRevenue) return <div className="max-w-[760px]"><Costs costs={costs} today={today} /></div>;
  return (
    <>
      <div data-enter className={cn(FIGURES, "xl:grid-cols-5")}>
        <JkFigure i={0} label={t.net < 0 ? "Lost" : "Kept"} value={usd(Math.abs(t.net))} sub={<JkDelta now={t.net} before={p.net} goodWhen="up" label="the period before" />} />
        <JkFigure i={1} label="Margin" value={t.revenue > 0 ? pct(t.net / t.revenue) : "None"} sub={<span className="text-muted-foreground">{p.revenue > 0 ? `${pct(p.net / p.revenue)} the period before` : "No revenue the period before"}</span>} />
        <JkFigure i={2} label="Monthly recurring" value={usd(mrr[mrr.length - 1] ?? 0)} spark={mrr} color="var(--plan)" sub={<span className="text-muted-foreground">{count(payers[payers.length - 1] ?? 0, "subscription")} at list price</span>} />
        <JkFigure i={3} label="In trial now" value={whole(trialing.length)} sub={<span className="text-muted-foreground">{usd(trialing.reduce((a, s) => a + s.monthly, 0))} a month if all stay</span>} />
        <JkFigure i={4} label="Set to cancel" value={whole(ending.length)} className="max-md:col-span-2" sub={<span className="text-muted-foreground">{usd(ending.reduce((a, s) => a + s.monthly, 0))} a month leaving</span>} />
      </div>

      <JkPanel
        i={2} className="border-b border-border" title={crossed ? `Broke even on ${bucketTitle(crossed, grain).replace("Week of", "the week of")}` : t.net > 0 ? "In profit from the start of this range" : `${usd(-t.net)} short of breaking even`}
        note="Money in against money out, added up from the first day of the range. Where gold is on top, you are ahead."
        sheet={{ head: [period, "In so far ($)", "Out so far ($)", "Difference ($)"], rows: lines.map((_, i) => [full[i], ins[i], outs[i], ins[i] - outs[i]]) }} file="break-even"
      >
        <JkLine
          label="Money in and money out, added up" height={300} labels={lines.map(label)} full={full}
          series={[{ key: "in", name: "In so far", color: TONE.revenue, values: ins }, { key: "out", name: "Out so far", color: "var(--series-1)", values: outs }]}
          mark={mark >= 0 ? { i: mark, text: "Broke even" } : undefined} unknownBefore={unknown} unknownLabel="AI spend not tracked yet"
          extra={(i) => [{ name: ins[i] < outs[i] ? "Behind by" : "Ahead by", value: usd(Math.abs(ins[i] - outs[i])) }]}
        />
        <Legend className="mt-4" items={[{ name: "In, after refunds", color: TONE.revenue }, { name: "Out: Stripe, AI and running costs", color: "var(--series-1)" }]} />
      </JkPanel>

      <div className="grid border-b border-border xl:grid-cols-[7fr_5fr]">
        <JkPanel i={3} title={`${good} of ${lines.length} ${period.toLowerCase()}s made money`} note={`Kept or lost each ${period.toLowerCase()}.`} sheet={{ head: [period, "Kept ($)"], rows: lines.map((b, i) => [full[i], b.net]) }} file="kept-or-lost">
          <JkNet
            label="Kept or lost per period" labels={lines.map(label)} full={full} values={lines.map((b) => b.net)}
            extra={(i) => [{ name: "Revenue", value: usd(lines[i].revenue), color: TONE.revenue }, ...(lines[i].refunds ? [{ name: "Refunds", value: usd(lines[i].refunds), color: TONE.refunds }] : []), { name: "Stripe fees", value: usd(lines[i].fees), color: TONE.fees }, { name: "AI", value: usd(lines[i].ai), color: TONE.ai }, { name: "Running costs", value: usd(lines[i].running), color: TONE.running }]}
          />
        </JkPanel>
        <JkPanel i={4} title="From paid to kept" className="border-t border-border xl:border-l xl:border-t-0"><JkWaterfall label="Revenue, less each cost" steps={fallsOf(t)} /></JkPanel>
      </div>

      <JkPanel
        i={5} className="border-b border-border" title={`${tableGrain === "day" ? "Day by day" : tableGrain === "week" ? "Week by week" : "Month by month"}`} note="Payments count on the day the card was charged. Lifetime and quarterly payments are not spread out."
        sheet={{ head: [period, "Revenue ($)", "Refunds ($)", "Stripe fees ($)", "AI ($)", "Running costs ($)", "Kept ($)"], rows: months.map((b) => [bucketTitle(b.day, tableGrain), b.revenue, b.refunds, b.fees, b.ai, b.running, b.net]) }} file="profit-and-loss"
      >
        <JkTable
          rows={months} rowKey={(b) => b.day} limit={14} empty="No days in this range." sort={{ col: 0, desc: true }}
          columns={[
            { head: tableGrain === "day" ? "Day" : tableGrain === "week" ? "Week" : "Month", value: (b) => b.day, cell: (b) => <span className="whitespace-nowrap text-foreground">{bucketTitle(b.day, tableGrain)}{(!trackingSince || b.day < trackingSince) && <span className="block text-[12px] text-muted-foreground">AI not {!trackingSince || addDays(b.day, tableGrain === "week" ? 6 : tableGrain === "month" ? 30 : 0) < trackingSince ? "tracked" : "fully tracked"}</span>}</span> },
            { head: "Revenue", num: true, value: (b) => b.revenue, cell: (b) => usd(b.revenue) },
            { head: "Refunds", num: true, hide: "md", value: (b) => b.refunds, cell: (b) => usd(-b.refunds) },
            { head: "Stripe", num: true, hide: "sm", value: (b) => b.fees, cell: (b) => usd(-b.fees) },
            { head: "AI", num: true, value: (b) => b.ai, cell: (b) => usd(-b.ai) },
            { head: "Running", num: true, hide: "sm", value: (b) => b.running, cell: (b) => usd(-b.running) },
            { head: "Kept", num: true, value: (b) => b.net, cell: (b) => <span className={cn("font-medium", b.net < 0 ? "text-destructive" : b.net > 0 ? "text-ok" : "text-muted-foreground")}>{usd(b.net, { sign: true })}</span> },
            { head: "Margin", num: true, hide: "md", value: (b) => (b.revenue ? b.net / b.revenue : -Infinity), cell: (b) => (b.revenue ? pct(b.net / b.revenue) : "") },
          ]}
        />
      </JkPanel>

      <div className="grid border-b border-border xl:grid-cols-2">
        <JkPanel i={6} title="Monthly recurring revenue" note="Subscriptions past their trial, at list price. Discounts are not taken off, and Lifetime is not in here." sheet={{ head: [period, "Monthly recurring ($)", "Subscriptions"], rows: lines.map((_, i) => [full[i], mrr[i], payers[i]]) }} file="monthly-recurring">
          <JkLine label="Monthly recurring revenue" height={230} labels={lines.map(label)} full={full} series={[{ key: "mrr", name: "Monthly recurring", color: TONE.revenue, values: mrr }]} extra={(i) => [{ name: "Subscriptions", value: whole(payers[i]) }]} />
        </JkPanel>
        <JkPanel i={7} title="What each plan leaves you" note="Money from Stripe and AI use by people on that plan, in this range. Running costs are not split." className="border-t border-border xl:border-l xl:border-t-0">
          <PlanTable byPlan={byPlan} />
        </JkPanel>
      </div>

      <div className="grid xl:grid-cols-2">
        <Planner />
        <Costs costs={costs} today={today} />
      </div>
      {other && (other.otherPayments > 0 || other.otherCurrency > 0 || other.truncated) && (
        <p className="border-t border-border px-5 py-5 text-[12.5px] leading-[18px] text-muted-foreground lg:px-8">
          {other.otherPayments > 0 && `${count(other.otherPayments, "payment")} in this Stripe account ${other.otherPayments === 1 ? "was" : "were"} not for a JobKompass plan and ${other.otherPayments === 1 ? "is" : "are"} left out. Stripe's account fees are left out too, because they are shared. `}
          {other.otherCurrency > 0 && `${count(other.otherCurrency, "movement")} in another currency ${other.otherCurrency === 1 ? "is" : "are"} left out. `}
          {other.truncated && "Only the latest 10,000 Stripe records were read."}
        </p>
      )}
    </>
  );
}

function PlanTable({ byPlan }: { byPlan: ReturnType<typeof groupBy> }) {
  const { moneyRows, range, all } = useAdmin();
  const from = dayStart(range.from), to = dayStart(addDays(range.to, 1));
  const paid = moneyRows.filter((m) => m.plan && m.at >= from && m.at < to);
  const plans = [...new Set([...paid.map((m) => m.plan), ...byPlan.map((g) => g.key)])].map((plan) => {
    const mine = paid.filter((m) => m.plan === plan);
    const inn = mine.reduce((a, m) => a + m.gross - m.fee, 0);
    const ai = byPlan.find((g) => g.key === plan)?.totals.costUsd ?? 0;
    const users = new Set(all.filter((r) => r.plan === plan).map((r) => r.userId ?? "")).size;
    return { plan, inn, ai, users, left: inn - ai };
  });
  return (
    <JkTable
      rows={plans} rowKey={(r) => r.plan} empty="No payments or AI use in this range." sort={{ col: 4, desc: true }}
      columns={[
        { head: "Plan", value: (r) => planTitle(r.plan), cell: (r) => <span className="font-medium text-foreground">{planTitle(r.plan)}</span> },
        { head: "Used AI", num: true, hide: "sm", value: (r) => r.users, cell: (r) => (r.plan === "visitor" ? "" : count(r.users, "person", "people")) },
        { head: "In, after fees", num: true, value: (r) => r.inn, cell: (r) => usd(r.inn) },
        { head: "AI", num: true, value: (r) => r.ai, cell: (r) => usd(-r.ai) },
        { head: "Left", num: true, value: (r) => r.left, cell: (r) => <span className={cn("font-medium", r.left < 0 ? "text-destructive" : "text-ok")}>{usd(r.left, { sign: true })}</span> },
      ]}
    />
  );
}

/** What-if: how many customers cover the bills. Starts from the real numbers. */
function Planner() {
  const { costs, today, all, range, trackingSince } = useAdmin();
  const { rate, days: rateDays } = useDailyRate();
  // Only the days that were tracked, or one day of AI use would be spread over a month.
  const tracked = trackingSince ? daysApart(trackingSince > range.from ? trackingSince : range.from, range.to) + 1 : 0;
  const fixed = costs.filter((c) => c.cadence !== "once").reduce((a, c) => a + costOn(c, today) * (c.cadence === "month" ? new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).getUTCDate() : 365.25 / 12), 0);
  const month = 365.25 / 12;
  const premium = all.filter((r) => r.plan.startsWith("premium"));
  const premiumPeople = new Set(premium.map((r) => r.userId)).size;
  const measured = premiumPeople && tracked > 0 ? (premium.reduce((a, r) => a + r.costUsd, 0) / premiumPeople) * (month / tracked) : null;
  const unpaid = rate * month * (all.reduce((a, r) => a + (["free", "visitor"].includes(r.plan) ? r.costUsd : 0), 0) / Math.max(1e-9, all.reduce((a, r) => a + r.costUsd, 0)));
  const [bills, setBills] = useState<string | null>(null);
  const [each, setEach] = useState<string | null>(null);
  const num = (s: string | null, or: number) => { const n = s === null || s.trim() === "" ? or : Number(s); return Number.isFinite(n) && n >= 0 ? n : or; };
  const billNow = num(bills, fixed + unpaid), eachNow = num(each, measured ?? 0);
  const plans = [
    { name: "Premium, monthly", price: price(PREMIUM_MONTHLY.price), months: 1, unit: "a month" },
    { name: "Premium, quarterly", price: price(PREMIUM_QUARTERLY.price), months: 3, unit: "a quarter" },
  ].map((p) => { const kept = keptPerMonth({ price: p.price, months: p.months, aiPerMonth: eachNow }); return { ...p, kept, need: customersToBreakEven(billNow, kept) }; });
  const life = price(LIFETIME_PRICE), lifeKept = life - cardFee(life);
  return (
    <JkPanel i={8} title="Customers you need" note="Change the numbers to try something. They start from your own costs and use.">
      <div className="grid grid-cols-2 gap-4">
        <label className="text-[12.5px] leading-[17px] text-muted-foreground">Bills to cover each month
          <input inputMode="decimal" className={cn(FIELD, "mt-1.5")} value={bills ?? billNow.toFixed(2)} onChange={(e) => setBills(e.target.value)} />
        </label>
        <label className="text-[12.5px] leading-[17px] text-muted-foreground">AI per paying customer
          <input inputMode="decimal" className={cn(FIELD, "mt-1.5")} value={each ?? eachNow.toFixed(2)} onChange={(e) => setEach(e.target.value)} />
        </label>
      </div>
      <p className="mt-2.5 text-[12.5px] leading-[17px] text-muted-foreground">
        {usd(fixed)} in running costs plus {usd(unpaid)} of AI for people who do not pay, at the pace of the last {count(Math.max(1, rateDays), "day")}. {measured === null ? "No Premium customer has used AI in this range, so their AI cost starts at $0." : `Premium customers averaged ${usd(measured)} a month each.`}
        {(bills !== null || each !== null) && <> <button type="button" className={cn(LINK, "text-[12.5px]")} onClick={() => { setBills(null); setEach(null); }}>Use my numbers</button></>}
      </p>
      <ul className="mt-6 flex flex-col divide-y divide-border">
        {plans.map((p) => (
          <li key={p.name} className="flex items-end justify-between gap-4 py-4 first:pt-0">
            <span className="min-w-0"><span className="block text-[14px] font-medium text-foreground">{p.name}</span><span className="mt-0.5 block text-[12.5px] leading-[17px] text-muted-foreground">${p.price} {p.unit}, {p.kept < 0 ? `loses ${usd(-p.kept)}` : `leaves ${usd(p.kept)}`} a month each</span></span>
            <span className="shrink-0 text-right"><span className="text-[34px] font-medium leading-none tracking-[-0.03em] text-foreground">{p.need === null ? "Never" : whole(p.need)}</span><span className="mt-1 block text-[12px] text-muted-foreground">{p.need === null ? "each one loses money" : p.need === 1 ? "customer" : "customers"}</span></span>
          </li>
        ))}
        <li className="py-4 text-[13px] leading-[18px] text-muted-foreground">One Lifetime sale leaves {usd(lifeKept)} once{eachNow > 0 ? `, which pays for ${whole(lifeKept / eachNow)} months of that customer's AI` : ""}. Card fees here use Stripe&apos;s standard 2.9% + 30¢.</li>
      </ul>
    </JkPanel>
  );
}

const CADENCE = { month: "a month", year: "a year", once: "once" } as const;
type CostRow = Cost & { _id: Id<"adminCosts"> };

function Costs({ costs, today }: { costs: CostRow[]; today: string }) {
  const save = useMutation(api.admin.saveCost), remove = useMutation(api.admin.removeCost);
  const blank = { name: "", amount: "", cadence: "month" as Cost["cadence"], startDay: today, endDay: "" };
  const [form, setForm] = useState<(typeof blank & { id?: Id<"adminCosts"> }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const attempt = async (fn: () => Promise<unknown>, done: () => void) => {
    setBusy(true); setError("");
    try { await fn(); done(); } catch (e) { setError(e instanceof ConvexError ? String(e.data) : "That did not save. Try again."); }
    setBusy(false);
  };
  return (
    <JkPanel i={9} title="Running costs" note="Everything Stripe and OpenRouter do not know about. Monthly and yearly bills are spread evenly over their days." className="border-t border-border xl:border-l xl:border-t-0"
      right={!form && <button type="button" className={LINK} onClick={() => { setError(""); setForm(blank); }}>Add a cost</button>}>
      {form && (
        <form className="mb-6 grid grid-cols-2 gap-3.5 rounded-2xl bg-muted/60 p-4 text-[12.5px] text-muted-foreground" onSubmit={(e) => { e.preventDefault(); attempt(() => save({ ...(form.id ? { id: form.id } : {}), name: form.name, amountUsd: Number(form.amount.replace(/[$,]/g, "")), cadence: form.cadence, startDay: form.startDay, ...(form.endDay && form.cadence !== "once" ? { endDay: form.endDay } : {}) }), () => setForm(null)); }}>
          <label className="col-span-2">What it is<input autoFocus required maxLength={80} placeholder="Vercel" className={cn(FIELD, "mt-1.5 bg-card")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Amount in dollars<input required inputMode="decimal" placeholder="20" className={cn(FIELD, "mt-1.5 bg-card")} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
          <label>How often<select className={cn(FIELD, "mt-1.5 bg-card")} value={form.cadence} onChange={(e) => setForm({ ...form, cadence: e.target.value as Cost["cadence"] })}><option value="month">Every month</option><option value="year">Every year</option><option value="once">One time</option></select></label>
          <label>{form.cadence === "once" ? "Paid on" : "Started"}<input required type="date" className={cn(FIELD, "mt-1.5 bg-card")} value={form.startDay} onChange={(e) => setForm({ ...form, startDay: e.target.value })} /></label>
          {form.cadence !== "once" && <label>Ended, if it has<input type="date" className={cn(FIELD, "mt-1.5 bg-card")} value={form.endDay} onChange={(e) => setForm({ ...form, endDay: e.target.value })} /></label>}
          <div className="col-span-2 flex items-center gap-2"><Button type="submit" size="sm" disabled={busy}>Save</Button><Button type="button" size="sm" variant="ghost" onClick={() => setForm(null)}>Cancel</Button></div>
        </form>
      )}
      {error && <p role="alert" className="mb-4 text-[13px] text-destructive">{error}</p>}
      {!costs.length && !form && <p className="text-[13.5px] leading-[19px] text-muted-foreground">Nothing added yet. Hosting, the domain and email sending are good ones to start with.</p>}
      <ul className="divide-y divide-border">
        {[...costs].sort((a, b) => b.amountUsd - a.amountUsd).map((c) => (
          <li key={c._id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3.5 first:pt-0">
            <span className="min-w-0"><span className="block break-words text-[14px] font-medium text-foreground">{c.name}</span><span className="text-[12.5px] text-muted-foreground">{c.cadence === "once" ? dayTitle(c.startDay, true) : `Since ${dayTitle(c.startDay, true)}${c.endDay ? `, ended ${dayTitle(c.endDay, true)}` : ""}`}</span></span>
            <span className="flex items-baseline gap-4 text-[14px] tabular-nums text-foreground">{usd(c.amountUsd)} {CADENCE[c.cadence]}
              {sure === c._id ? (
                <><button type="button" disabled={busy} className={cn(LINK, "text-destructive")} onClick={() => attempt(() => remove({ id: c._id }), () => setSure(null))}>Delete it</button><button type="button" className={LINK} onClick={() => setSure(null)}>Keep</button></>
              ) : (
                <><button type="button" className={LINK} aria-label={`Edit ${c.name}`} onClick={() => { setError(""); setForm({ id: c._id, name: c.name, amount: String(c.amountUsd), cadence: c.cadence, startDay: c.startDay, endDay: c.endDay ?? "" }); }}>Edit</button><button type="button" className={cn(LINK, "text-muted-foreground")} aria-label={`Remove ${c.name}`} onClick={() => setSure(c._id)}>Remove</button></>
              )}
            </span>
          </li>
        ))}
      </ul>
    </JkPanel>
  );
}
