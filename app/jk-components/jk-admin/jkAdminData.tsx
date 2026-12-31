'use client'

/** Everything the /admin views share: the state in the address bar, the data, names and colours. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueries, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { dayOf } from "@/convex/aiUsageModel";
import { addDays, applyFilters, eachDay, grainFor, groupBy, inRange, monthsOf, OTHER, pnl, previousRange, rangeOf, subsThatPaid, type DailyRow, type Dim, type Filters, type Grain, type PnlDay, type RangeId } from "@/lib/admin/metrics";
import type { Money, MoneyRow, SubRow } from "@/lib/admin/money";
import type { KeyReading } from "@/lib/ai/keyReading";
import { nameOf, type Lookup } from "@/lib/admin/names";

export type ViewId = "overview" | "spend" | "profit" | "people" | "emails" | "keys" | "calls";
export const VIEWS: { id: ViewId; label: string; tick: string }[] = [
  { id: "overview", label: "Overview", tick: "var(--bar-1)" },
  { id: "spend", label: "AI spend", tick: "var(--bar-3)" },
  { id: "profit", label: "Profit", tick: "var(--bar-2)" },
  { id: "people", label: "People", tick: "var(--bar-1)" },
  { id: "emails", label: "Emails", tick: "var(--bar-2)" },
  { id: "keys", label: "API keys", tick: "var(--bar-3)" },
  { id: "calls", label: "Every call", tick: "var(--bar-2)" },
];
export const FILTER_DIMS: Dim[] = ["trigger", "surface", "model", "plan", "userId", "step", "keyFp", "clientKeyId"];
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];
const REST = "var(--series-other)";
/** Fixed colours where the list is short and known, so blue is always the web app. */
const FIXED: Partial<Record<Dim, Record<string, string>>> = {
  surface: { web: SERIES[0], extension: SERIES[1], cli: SERIES[2], free: SERIES[3] },
};

type Remote<T> = { state: "loading" } | { state: "error" } | { state: "ready"; data: T };
type MoneyReply = { connected: false } | ({ connected: true } & Money);
type ProviderReply = { connected: false } | { connected: true; keyFp?: string; reading: KeyReading | null };

function useRemote<T>(url: string): [Remote<T>, () => void] {
  const [r, setR] = useState<Remote<T>>({ state: "loading" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" })
      .then((x) => (x.ok ? x.json() : Promise.reject(new Error(String(x.status)))))
      .then((data) => live && setR({ state: "ready", data }), () => live && setR({ state: "error" }));
    return () => { live = false; };
  }, [url, n]);
  return [r, useCallback(() => { setR({ state: "loading" }); setN((v) => v + 1); }, [])];
}

type UsagePage = FunctionReturnType<typeof api.admin.usage>;

/** Daily totals for some calendar months. One query each, so a new call only refetches this month. */
function useMonths(months: string[]): { rows: DailyRow[]; truncated: boolean } | undefined {
  const id = months.join();
  const queries = useMemo(() => Object.fromEntries(id.split(",").filter(Boolean).map((m) => [m, { query: api.admin.usage, args: { from: `${m}-01`, to: `${m}-31` } }])), [id]);
  const got = useQueries(queries) as Record<string, UsagePage | undefined | Error>;
  return useMemo(() => {
    const pages = Object.values(got);
    for (const p of pages) if (p instanceof Error) throw p;
    if (pages.some((p) => p === undefined)) return undefined;
    return { rows: pages.flatMap((p) => (p as UsagePage).rows as DailyRow[]), truncated: pages.some((p) => (p as UsagePage).truncated) };
  }, [got]);
}

/** Keeps the last answer on screen while a new range loads. */
function useKept<T>(value: T | undefined): { value: T | undefined; stale: boolean } {
  const last = useRef<T | undefined>(undefined);
  useEffect(() => { if (value !== undefined) last.current = value; }, [value]);
  // eslint-disable-next-line react-hooks/refs -- showing the previous answer is the point
  return { value: value ?? last.current, stale: value === undefined };
}

export type Person = FunctionReturnType<typeof api.admin.people>["rows"][number];

interface AdminState {
  view: ViewId; rangeId: RangeId; range: { from: string; to: string }; prev: { from: string; to: string }; grain: Grain; filters: Filters; param: (k: string) => string | null;
  set: (patch: Record<string, string | null>, push?: boolean) => void;
  setFilter: (dim: Dim, values: string[]) => void;
}
interface AdminData extends AdminState {
  today: string;
  loading: boolean; stale: boolean; truncated: boolean;
  trackingSince: string | null;
  /** Usage in range, before and after the filters. */
  all: DailyRow[]; rows: DailyRow[]; prevAll: DailyRow[]; prevRows: DailyRow[];
  /** hasRevenue is false when Stripe could not be read: then there is no profit to state, only costs. */
  hasRevenue: boolean; money: Remote<MoneyReply>; moneyRows: MoneyRow[]; reloadMoney: () => void;
  provider: Remote<ProviderReply>; reloadProvider: () => void;
  /** Subscriptions that have paid at least once, or are active or in trial. */
  subs: SubRow[];
  /** The last 7 full days and today, whatever range is picked. */
  recent: DailyRow[];
  costs: FunctionReturnType<typeof api.admin.costs>;
  people: Person[]; look: Lookup;
  customerKeys: FunctionReturnType<typeof api.admin.customerKeys>;
  snapshots: FunctionReturnType<typeof api.admin.providerKeys>["snapshots"];
  days: PnlDay[]; prevDays: PnlDay[];
  name: (dim: Dim, key: string) => string;
  color: (dim: Dim, key: string) => string;
}

const Ctx = createContext<AdminData | null>(null);
export const useAdmin = () => { const v = useContext(Ctx); if (!v) throw new Error("useAdmin outside JkAdminData"); return v; };

const RANGES: RangeId[] = ["today", "7d", "30d", "90d", "month", "year", "all", "custom"];
const NONE = "none"; // how "" is written in the address bar

function useAdminState(today: string, firstMoney: string, firstJoined: string): AdminState {
  const q = useSearchParams();
  const set = useCallback((patch: Record<string, string | null>, push = false) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "") next.delete(k); else next.set(k, v);
    const url = next.size ? `?${next}` : window.location.pathname;
    window.history[push ? "pushState" : "replaceState"](null, "", url);
  }, []);
  return useMemo(() => {
    const view = VIEWS.find((v) => v.id === q.get("view"))?.id ?? "overview";
    const rangeId = RANGES.find((r) => r === q.get("range")) ?? "30d";
    const day = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(q.get(k) ?? "") ? q.get(k)! : undefined);
    const first = view === "people" && firstJoined < firstMoney ? firstJoined : firstMoney;
    const range = rangeOf(rangeId, today, first, { from: day("from"), to: day("to") });
    const filters: Filters = {};
    for (const d of FILTER_DIMS) { const v = q.get(`f.${d}`); if (v) filters[d] = v.split(",").map((x) => (x === NONE ? "" : x)); }
    return {
      view, rangeId, range, prev: previousRange(range), grain: grainFor(range.from, range.to), filters, set,
      param: (k: string) => q.get(k),
      setFilter: (dim: Dim, values: string[]) => set({ [`f.${dim}`]: values.map((x) => x || NONE).join(",") || null }),
    };
  }, [q, today, firstMoney, firstJoined, set]);
}

export function JkAdminData({ children }: { children: React.ReactNode }) {
  const [today, setToday] = useState(() => dayOf(Date.now()));
  useEffect(() => { const t = setInterval(() => setToday(dayOf(Date.now())), 60000); return () => clearInterval(t); }, []);
  const [money, reloadMoney] = useRemote<MoneyReply>("/api/admin/money");
  const [provider, reloadProvider] = useRemote<ProviderReply>("/api/admin/provider");
  const moneyRows = useMemo(() => (money.state === "ready" && money.data.connected ? money.data.rows : []), [money]);
  const costs = useQuery(api.admin.costs, {});
  const since = useQuery(api.admin.trackingSince, {});
  const trackingSince = since ?? null;
  // "All time" starts at the first thing that happened: a payment, a call, or a bill.
  const first = [moneyRows[0] && dayOf(moneyRows[0].at), since, ...(costs ?? []).map((c) => c.startDay)].filter((d): d is string => !!d).sort()[0] ?? today;
  const people = useQuery(api.admin.people, {});
  // On People it starts at the first account, which is older than any of those.
  const firstJoined = people?.rows.length ? dayOf(Math.min(...people.rows.map((p) => p.joinedAt))) : today;
  const st = useAdminState(today, first, firstJoined);

  const wanted = !since ? [] : [...new Set([
    ...(st.range.to < since ? [] : monthsOf(st.prev.from < since ? since : st.prev.from, st.range.to)),
    ...monthsOf(addDays(today, -7), today),
  ])];
  const loaded = useMonths(wanted);
  const usage = useKept(since === undefined || costs === undefined ? undefined : loaded);
  const customerKeys = useQuery(api.admin.customerKeys, {});
  const keys = useKept(useQuery(api.admin.providerKeys, { from: addDays(st.range.from, -1), to: st.range.to }));

  const value = useMemo<AdminData>(() => {
    const everything = usage.value?.rows ?? [];
    const all = everything.filter((r) => inRange(r.day, st.range));
    const prevAll = everything.filter((r) => inRange(r.day, st.prev));
    const look: Lookup = {
      people: new Map((people?.rows ?? []).map((p) => [p.id, p])),
      keyNames: keys.value?.names,
      customerKeys: new Map((customerKeys ?? []).map((k) => [k.id, { name: k.name, kind: k.kind }])),
    };
    // Colours come from the unfiltered range, so filtering never repaints what is left.
    const ranks = new Map<Dim, Map<string, string>>();
    const color = (dim: Dim, key: string) => {
      if (key === OTHER) return REST;
      const fixed = FIXED[dim];
      if (fixed) return fixed[key] ?? REST;
      let m = ranks.get(dim);
      if (!m) { m = new Map(groupBy(all, dim).slice(0, SERIES.length).map((g, i) => [g.key, SERIES[i]])); ranks.set(dim, m); }
      return m.get(key) ?? REST;
    };
    return {
      ...st, today,
      loading: usage.value === undefined, stale: usage.stale, truncated: usage.value?.truncated ?? false, trackingSince,
      all, prevAll, rows: applyFilters(all, st.filters), prevRows: applyFilters(prevAll, st.filters),
      hasRevenue: money.state === "ready" && money.data.connected, money, moneyRows, reloadMoney, provider, reloadProvider,
      subs: money.state === "ready" && money.data.connected ? subsThatPaid(money.data.subs, moneyRows) : [],
      recent: everything.filter((r) => r.day >= addDays(today, -7)),
      costs: costs ?? [], people: people?.rows ?? [], look, customerKeys: customerKeys ?? [], snapshots: keys.value?.snapshots ?? [],
      days: pnl(eachDay(st.range.from, st.range.to), moneyRows, all, costs ?? [], dayOf),
      prevDays: pnl(eachDay(st.prev.from, st.prev.to), moneyRows, prevAll, costs ?? [], dayOf),
      name: (dim, key) => nameOf(dim, key, look), color,
    };
  }, [st, today, usage.value, usage.stale, trackingSince, people, costs, customerKeys, keys.value, money, moneyRows, reloadMoney, provider, reloadProvider]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
