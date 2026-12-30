'use client'

import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { dayOf } from "@/convex/aiUsageModel";
import { cn } from "@/lib/utils";
import { groupBy, sum } from "@/lib/admin/metrics";
import { count, dayTitle, pct, usd, whole } from "@/lib/admin/names";
import { JkLine } from "./jkAdminCharts";
import { useAdmin } from "./jkAdminData";
import { FIGURES, JkFigure, JkNotice, JkPanel, JkTable } from "./jkAdminParts";
import { LINK } from "./jkAdminOverview";
import { useDailyRate, useReconciled } from "./jkAdminProblems";

export default function JkAdminKeys() {
  const { provider, reloadProvider, all, customerKeys, name, set, look, snapshots, range, color } = useAdmin();
  const reconciled = useReconciled();
  const { rate } = useDailyRate();
  const live = provider.state === "ready" && provider.data.connected ? provider.data : null;
  const r = live?.reading ?? null;
  const left = r?.creditsBoughtUsd !== undefined && r.creditsUsedUsd !== undefined ? r.creditsBoughtUsd - r.creditsUsedUsd : null;
  const used = new Map(groupBy(all, "keyFp").map((g) => [g.key, g.totals]));
  const ours = [...new Set([...(live?.keyFp ? [live.keyFp] : []), ...snapshots.map((s) => s.keyFp), ...used.keys()])].filter(Boolean);
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = reconciled.find((k) => k.keyFp === chosen) ?? reconciled[0];
  const trackedOn = (day: string) => all.filter((x) => x.keyFp === shown?.keyFp && x.day === day).reduce((a, x) => a + x.costUsd, 0);
  const clientUse = new Map(groupBy(all.filter((x) => x.clientKeyId), "clientKeyId").map((g) => [g.key, g.totals]));

  return (
    <>
      {provider.state === "error" && <JkNotice tone="warn" action={<button type="button" className={LINK} onClick={reloadProvider}>Try again</button>}>OpenRouter&apos;s numbers did not load.</JkNotice>}
      {live && !r && <JkNotice tone="warn" action={<button type="button" className={LINK} onClick={reloadProvider}>Try again</button>}>OpenRouter did not answer for the key in use. It may have been deleted or turned off.</JkNotice>}
      {provider.state === "ready" && !provider.data.connected && <JkNotice tone="bad">This server has no OpenRouter key, so AI features cannot run.</JkNotice>}
      <div data-enter className={cn(FIGURES, "xl:grid-cols-5")}>
        <JkFigure i={0} label="Credit left" value={left === null ? "Unknown" : usd(left)} sub={<span className="text-muted-foreground">{left === null ? "OpenRouter did not say" : left <= 0 ? "AI features are down" : rate > 0 ? `About ${count(Math.floor(left / rate), "day")} at this pace` : "No spend in the last week"}</span>} />
        <JkFigure i={1} label="Bought in total" value={r?.creditsBoughtUsd === undefined ? "Unknown" : usd(r.creditsBoughtUsd)} sub={<span className="text-muted-foreground">{r?.creditsUsedUsd === undefined ? "Whole OpenRouter account" : `${usd(r.creditsUsedUsd)} used, all keys and apps`}</span>} />
        <JkFigure i={2} label="This key, today" value={r?.usageTodayUsd === undefined ? "Unknown" : usd(r.usageTodayUsd)} sub={<span className="text-muted-foreground">OpenRouter&apos;s count, UTC day</span>} />
        <JkFigure i={3} label="This key, this month" value={r?.usageMonthUsd === undefined ? "Unknown" : usd(r.usageMonthUsd)} sub={<span className="text-muted-foreground">{r ? `${usd(r.usageUsd)} since it was made` : "OpenRouter's count"}</span>} />
        <JkFigure i={4} label="Limit" value={!r ? "Unknown" : r.limitUsd === undefined ? "None" : usd(r.limitUsd)} className="max-md:col-span-2" sub={<span className="text-muted-foreground">{!r ? "" : r.limitUsd === undefined ? "It can spend all your credit" : `${usd(r.limitRemainingUsd ?? 0)} left${r.limitReset ? `, resets ${r.limitReset}` : ""}`}</span>} />
      </div>

      <JkPanel i={2} className="border-b border-border" title="Our keys" note="Keys are told apart by a fingerprint. The key itself is never stored or shown. A new key shows up here after its first call.">
        <ul className="divide-y divide-border">
          {ours.map((fp) => <OurKey key={fp} fp={fp} current={fp === live?.keyFp} name={look.keyNames?.[fp]} used={used.get(fp)?.costUsd ?? 0} calls={used.get(fp)?.calls ?? 0} rec={reconciled.find((k) => k.keyFp === fp)} color={color("keyFp", fp)} />)}
          {!ours.length && <li className="text-[13.5px] text-muted-foreground">No key has been used in this range.</li>}
        </ul>
      </JkPanel>

      {shown && shown.billed.length > 0 && (
        <JkPanel
          i={3} className="border-b border-border" title={shown.gap > 0.05 && shown.gap / shown.bill > 0.05 ? `${usd(shown.gap)} on this key was not JobKompass` : "JobKompass explains the bill"} file="billed-against-tracked"
          note={`${name("keyFp", shown.keyFp)}: OpenRouter billed ${usd(shown.bill)} and JobKompass recorded ${usd(shown.seen)} over ${count(shown.days, "day")}. Readings are hourly, so a day can be off by the last hour.`}
          sheet={{ head: ["Day", "Billed by OpenRouter ($)", "Recorded by JobKompass ($)"], rows: shown.billed.map(([d, v]) => [dayTitle(d), v, trackedOn(d)]) }}
          right={reconciled.length > 1 && <select aria-label="Key" className="mr-1 h-9 rounded-full border border-input bg-card px-3 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50" value={shown.keyFp} onChange={(e) => setChosen(e.target.value)}>{reconciled.map((k) => <option key={k.keyFp} value={k.keyFp}>{name("keyFp", k.keyFp)}</option>)}</select>}
        >
          <JkLine label="Billed against recorded, per day" height={240} labels={shown.billed.map(([d]) => dayTitle(d))} full={shown.billed.map(([d]) => dayTitle(d))}
            series={[{ key: "billed", name: "Billed by OpenRouter", color: "var(--series-5)", values: shown.billed.map(([, v]) => v) }, { key: "seen", name: "Recorded by JobKompass", color: "var(--series-1)", values: shown.billed.map(([d]) => trackedOn(d)) }]}
            extra={(i) => [{ name: "Not explained", value: usd(Math.max(0, shown.billed[i][1] - trackedOn(shown.billed[i][0]))) }]} />
          <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">{[["Billed by OpenRouter", "var(--series-5)"], ["Recorded by JobKompass", "var(--series-1)"]].map(([n, c]) => <li key={n} className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[3px]" style={{ background: c }} />{n}</li>)}</ul>
        </JkPanel>
      )}

      <JkPanel
        i={4} title="Customers' keys" file="customer-keys" note={`Made by customers for the CLI, their agents and the Chrome extension. Together they cost ${usd(sum(clientUse.values()).costUsd)} from ${dayTitle(range.from)} to ${dayTitle(range.to)}.`}
        sheet={{ head: ["Key", "Kind", "Person", "Made", "Last used", "Working", "Calls", "Spend ($)"], rows: customerKeys.map((k) => [k.name, k.kind === "cli" ? "CLI" : "Chrome extension", name("userId", k.userId), dayOf(k.createdAt), k.lastUsedAt ? dayOf(k.lastUsedAt) : "", k.active ? "Yes" : "No", clientUse.get(k.id)?.calls ?? 0, clientUse.get(k.id)?.costUsd ?? 0]) }}
      >
        <JkTable
          rows={customerKeys.map((k) => ({ ...k, use: clientUse.get(k.id) }))} rowKey={(k) => k.id} limit={20} empty="No customer has made a key yet." sort={{ col: 5, desc: true }}
          onRow={(k) => set({ view: "calls", "f.clientKeyId": k.id }, true)}
          columns={[
            { head: "Key", value: (k) => k.name.toLowerCase(), cell: (k) => <span className="block min-w-0 max-w-[240px]"><span className="block truncate font-medium text-foreground">{k.name}</span><span className="block truncate text-[12px] text-muted-foreground">{k.kind === "cli" ? (k.agent ? `CLI, ${k.agent}` : "CLI") : "Browser"}{k.active ? "" : ", removed"}</span></span> },
            { head: "Person", hide: "sm", value: (k) => name("userId", k.userId).toLowerCase(), cell: (k) => name("userId", k.userId) },
            { head: "Made", num: true, hide: "md", value: (k) => k.createdAt, cell: (k) => dayTitle(dayOf(k.createdAt)) },
            { head: "Last used", num: true, hide: "sm", value: (k) => k.lastUsedAt ?? 0, cell: (k) => (k.lastUsedAt ? dayTitle(dayOf(k.lastUsedAt)) : "Never") },
            { head: "Calls", num: true, value: (k) => k.use?.calls ?? 0, cell: (k) => whole(k.use?.calls ?? 0) },
            { head: "Spend", num: true, value: (k) => k.use?.costUsd ?? 0, cell: (k) => usd(k.use?.costUsd ?? 0) },
          ]}
        />
      </JkPanel>
    </>
  );
}

function OurKey({ fp, current, name, used, calls, rec, color }: { fp: string; current: boolean; name?: string; used: number; calls: number; rec?: ReturnType<typeof useReconciled>[number]; color: string }) {
  const save = useMutation(api.admin.nameKey);
  const { set } = useAdmin();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    try { await save({ keyFp: fp, name: draft ?? "" }); setDraft(null); } catch (x) { setError(x instanceof ConvexError ? String(x.data) : "That did not save. Try again."); }
  };
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 py-4 first:pt-0">
      <div className="flex min-w-0 gap-3">
        <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-[3px]" style={{ background: color }} />
        <div className="min-w-0">
          {draft === null ? (
            <p className="flex flex-wrap items-baseline gap-x-3 text-[14.5px] font-medium text-foreground">{name ?? `Key ${fp.slice(0, 6)}`}<button type="button" className={cn(LINK, "text-[12.5px] text-muted-foreground")} onClick={() => setDraft(name ?? "")}>{name ? "Rename" : "Give it a name"}</button></p>
          ) : (
            <form onSubmit={submit} className="flex flex-wrap items-center gap-2"><input autoFocus aria-label="Key name" maxLength={60} placeholder="JobKompass live" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setDraft(null); }} className="h-9 w-52 rounded-lg border border-input bg-muted px-3 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:text-[16px]" /><Button size="sm" type="submit">Save</Button><Button size="sm" type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button></form>
          )}
          <p className="mt-0.5 text-[12.5px] leading-[17px] text-muted-foreground">{current ? "In use on this server now. " : ""}Fingerprint <span className="font-mono text-[11.5px]">{fp}</span></p>
          {error && <p role="alert" className="mt-1 text-[12.5px] text-destructive">{error}</p>}
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[13px]">
        <div><dt className="text-[12px] text-muted-foreground">Recorded</dt><dd className="mt-0.5 tabular-nums"><button type="button" className={LINK} onClick={() => set({ view: "spend", "f.keyFp": fp }, true)}>{usd(used)}</button></dd></div>
        <div><dt className="text-[12px] text-muted-foreground">Calls</dt><dd className="mt-0.5 tabular-nums text-foreground">{whole(calls)}</dd></div>
        {rec && rec.days > 0 && <div><dt className="text-[12px] text-muted-foreground">Billed</dt><dd className="mt-0.5 tabular-nums text-foreground">{usd(rec.bill)}</dd></div>}
        {rec && rec.bill > 0 && <div><dt className="text-[12px] text-muted-foreground">Explained</dt><dd className="mt-0.5 tabular-nums text-foreground">{pct(Math.min(1, rec.seen / rec.bill))}</dd></div>}
      </dl>
    </li>
  );
}
