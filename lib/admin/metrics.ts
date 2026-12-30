/**
 * The arithmetic behind /admin. Pure: rows in, numbers out. Money is USD, days are
 * YYYY-MM-DD in REPORT_TZ, and nothing here fills a gap with a guess.
 */
import { addCall, emptyTotals, type UsageDims, type UsageTotals } from "../../convex/aiUsageModel";
import type { MoneyRow, SubRow } from "./money";

export type DailyRow = UsageDims & UsageTotals & { day: string };
export type Dim = "surface" | "trigger" | "step" | "model" | "plan" | "userId" | "keyFp" | "clientKeyId";
export type Filters = Partial<Record<Dim, string[]>>;
export type Grain = "day" | "week" | "month";

/* ── Days ─────────────────────────────────────────────────────────────── */

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const MS_DAY = 86400000;
export const addDays = (day: string, n: number) => new Date(utc(day) + n * MS_DAY).toISOString().slice(0, 10);
export const daysApart = (from: string, to: string) => Math.round((utc(to) - utc(from)) / MS_DAY);
export const weekday = (day: string) => new Date(utc(day)).getUTCDay();

export function eachDay(from: string, to: string): string[] {
  const n = daysApart(from, to);
  return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
}

export type RangeId = "today" | "7d" | "30d" | "90d" | "month" | "year" | "all" | "custom";

/** Nothing here is older. Keeps a half-typed year (0002) from asking for the year 2. */
export const FIRST_DAY = "2020-01-01";

export function rangeOf(id: RangeId, today: string, first: string, custom?: { from?: string; to?: string }): { from: string; to: string } {
  const from = {
    today, "7d": addDays(today, -6), "30d": addDays(today, -29), "90d": addDays(today, -89),
    month: `${today.slice(0, 7)}-01`, year: `${today.slice(0, 4)}-01-01`, all: first < today ? first : today,
    custom: custom?.from ?? addDays(today, -29),
  }[id];
  const to = id === "custom" && custom?.to ? custom.to : today;
  const clamp = (d: string) => (d < FIRST_DAY ? FIRST_DAY : d > today ? today : d);
  const [a, b] = [clamp(from), clamp(to)];
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

/** "2026-11" for each calendar month the days touch. */
export const monthsOf = (from: string, to: string) => bucketsBetween(from, to, "month").map((d) => d.slice(0, 7));

/** The same number of days, just before. */
export function previousRange(r: { from: string; to: string }) {
  const n = daysApart(r.from, r.to) + 1;
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
}

export const grainFor = (from: string, to: string): Grain => {
  const n = daysApart(from, to) + 1;
  return n <= 62 ? "day" : n <= 370 ? "week" : "month";
};

/** The first day of the bucket a day falls in. Weeks start on Monday. */
export const bucketOf = (day: string, grain: Grain) =>
  grain === "day" ? day : grain === "month" ? `${day.slice(0, 7)}-01` : addDays(day, -((weekday(day) + 6) % 7));

export function bucketsBetween(from: string, to: string, grain: Grain): string[] {
  return [...new Set(eachDay(from, to).map((d) => bucketOf(d, grain)))];
}

/* ── AI spend ─────────────────────────────────────────────────────────── */

export const inRange = (day: string, r: { from: string; to: string }) => day >= r.from && day <= r.to;

export const keyOf = (r: UsageDims, dim: Dim) => r[dim] ?? "";

export function applyFilters(rows: DailyRow[], f: Filters): DailyRow[] {
  const active = Object.entries(f).filter(([, v]) => v?.length) as [Dim, string[]][];
  return active.length ? rows.filter((r) => active.every(([dim, allowed]) => allowed.includes(keyOf(r, dim)))) : rows;
}

const NUMERIC = ["calls", "runs", "errors", "timeouts", "rejected", "rejectedCostUsd", "unpriced", "costUsd", "inputTokens", "outputTokens", "reasoningTokens", "cachedTokens", "latencyMs"] as const;

export function sum(rows: Iterable<UsageTotals>): UsageTotals {
  const t = emptyTotals();
  for (const r of rows) {
    for (const k of NUMERIC) t[k] += r[k];
    for (let h = 0; h < 24; h++) { t.hourCalls[h] += r.hourCalls[h] ?? 0; t.hourCost[h] += r.hourCost[h] ?? 0; }
  }
  return t;
}

export interface Group { key: string; totals: UsageTotals }

/** Totals per value of a dimension, most expensive first. */
export function groupBy(rows: DailyRow[], dim: Dim): Group[] {
  const map = new Map<string, DailyRow[]>();
  for (const r of rows) {
    const k = keyOf(r, dim);
    const list = map.get(k);
    if (list) list.push(r); else map.set(k, [r]);
  }
  return [...map].map(([key, list]) => ({ key, totals: sum(list) })).sort((a, b) => b.totals.costUsd - a.totals.costUsd || b.totals.calls - a.totals.calls || a.key.localeCompare(b.key));
}

export const OTHER = "__other";

/** Cost per bucket, split by a dimension. Values past `top` fold into OTHER, so colours never repeat. */
export function stackBy(rows: DailyRow[], dim: Dim, buckets: string[], grain: Grain, top = 5, value: "costUsd" | "calls" = "costUsd") {
  const ranked = groupBy(rows, dim).sort((a, b) => b.totals[value] - a.totals[value]).map((g) => g.key);
  const keep = ranked.length > top ? ranked.slice(0, top) : ranked;
  const keys = ranked.length > top ? [...keep, OTHER] : keep;
  const at = new Map(buckets.map((b, i) => [b, i]));
  const values = keys.map(() => buckets.map(() => 0));
  for (const r of rows) {
    const b = at.get(bucketOf(r.day, grain));
    if (b === undefined) continue;
    const k = keep.indexOf(keyOf(r, dim));
    values[k === -1 ? keys.length - 1 : k][b] += r[value];
  }
  return { keys, values };
}

/** 7 rows (Sunday first) of 24 hours. */
export function heat(rows: DailyRow[], value: "cost" | "calls"): number[][] {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const r of rows) {
    const line = grid[weekday(r.day)];
    const src = value === "cost" ? r.hourCost : r.hourCalls;
    for (let h = 0; h < 24; h++) line[h] += src[h] ?? 0;
  }
  return grid;
}

export interface FlowNode { id: string; col: number; key: string; value: number }
export interface FlowLink { from: string; to: string; value: number }

/** Money moving through dimensions, e.g. surface > trigger > model. */
export function flow(rows: DailyRow[], dims: Dim[], top = 6): { nodes: FlowNode[]; links: FlowLink[]; total: number } {
  const keep = dims.map((d) => new Set(groupBy(rows, d).slice(0, top).map((g) => g.key)));
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  let total = 0;
  for (const r of rows) {
    if (r.costUsd <= 0) continue;
    total += r.costUsd;
    const ids = dims.map((d, col) => {
      const raw = keyOf(r, d);
      const key = keep[col].has(raw) ? raw : OTHER;
      const id = `${col}:${key}`;
      const n = nodes.get(id) ?? { id, col, key, value: 0 };
      n.value += r.costUsd;
      nodes.set(id, n);
      return id;
    });
    for (let i = 1; i < ids.length; i++) {
      const id = `${ids[i - 1]}>${ids[i]}`;
      const l = links.get(id) ?? { from: ids[i - 1], to: ids[i], value: 0 };
      l.value += r.costUsd;
      links.set(id, l);
    }
  }
  const order = (a: FlowNode, b: FlowNode) => a.col - b.col || Number(a.key === OTHER) - Number(b.key === OTHER) || b.value - a.value;
  return { nodes: [...nodes.values()].sort(order), links: [...links.values()], total };
}

/* ── Profit ───────────────────────────────────────────────────────────── */

export interface Cost { name: string; amountUsd: number; cadence: "month" | "year" | "once"; startDay: string; endDay?: string }

const daysInMonth = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
const daysInYear = (day: string) => { const y = Number(day.slice(0, 4)); return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365; };

/** What one running cost came to on one day. A monthly bill is spread evenly over its month. */
export function costOn(c: Cost, day: string): number {
  if (c.cadence === "once") return c.startDay === day ? c.amountUsd : 0;
  if (day < c.startDay || (c.endDay && day > c.endDay)) return 0;
  return c.amountUsd / (c.cadence === "month" ? daysInMonth(day) : daysInYear(day));
}

export interface PnlDay {
  day: string;
  revenue: number;
  /** Refunds and chargebacks, as a positive amount given back. */
  refunds: number;
  fees: number;
  ai: number;
  running: number;
  net: number;
}

export type PnlLine = Omit<PnlDay, "day">;
export const emptyLine = (): PnlLine => ({ revenue: 0, refunds: 0, fees: 0, ai: 0, running: 0, net: 0 });

/** Profit per day, on the day the money moved. */
export function pnl(days: string[], money: MoneyRow[], usage: DailyRow[], costs: Cost[], dayOf: (at: number) => string): PnlDay[] {
  const out = new Map(days.map((day) => [day, { day, ...emptyLine() }]));
  for (const m of money) {
    const d = out.get(dayOf(m.at));
    if (!d) continue;
    if (m.kind === "payment") d.revenue += m.gross;
    else if (m.kind !== "fee") d.refunds -= m.gross;
    d.fees += m.fee;
  }
  for (const r of usage) { const d = out.get(r.day); if (d) d.ai += r.costUsd; }
  for (const d of out.values()) {
    d.running = costs.reduce((a, c) => a + costOn(c, d.day), 0);
    d.net = d.revenue - d.refunds - d.fees - d.ai - d.running;
  }
  return [...out.values()];
}

export function sumPnl(rows: PnlLine[]): PnlLine {
  return rows.reduce((a, r) => ({
    revenue: a.revenue + r.revenue, refunds: a.refunds + r.refunds, fees: a.fees + r.fees,
    ai: a.ai + r.ai, running: a.running + r.running, net: a.net + r.net,
  }), emptyLine());
}

export function bucketPnl(rows: PnlDay[], grain: Grain): PnlDay[] {
  const map = new Map<string, PnlDay[]>();
  for (const r of rows) { const b = bucketOf(r.day, grain); const l = map.get(b); if (l) l.push(r); else map.set(b, [r]); }
  return [...map].map(([day, list]) => ({ day, ...sumPnl(list) }));
}

export const running = (values: number[]): number[] => { let t = 0; return values.map((v) => (t += v)); };

/** The day the running total last went above zero and stayed there. Null when it is not above zero now. */
export function brokeEvenOn(rows: PnlDay[]): string | null {
  const totals = running(rows.map((r) => r.net));
  if (!totals.length || totals[totals.length - 1] <= 0) return null;
  let i = totals.length - 1;
  while (i > 0 && totals[i - 1] > 0) i--;
  // Never below zero in this range: there was no crossing to date.
  return i === 0 ? null : rows[i].day;
}

/** Stripe's standard US card price, used only for "what if" sums. Real fees come from Stripe. */
export const cardFee = (amount: number) => (amount > 0 ? amount * 0.029 + 0.3 : 0);

export interface PlanMath { price: number; months: number; aiPerMonth: number }

/** What one customer on a plan leaves per month after the card fee and their AI. */
export const keptPerMonth = (p: PlanMath) => (p.price - cardFee(p.price)) / p.months - p.aiPerMonth;

/** Customers needed to cover a monthly bill. Null when each one loses money. */
export function customersToBreakEven(monthlyBill: number, kept: number): number | null {
  if (monthlyBill <= 0) return 0;
  return kept > 0 ? Math.ceil(monthlyBill / kept - 1e-9) : null;
}

/** Change against the period before, as a fraction. Null when there is nothing to compare with. */
export const change = (now: number, before: number): number | null => (before === 0 ? null : (now - before) / Math.abs(before));

export { addCall, emptyTotals };

/* ── Subscriptions and people ─────────────────────────────────────────── */

type Sub = Pick<SubRow, "status" | "monthly" | "startedAt" | "trialEndsAt" | "endedAt">;

const NOT_LIVE = ["incomplete", "incomplete_expired", "trialing", "unpaid", "paused"];

/**
 * Leaves out subscriptions that never took a payment: a trial whose first charge failed sits
 * at past_due (then canceled) without a dollar ever arriving.
 */
export function subsThatPaid(subs: SubRow[], money: MoneyRow[]): SubRow[] {
  return subs.filter((s) => !["past_due", "canceled"].includes(s.status) || money.some((m) => m.kind === "payment" && m.gross > 0 && m.customerId === s.customerId && m.plan === s.plan && m.at >= s.startedAt));
}

/** Paying at a moment: past the trial and not ended. Give it subsThatPaid. */
export const subPaying = (s: Sub, at: number) =>
  !NOT_LIVE.includes(s.status) && Math.max(s.startedAt, s.trialEndsAt ?? 0) <= at && (s.endedAt === null || s.endedAt > at);
export const subTrialing = (s: Sub, at: number) => s.startedAt <= at && (s.trialEndsAt ?? 0) > at && (s.endedAt === null || s.endedAt > at);

/** Monthly recurring revenue at a moment, at list price. */
export const mrrAt = (subs: Sub[], at: number) => subs.reduce((a, s) => a + (subPaying(s, at) ? s.monthly : 0), 0);

export interface Paid { paid: number; fees: number; payments: number }

/** What each Stripe customer paid, less refunds, and what Stripe kept of it. */
export function paidByCustomer(money: MoneyRow[]): Map<string, Paid> {
  const out = new Map<string, Paid>();
  for (const m of money) {
    if (!m.customerId) continue;
    const p = out.get(m.customerId) ?? { paid: 0, fees: 0, payments: 0 };
    p.paid += m.gross; p.fees += m.fee; if (m.kind === "payment") p.payments++;
    out.set(m.customerId, p);
  }
  return out;
}

export interface KeyDay { keyFp: string; day: string; firstUsageUsd: number; usageUsd: number }

/**
 * What OpenRouter says a key spent per day. Its counter is a lifetime total, so a day is this
 * day's last reading minus the reading before it. A day after a gap in readings holds the
 * spend of the gap too; the first day ever read counts only from its first reading.
 */
export function billedPerDay(snaps: KeyDay[]): Map<string, number> {
  const out = new Map<string, number>();
  let last: number | null = null;
  for (const s of [...snaps].sort((a, b) => a.day.localeCompare(b.day))) {
    out.set(s.day, Math.max(0, s.usageUsd - (last ?? s.firstUsageUsd)));
    last = s.usageUsd;
  }
  return out;
}
