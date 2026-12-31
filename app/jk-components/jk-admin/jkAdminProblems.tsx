'use client'

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayStart } from "@/convex/aiUsageModel";
import { emailOutcome } from "@/convex/emailLogModel";
import { addDays, billedPerDay, daysApart, sum } from "@/lib/admin/metrics";
import { count, dayTitle, pct, usd } from "@/lib/admin/names";
import { useAdmin, type ViewId } from "./jkAdminData";

export interface Problem { id: string; tone: "bad" | "warn" | "info"; title: string; body: string; action: string; href?: string; go?: { view: ViewId; params?: Record<string, string> } }

const CREDITS = "https://openrouter.ai/settings/credits";

/** Spend per day over the last 7 full days, or as many of them as were tracked. */
export function useDailyRate() {
  const { recent, today, trackingSince } = useAdmin();
  const days = trackingSince ? Math.min(7, daysApart(trackingSince, today)) : 0;
  return { rate: days > 0 ? sum(recent.filter((r) => r.day < today)).costUsd / days : 0, days };
}

/** Per key: what OpenRouter billed against what the ledger recorded, on the days both have. */
export function useReconciled() {
  const { snapshots, all, range, trackingSince } = useAdmin();
  return [...new Set(snapshots.map((s) => s.keyFp))].map((keyFp) => {
    const billed = [...billedPerDay(snapshots.filter((s) => s.keyFp === keyFp))].filter(([d]) => d >= range.from && d <= range.to && !!trackingSince && d >= trackingSince);
    const days = new Set(billed.map(([d]) => d));
    const tracked = all.filter((r) => r.keyFp === keyFp && days.has(r.day));
    const bill = billed.reduce((a, [, v]) => a + v, 0), seen = sum(tracked).costUsd;
    return { keyFp, billed, bill, seen, gap: bill - seen, days: days.size };
  }).sort((a, b) => b.bill - a.bill);
}

export function useProblems(): Problem[] {
  const { all, recent: lately, provider, look, costs, today, range, truncated } = useAdmin();
  const { rate } = useDailyRate();
  const reconciled = useReconciled();
  const mail = useQuery(api.admin.emails, { from: dayStart(addDays(today, -6)), to: dayStart(addDays(today, 1)) });
  const lost = (mail?.rows ?? []).filter((e) => emailOutcome(e).bad).length;
  const t = sum(all);
  const out: Problem[] = [];
  const p = provider.state === "ready" ? provider.data : null;
  const r = p?.connected ? p.reading : null;
  if (provider.state === "error" || (p?.connected && !r)) out.push({ id: "or", tone: "warn", title: "OpenRouter did not answer", body: "Credit and key totals are missing until it does. The key may have been removed.", action: "Check the key", go: { view: "keys" } });
  if (p && !p.connected) out.push({ id: "nokey", tone: "bad", title: "This server has no OpenRouter key", body: "AI features cannot run without one.", action: "Open API keys", go: { view: "keys" } });
  if (r?.creditsBoughtUsd !== undefined && r.creditsUsedUsd !== undefined) {
    const left = r.creditsBoughtUsd - r.creditsUsedUsd;
    if (left <= 0) out.push({ id: "credit", tone: "bad", title: "OpenRouter is out of credit", body: "Every AI feature returns an error to customers until you top up.", action: "Top up on OpenRouter", href: CREDITS });
    else if (rate > 0 && left / rate < 14) out.push({ id: "credit", tone: "warn", title: `${usd(left)} of OpenRouter credit left`, body: `At ${usd(rate)} a day that lasts about ${count(Math.floor(left / rate), "day")}.`, action: "Top up on OpenRouter", href: CREDITS });
  }
  if (r?.limitUsd !== undefined && r.limitRemainingUsd !== undefined && r.limitRemainingUsd < r.limitUsd * 0.15) out.push({ id: "limit", tone: r.limitRemainingUsd <= 0 ? "bad" : "warn", title: `${usd(Math.max(0, r.limitRemainingUsd))} left before this key hits its limit`, body: `The limit is ${usd(r.limitUsd)}. Calls stop when it is reached.`, action: "See the key", go: { view: "keys" } });
  const recent = sum(lately.filter((x) => x.day >= addDays(today, -1)));
  const failed = recent.errors + recent.timeouts;
  if (failed >= 3 && failed / recent.calls > 0.05) out.push({ id: "fail", tone: failed / recent.calls > 0.25 ? "bad" : "warn", title: `${pct(failed / recent.calls)} of AI calls failed since yesterday`, body: `${count(failed, "call")} out of ${count(recent.calls, "call")}.`, action: "See the failures", go: { view: "calls", params: { outcome: "failed", range: "7d" } } });
  if (lost) out.push({ id: "mail", tone: "warn", title: `${count(lost, "email")} did not reach anyone in the last 7 days`, body: "They failed to send, bounced, or were marked as spam.", action: "See which ones", go: { view: "emails", params: { show: "problem", range: "7d" } } });
  for (const k of reconciled) {
    if (k.gap > 0.25 && k.gap / k.bill > 0.1) out.push({ id: `gap${k.keyFp}`, tone: "warn", title: `${usd(k.gap)} on ${look.keyNames?.[k.keyFp] ?? `key ${k.keyFp.slice(0, 6)}`} did not come from JobKompass`, body: `OpenRouter billed ${usd(k.bill)} and JobKompass made ${usd(k.seen)} of it. Another app is using the same key.`, action: "Compare the numbers", go: { view: "keys" } });
  }
  if (t.rejectedCostUsd > 0.25 && t.rejectedCostUsd / t.costUsd > 0.05) out.push({ id: "waste", tone: "warn", title: `${usd(t.rejectedCostUsd)} paid for answers that could not be used`, body: `${count(t.rejected, "answer")} thrown away and asked for again, ${pct(t.rejectedCostUsd / t.costUsd)} of AI spend.`, action: "See which ones", go: { view: "calls", params: { outcome: "wasted" } } });
  if (r && r.limitUsd === undefined) out.push({ id: "nolimit", tone: "info", title: "The OpenRouter key has no spending limit", body: "If it leaks or something loops, it can use all of your credit. You can set a monthly limit on the key.", action: "Open key settings", href: "https://openrouter.ai/settings/keys" });
  if (t.unpriced > 0) out.push({ id: "unpriced", tone: "info", title: `${count(t.unpriced, "call")} came back without a price`, body: "They are in the call counts but not in the spend.", action: "See spend", go: { view: "spend" } });
  if (!costs.length) out.push({ id: "costs", tone: "info", title: "No running costs added", body: "Hosting, domains and tools are missing, so profit looks higher than it is.", action: "Add them", go: { view: "profit" } });
  if (truncated) out.push({ id: "cut", tone: "info", title: "Some days are missing", body: `The range from ${dayTitle(range.from)} is too long to add up at once.`, action: "Open AI spend", go: { view: "spend" } });
  return out;
}
