/**
 * The pure half of the AI ledger: day and hour buckets, and how one call adds to a day's
 * totals. No Convex imports, so vitest and the browser use the same rules.
 */
import type { AiCallRow } from "../lib/ai/meter";

/** Every "day" on /admin is a day here. */
export const REPORT_TZ = "America/New_York";

/** Plan stored for a call by someone with no account. */
export const VISITOR = "visitor";
/** User id left on a deleted account's daily totals. */
export const DELETED_USER = "deleted";

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

export function dayAndHour(at: number): { day: string; hour: number } {
  const p = Object.fromEntries(parts.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

export const dayOf = (at: number): string => dayAndHour(at).day;

/** The moment a REPORT_TZ day begins, across clock changes. */
export function dayStart(day: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  for (const offset of [4, 5]) {
    const at = utc + offset * 3600000;
    const local = dayAndHour(at);
    if (local.day === day && local.hour === 0) return at;
  }
  return utc + 5 * 3600000;
}

export interface UsageDims {
  userId?: string;
  plan: string;
  surface: string;
  trigger: string;
  step: string;
  model: string;
  keyFp?: string;
  clientKeyId?: string;
}

export interface UsageTotals {
  calls: number;
  runs: number;
  errors: number;
  timeouts: number;
  rejected: number;
  rejectedCostUsd: number;
  unpriced: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  latencyMs: number;
  hourCalls: number[];
  hourCost: number[];
}

export const sigOf = (d: UsageDims): string =>
  [d.userId ?? "", d.plan, d.surface, d.trigger, d.step, d.model, d.keyFp ?? "", d.clientKeyId ?? ""].join("|");

export const emptyTotals = (): UsageTotals => ({
  calls: 0, runs: 0, errors: 0, timeouts: 0, rejected: 0, rejectedCostUsd: 0, unpriced: 0, costUsd: 0,
  inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cachedTokens: 0, latencyMs: 0,
  hourCalls: Array(24).fill(0), hourCost: Array(24).fill(0),
});

type Countable = Pick<AiCallRow, "seq" | "costUsd" | "inputTokens" | "outputTokens" | "reasoningTokens" | "cachedTokens" | "latencyMs"> & { status: string };

/** One call added to a day's totals. */
export function addCall(t: UsageTotals, row: Countable, hour: number): UsageTotals {
  const cost = row.costUsd ?? 0;
  const bump = (a: number[], by: number) => a.map((v, i) => (i === hour ? v + by : v));
  return {
    ...t,
    calls: t.calls + 1,
    runs: t.runs + (row.seq === 1 ? 1 : 0),
    errors: t.errors + (row.status === "error" ? 1 : 0),
    timeouts: t.timeouts + (row.status === "timeout" ? 1 : 0),
    unpriced: t.unpriced + (row.status === "ok" && row.costUsd === undefined ? 1 : 0),
    costUsd: t.costUsd + cost,
    inputTokens: t.inputTokens + (row.inputTokens ?? 0),
    outputTokens: t.outputTokens + (row.outputTokens ?? 0),
    reasoningTokens: t.reasoningTokens + (row.reasoningTokens ?? 0),
    cachedTokens: t.cachedTokens + (row.cachedTokens ?? 0),
    latencyMs: t.latencyMs + row.latencyMs,
    hourCalls: bump(t.hourCalls, 1),
    hourCost: bump(t.hourCost, cost),
  };
}

/** What a deleted account's daily row becomes: same totals, nobody in it. */
export function anonymisedPatch(row: Record<string, unknown>): Record<string, unknown> {
  const dims = { ...(row as unknown as UsageDims), userId: DELETED_USER, clientKeyId: undefined };
  // The row id keeps two deleted accounts' rows apart; later calls never match this sig.
  return { userId: DELETED_USER, clientKeyId: undefined, sig: `${sigOf(dims)}|${String(row._id)}` };
}
