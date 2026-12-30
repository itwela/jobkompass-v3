import { OPENROUTER_BASE_URL } from "./openrouter";

/** What OpenRouter says about one key, in USD. Never holds the key. */
export interface KeyReading {
  usageUsd: number;
  usageTodayUsd?: number;
  usageWeekUsd?: number;
  usageMonthUsd?: number;
  limitUsd?: number;
  limitRemainingUsd?: number;
  limitReset?: string;
  creditsBoughtUsd?: number;
  creditsUsedUsd?: number;
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * The key's own totals and the account's credits. Null when OpenRouter does not answer or
 * refuses the key. Credits are left out when only that request fails.
 */
export async function fetchKeyReading(key: string): Promise<KeyReading | null> {
  const get = (path: string) =>
    fetch(`${OPENROUTER_BASE_URL}${path}`, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  const [k, c] = await Promise.all([get("/key"), get("/credits")]);
  const usageUsd = num(k?.data?.usage);
  if (usageUsd === undefined) return null;
  const d = k.data;
  return {
    usageUsd,
    usageTodayUsd: num(d.usage_daily),
    usageWeekUsd: num(d.usage_weekly),
    usageMonthUsd: num(d.usage_monthly),
    limitUsd: num(d.limit),
    limitRemainingUsd: num(d.limit_remaining),
    limitReset: typeof d.limit_reset === "string" ? d.limit_reset : undefined,
    creditsBoughtUsd: num(c?.data?.total_credits),
    creditsUsedUsd: num(c?.data?.total_usage),
  };
}
