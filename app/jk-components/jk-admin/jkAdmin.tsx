'use client'

/**
 * /admin: what JobKompass earns, what it spends, and on whom. Admins only: the page
 * (app/admin/layout.tsx), its two routes (lib/admin/server.ts) and every query
 * (convex/adminAuth.ts) check separately.
 */
import { useEffect, useRef, useState } from "react";
import { useConvexAuth } from "convex/react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, Loader2, Moon, Search, Sun, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { mainAssets } from "@/app/lib/constants";
import { useJobKompassTheme } from "@/providers/jkThemeProvider";
import { FIRST_DAY, groupBy, type Dim, type RangeId } from "@/lib/admin/metrics";
import { dayTitle, DIM_NAME, usd } from "@/lib/admin/names";
import JkAppPageHeader from "../jk-app/jkAppPageHeader";
import JkArt from "../jkArt";
import JkEnter from "../jkEnter";
import { JkNavRow } from "../jkSIdebar";
import { FILTER_DIMS, JkAdminData, useAdmin, VIEWS, type ViewId } from "./jkAdminData";
import { JkNotice } from "./jkAdminParts";
import JkAdminOverview from "./jkAdminOverview";
import JkAdminSpend from "./jkAdminSpend";
import JkAdminProfit from "./jkAdminProfit";
import { JkAdminPeople, JkPersonSheet } from "./jkAdminPeople";
import JkAdminEmails, { JkEmailSheet } from "./jkAdminEmails";
import JkAdminKeys from "./jkAdminKeys";
import { JkAdminCalls, JkRunSheet } from "./jkAdminCalls";

const RANGE_NAME: [RangeId, string][] = [["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"], ["month", "This month"], ["year", "This year"], ["all", "All time"]];
const CONTROL = "inline-flex h-9 max-w-full items-center gap-2 rounded-full border border-input bg-card px-3.5 text-[13px] font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50";
const OPTION = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] leading-[18px] text-foreground outline-none hover:bg-accent focus-visible:bg-accent";

function RangePicker() {
  const { rangeId, range, today, set } = useAdmin();
  const [open, setOpen] = useState(false);
  const old = range.to.slice(0, 4) !== today.slice(0, 4);
  const span = range.from === range.to ? dayTitle(range.from, old) : `${dayTitle(range.from, range.from.slice(0, 4) !== range.to.slice(0, 4))} to ${dayTitle(range.to, old || range.from.slice(0, 4) !== range.to.slice(0, 4))}`;
  // A typed date passes through other valid dates on the way (12/01, 11/01, 11/15), so wait for a pause.
  const draft = useRef<{ from?: string; to?: string }>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const custom = (k: "from" | "to", v: string) => {
    if (v < FIRST_DAY || v > today) return;
    draft.current = { from: range.from, to: range.to, ...draft.current, [k]: v };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { set({ range: "custom", ...draft.current }); draft.current = {}; }, 700);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={CONTROL}>
        {RANGE_NAME.find(([id]) => id === rangeId)?.[1] ?? "Chosen dates"}<span className="hidden text-muted-foreground sm:inline">{span}</span><ChevronDown className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        {RANGE_NAME.map(([id, label]) => (
          <button key={id} type="button" className={OPTION} aria-current={rangeId === id || undefined} onClick={() => { set({ range: id === "30d" ? null : id, from: null, to: null }); setOpen(false); }}>
            <span className="flex-1">{label}</span>{rangeId === id && <Check className="size-4" />}
          </button>
        ))}
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border px-1 pb-1 pt-3">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="min-w-0 text-[12px] text-muted-foreground">{k === "from" ? "From" : "To"}
              <input type="date" min={FIRST_DAY} max={today} defaultValue={range[k]} onChange={(e) => custom(k, e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-input bg-muted px-2 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 dark:[color-scheme:dark]" />
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function FilterPicker({ dim }: { dim: Dim }) {
  const { all, filters, setFilter, name, color } = useAdmin();
  const [find, setFind] = useState("");
  const picked = filters[dim] ?? [];
  const groups = groupBy(all, dim);
  const options = [...groups.map((g) => ({ key: g.key, cost: g.totals.costUsd })), ...picked.filter((k) => !groups.some((g) => g.key === k)).map((key) => ({ key, cost: 0 }))];
  const shown = options.filter((o) => name(dim, o.key).toLowerCase().includes(find.trim().toLowerCase()));
  if (options.length < 2 && !picked.length) return null;
  return (
    <Popover onOpenChange={() => setFind("")}>
      <PopoverTrigger className={cn(CONTROL, picked.length > 0 && "border-ring bg-accent")}>
        <span className={cn("truncate", !picked.length && "text-muted-foreground")}>{picked.length === 1 ? name(dim, picked[0]) : picked.length ? `${DIM_NAME[dim]}, ${picked.length} chosen` : DIM_NAME[dim]}</span><ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        {options.length > 8 && <input value={find} onChange={(e) => setFind(e.target.value)} aria-label={`Find in ${DIM_NAME[dim]}`} placeholder="Find" className="mb-1.5 h-9 w-full rounded-lg border border-input bg-muted px-3 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50" />}
        <div className="max-h-72 overflow-y-auto">
          {shown.map((o) => {
            const on = picked.includes(o.key);
            return (
              <button key={o.key} type="button" role="checkbox" aria-checked={on} className={OPTION} onClick={() => setFilter(dim, on ? picked.filter((k) => k !== o.key) : [...picked, o.key])}>
                <span aria-hidden className={cn("flex size-4 shrink-0 items-center justify-center rounded-[5px] border", on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong")}>{on && <Check className="size-3" />}</span>
                <span className="min-w-0 flex-1 truncate">{name(dim, o.key)}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{usd(o.cost)}</span>
                <span aria-hidden className="size-2 shrink-0 rounded-[3px]" style={{ background: color(dim, o.key) }} />
              </button>
            );
          })}
          {!shown.length && <p className="px-2.5 py-3 text-[13px] text-muted-foreground">Nothing by that name.</p>}
        </div>
        {picked.length > 0 && <button type="button" className={cn(OPTION, "mt-1 border-t border-border text-muted-foreground")} onClick={() => setFilter(dim, [])}>Clear</button>}
      </PopoverContent>
    </Popover>
  );
}

function FilterBar() {
  const { filters, set } = useAdmin();
  const any = Object.values(filters).some((v) => v?.length);
  return (
    <div className="flex flex-wrap items-center gap-2 lg:pt-2.5">
      {FILTER_DIMS.map((d) => <FilterPicker key={d} dim={d} />)}
      {any && <button type="button" onClick={() => set(Object.fromEntries(FILTER_DIMS.map((d) => [`f.${d}`, null])))} className="h-9 rounded-full px-3 text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">Clear filters</button>}
    </div>
  );
}

/** Finds a person, one of our keys, a customer's key, or a single call by any of its ids. */
function Lookup() {
  const { people, customerKeys, look, provider, snapshots, all, set, name } = useAdmin();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const q = text.trim().toLowerCase();
  const ours = [...new Set([...(provider.state === "ready" && provider.data.connected && provider.data.keyFp ? [provider.data.keyFp] : []), ...snapshots.map((s) => s.keyFp), ...all.map((r) => r.keyFp ?? "")])].filter(Boolean);
  const hits = !q ? [] : [
    ...people.filter((p) => [p.name, p.email, p.id, p.customerId].some((v) => v?.toLowerCase().includes(q))).slice(0, 6).map((p) => ({ id: `p${p.id}`, title: p.name || p.email || p.id, sub: p.email ?? "", go: () => set({ person: p.id, run: null }, true) })),
    ...customerKeys.filter((k) => [k.name, k.id, k.agent].some((v) => v?.toLowerCase().includes(q))).slice(0, 4).map((k) => ({ id: `k${k.id}`, title: k.name, sub: `${k.kind === "cli" ? "CLI key" : "Chrome extension key"}, ${name("userId", k.userId)}`, go: () => set({ view: "calls", "f.clientKeyId": k.id }, true) })),
    ...ours.filter((fp) => fp.includes(q) || (look.keyNames?.[fp] ?? "").toLowerCase().includes(q)).slice(0, 3).map((fp) => ({ id: `o${fp}`, title: name("keyFp", fp), sub: "Our OpenRouter key", go: () => set({ view: "spend", "f.keyFp": fp }, true) })),
    // Anything id-shaped can be a call, a run or an OpenRouter generation.
    ...(/^[a-z0-9_-]{10,}$/i.test(text.trim()) ? [{ id: "call", title: `Open call ${text.trim().slice(0, 18)}`, sub: "Call, action or OpenRouter generation id", go: () => set({ run: text.trim(), person: null }, true) }] : []),
  ];
  const pick = (go: () => void) => { go(); setText(""); setOpen(false); box.current?.blur(); };
  return (
    <div className="relative w-full sm:w-[280px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input ref={box} value={text} aria-label="Look up a person, key or call" placeholder="Person, key or call id" onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) pick(hits[0].go); if (e.key === "Escape") { setText(""); setOpen(false); } }} className="h-9 w-full rounded-full border border-input bg-card pl-10 pr-4 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:text-[16px]" />
      {open && q && (
        <div className="absolute inset-x-0 top-11 z-40 rounded-2xl border border-input bg-popover p-2 shadow-lg sm:left-auto sm:w-[340px]">
          {hits.map((h) => <button key={h.id} type="button" className={cn(OPTION, "block")} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h.go)}><span className="block truncate font-medium">{h.title}</span><span className="block truncate text-[12px] text-muted-foreground">{h.sub}</span></button>)}
          {!hits.length && <p className="px-2.5 py-3 text-[13px] text-muted-foreground">No person, key or call matches.</p>}
        </div>
      )}
    </div>
  );
}

function Rail() {
  const { view, set } = useAdmin();
  const { theme, toggleTheme } = useJobKompassTheme();
  const foot = "flex h-10 w-full items-center gap-3 rounded-xl px-3 text-[14px] text-muted-foreground outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";
  return (
    <aside className="relative isolate hidden w-[264px] shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar lg:flex">
      <div className="flex items-center gap-2.5 px-[22px] pb-7 pt-[22px]">
        <Image src={mainAssets.logo} alt="" width={32} height={32} className="size-8 object-contain" />
        <span className="text-[18px] font-medium tracking-[-0.3px] text-foreground">JobKompass</span>
      </div>
      <nav aria-label="Admin" className="flex flex-col gap-0.5 px-3.5">
        {VIEWS.map((v) => <JkNavRow key={v.id} label={v.label} tick={v.tick} count={null} active={view === v.id} onClick={() => set({ view: v.id === "overview" ? null : v.id }, true)} />)}
      </nav>
      <div className="mt-auto px-3.5 pb-5">
        <button type="button" onClick={() => toggleTheme()} className={foot}>{theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}{theme === "dark" ? "Light mode" : "Dark mode"}</button>
        <Link href="/app" className={foot}><ArrowLeft className="size-4" />Back to the app</Link>
      </div>
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-[300px]">
        <JkArt name="harbour" variant="section" fade="none" position="center bottom" />
        <div className="absolute inset-0 bg-gradient-to-b from-sidebar via-sidebar/80 to-sidebar/55" />
      </div>
    </aside>
  );
}

function PhoneBar() {
  const { view, set } = useAdmin();
  const { theme, toggleTheme } = useJobKompassTheme();
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => { active.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, [view]);
  return (
    <div className="shrink-0 border-b border-border bg-sidebar lg:hidden">
      <div className="flex h-14 items-center gap-2.5 px-5">
        <Link href="/app" aria-label="Back to the app" className="-ml-2 flex size-9 items-center justify-center rounded-full text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"><ArrowLeft className="size-[18px]" /></Link>
        <Image src={mainAssets.logo} alt="" width={26} height={26} className="size-[26px] object-contain" />
        <span className="flex-1 text-[16px] font-medium text-foreground">Admin</span>
        <button type="button" onClick={() => toggleTheme()} aria-label={theme === "dark" ? "Light mode" : "Dark mode"} className="-mr-2 flex size-9 items-center justify-center rounded-full text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50">{theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}</button>
      </div>
      <nav aria-label="Admin" className="no-scrollbar flex gap-5 overflow-x-auto px-5 [scrollbar-width:none]">
        {VIEWS.map((v) => (
          <button key={v.id} ref={view === v.id ? active : undefined} type="button" aria-current={view === v.id ? "page" : undefined} onClick={() => set({ view: v.id === "overview" ? null : v.id }, true)} className={cn("relative shrink-0 pb-3 pt-1 text-[14.5px] font-medium outline-none focus-visible:text-foreground", view === v.id ? "text-foreground" : "text-muted-foreground")}>
            {v.label}{view === v.id && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-full" style={{ background: v.tick }} />}
          </button>
        ))}
      </nav>
    </div>
  );
}

const SUB: Record<ViewId, string> = {
  overview: "What came in, what went out, and what was left.",
  spend: "Every dollar paid to AI models: who caused it, what for, and from where.",
  profit: "Money in, minus Stripe, AI and running costs, on the day it moved.",
  people: "What each person did, what they paid and what they cost.",
  emails: "Every email JobKompass sends: who got it, why, and what happened to it.",
  keys: "What each API key has spent, checked against OpenRouter's own count.",
  calls: "One line for each request to a model.",
};

function Body() {
  const d = useAdmin();
  const { view, stale, truncated, all, trackingSince } = d;
  // Half the sum is not a sum: wait for Stripe before showing kept or lost.
  const loading = d.loading || (d.money.state === "loading" && ["overview", "profit", "people"].includes(view));
  const spend = view === "spend" || view === "calls";
  const paymentsDown = d.money.state === "error" || (d.money.state === "ready" && !d.money.data.connected);
  return (
    <div className="flex h-[100dvh] bg-background text-foreground">
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col">
        <PhoneBar />
        <main key={view} className="chat-scroll min-h-0 flex-1 overflow-y-auto pb-16">
          <JkAppPageHeader
            title={VIEWS.find((v) => v.id === view)!.label} sub={SUB[view]} showTitleOnMobile art="waves"
            actions={<><Lookup /><RangePicker /></>}
            bottom={spend ? <FilterBar /> : undefined}
          />
          {["overview", "profit", "people"].includes(view) && paymentsDown && (
            <JkNotice tone="warn" action={<button type="button" className="font-medium underline underline-offset-4" onClick={d.reloadMoney}>Try again</button>}>
              {d.money.state === "error" ? "Stripe did not answer, so this page shows costs only." : "Stripe is not connected on this server, so this page shows costs only."}
            </JkNotice>
          )}
          {truncated && <JkNotice tone="warn">One of these months holds more than can be added up at once, so some of its days are missing and totals are too low.</JkNotice>}
          {loading ? (
            <div className="flex justify-center py-32" role="status" aria-label="Loading"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className={cn("transition-opacity duration-200", stale && "opacity-55")} aria-busy={stale}>
              {!trackingSince && view !== "people" && view !== "emails" && <JkNotice>No AI calls recorded yet. The first one shows up here seconds after it happens.</JkNotice>}
              {trackingSince && trackingSince > d.range.from && (view === "overview" || view === "profit") && d.moneyRows.length > 0 && <JkNotice>AI spend is counted from {dayTitle(trackingSince, true)}. Days before that show revenue without it, so their profit looks higher than it was.</JkNotice>}
              {view === "overview" && <JkAdminOverview />}
              {view === "spend" && <JkAdminSpend />}
              {view === "profit" && <JkAdminProfit />}
              {view === "people" && <JkAdminPeople />}
              {view === "emails" && <JkAdminEmails />}
              {view === "keys" && <JkAdminKeys />}
              {view === "calls" && <JkAdminCalls />}
              {spend && all.length > 0 && d.rows.length === 0 && view === "spend" && <p className="px-5 pb-10 text-[13.5px] text-muted-foreground lg:px-8">No calls match these filters in this range.</p>}
            </div>
          )}
        </main>
      </div>
      <Panels />
    </div>
  );
}

/** Slides in over any view: one person, one email, or one action's calls. */
function Panels() {
  const { param, set } = useAdmin();
  const person = param("person"), run = param("run"), email = param("email");
  const id = run ?? email ?? person;
  const close = () => set({ run: null, person: null, email: null });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!id) return;
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); back?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!id) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-scrim" onClick={close} />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={run ? "One action" : email ? "One email" : "One person"} className="relative h-full w-full max-w-[640px] overflow-y-auto border-l border-border bg-background outline-none motion-safe:animate-in motion-safe:slide-in-from-right-8 motion-safe:fade-in-0 motion-safe:duration-300">
        <button type="button" aria-label="Close" onClick={close} className="absolute right-4 top-4 z-10 flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"><X className="size-[18px]" /></button>
        {run ? <JkRunSheet id={run} /> : email ? <JkEmailSheet id={email} /> : <JkPersonSheet id={person!} />}
      </div>
    </div>
  );
}

export default function JkAdmin() {
  // The page can arrive before the browser has renewed its sign-in; every query here is refused until it has.
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (!isAuthenticated && !isLoading) return <p className="flex h-[100dvh] items-center justify-center gap-1.5 bg-background px-5 text-[14px] text-muted-foreground">Your session ended.<Link href="/auth" className="font-medium text-foreground underline underline-offset-4">Sign in again</Link></p>;
  if (!isAuthenticated) return <div className="flex h-[100dvh] items-center justify-center bg-background" role="status" aria-label="Loading"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  return <JkAdminData><JkEnter /><Body /></JkAdminData>;
}
