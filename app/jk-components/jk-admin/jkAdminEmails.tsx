'use client'

/** Every email JobKompass sends: who got it, why, and whether it reached them (convex/emailLog.ts). */
import { useState } from "react";
import { useQuery } from "convex/react";
import { Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { dayOf, dayStart, REPORT_TZ } from "@/convex/aiUsageModel";
import { EMAIL_KINDS, emailOutcome, isEmailKind, type EmailGroup, type EmailKind } from "@/convex/emailLogModel";
import { isReminder } from "@/convex/remindersModel";
import { cn } from "@/lib/utils";
import { addDays } from "@/lib/admin/metrics";
import { count, dayTitle, whole } from "@/lib/admin/names";
import JkSegmented from "../jk-app/jkSegmented";
import { useAdmin } from "./jkAdminData";
import { FIGURES, JkFigure, JkNotice, JkPanel, JkTable } from "./jkAdminParts";
import { LINK } from "./jkAdminOverview";

const SHOW = [["all", "All"], ["customer", "To customers"], ["account", "Codes and notices"], ["you", "To you"], ["problem", "Problems"]] as const;
const GROUP: Record<EmailGroup, string> = { customer: "To customers", account: "Codes and notices", you: "To you" };
const clock = new Intl.DateTimeFormat("en-US", { timeZone: REPORT_TZ, hour: "numeric", minute: "2-digit" });
const moment = (at: number) => `${dayTitle(dayOf(at))}, ${clock.format(at)}`;
export const emailName = (kind: string) => (isEmailKind(kind) ? EMAIL_KINDS[kind].name : kind);

export function EmailOutcome({ e }: { e: { ok: boolean; delivery?: string } }) {
  const o = emailOutcome(e);
  return <span className={cn("whitespace-nowrap", o.bad ? "text-destructive" : o.text === "Arrived" ? "text-ok" : "text-muted-foreground")}>{o.text}</span>;
}

const Wait = () => <div className="flex justify-center py-24" role="status" aria-label="Loading"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;

export default function JkAdminEmails() {
  const { people, range, param, set } = useAdmin();
  const [find, setFind] = useState("");
  const show = SHOW.find(([id]) => id === param("show"))?.[0] ?? "all";
  const got = useQuery(api.admin.emails, { from: dayStart(range.from), to: dayStart(addDays(range.to, 1)) });
  const reminders = useQuery(api.reminders.overview, {});
  if (!got || !reminders) return <Wait />;

  const personOf = (id?: string) => (id ? people.find((p) => p.id === id) : undefined);
  const who = (r: { userId?: string; to: string }) => personOf(r.userId)?.name || r.to || "Deleted account";
  const groupOf = (kind: string) => (isEmailKind(kind) ? EMAIL_KINDS[kind].group : "customer");
  const q = find.trim().toLowerCase();
  const list = got.rows.filter((r) => (show === "all" || (show === "problem" ? emailOutcome(r).bad : groupOf(r.kind) === show)) && (!q || [who(r), r.to, emailName(r.kind), r.subject].some((x) => x.toLowerCase().includes(q))));
  const bad = got.rows.filter((r) => emailOutcome(r).bad).length, arrived = got.rows.filter((r) => r.delivery === "delivered").length;
  const remindersOn = reminders.on && reminders.hasAddress;
  const back = reminders.sent.filter((s) => s.cameBackAt).length;
  const isOn = (kind: EmailKind) => (kind === "welcome" ? got.welcomeOn : isReminder(kind) ? remindersOn : true);
  const kinds = (Object.keys(EMAIL_KINDS) as EmailKind[]).map((kind) => ({ kind, ...EMAIL_KINDS[kind], on: isOn(kind), sent: got.rows.filter((r) => r.kind === kind && r.ok).length }));

  return (
    <>
      {got.truncated && <JkNotice tone="warn">Only the newest {whole(got.rows.length)} emails in this range are shown. Pick a shorter range to see the rest.</JkNotice>}
      <div data-enter className={cn(FIGURES, "xl:grid-cols-4 md:grid-cols-4")}>
        <JkFigure i={0} label="Sent" value={whole(got.rows.filter((r) => r.ok).length)} sub={<span className="text-muted-foreground">{got.since ? `Recorded since ${dayTitle(dayOf(got.since))}` : "Nothing recorded yet"}</span>} />
        <JkFigure i={1} label="Arrived" value={got.reportsBack ? whole(arrived) : "Unknown"} sub={<span className="text-muted-foreground">{got.reportsBack ? "Confirmed by Resend" : "Resend is not reporting back yet"}</span>} />
        <JkFigure i={2} label="Problems" value={whole(bad)} sub={<span className={bad ? "text-destructive" : "text-muted-foreground"}>{bad ? "Did not reach the person" : "None in this range"}</span>} />
        <JkFigure i={3} label="Going out next" value={whole(reminders.next.length)} sub={<span className="text-muted-foreground">{remindersOn ? "Reminders, around 10 AM" : "Reminders are off"}</span>} />
      </div>

      <JkPanel
        i={0} title="Going out next" file="emails-next" className="border-b border-border"
        note={<>{!reminders.on ? "Reminders are off, so these will not be sent." : !reminders.hasAddress ? "These will not be sent until a postal address is set." : "Reminders go out once a day, around 10 AM New York time. Someone who comes back before then is skipped."} {reminders.sent.length > 0 && <>{whole(back)} of {whole(reminders.sent.length)} came back after one. </>}{reminders.off > 0 && <>{count(reminders.off, "person", "people")} turned them off.</>}</>}
        sheet={{ head: ["Person", "Address", "Email", "Why"], rows: reminders.next.map((n) => [personOf(n.id)?.name ?? "", personOf(n.id)?.email ?? "", emailName(n.kind), n.why]) }}
      >
        <JkTable
          rows={reminders.next} rowKey={(n) => n.id} onRow={(n) => set({ person: n.id }, true)} limit={12} empty="Nobody is due an email."
          columns={[
            { head: "Who", cell: (n) => <Who name={personOf(n.id)?.name || personOf(n.id)?.email || n.id} to={personOf(n.id)?.email} /> },
            { head: "Email", cell: (n) => <span className="block min-w-[120px]"><span className="block text-foreground">{emailName(n.kind)}</span><span className="mt-0.5 block text-[12px] text-muted-foreground md:hidden">{n.why}</span></span> },
            { head: "Why", hide: "md", cell: (n) => <span className="block max-w-[420px] text-muted-foreground">{n.why}</span> },
          ]}
        />
      </JkPanel>

      <JkPanel
        i={0} title="Every email" file="emails" className="border-b border-border"
        note="Newest first. Open one to read it. Times are New York. Receipts come from Stripe, so they are not here."
        sheet={{ head: ["Time", "Person", "Address", "Email", "Subject", "Why", "What happened"], rows: list.map((r) => [new Date(r.at).toISOString(), personOf(r.userId)?.name ?? "", r.to, emailName(r.kind), r.subject, r.why, emailOutcome(r).text]) }}
      >
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="-mx-5 max-w-[100vw] overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0"><JkSegmented size="sm" ariaLabel="Show" value={show} onChange={(v) => set({ show: v === "all" ? null : v })} options={SHOW.map(([value, label]) => ({ value, label }))} /></div>
          <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find an email" placeholder="Name, address or email" className="h-9 w-full rounded-full border border-input bg-card px-4 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:text-[16px] sm:w-56" />
        </div>
        <JkTable
          rows={list} rowKey={(r) => r._id} onRow={(r) => set({ email: r._id }, true)} limit={25} empty={got.rows.length ? "No emails match." : got.since ? "No emails went out in this range." : "Nothing has gone out since this record began."}
          columns={[
            { head: "Who", cell: (r) => <Who name={who(r)} to={r.to} /> },
            { head: "Email", cell: (r) => <span className="block min-w-[96px] max-w-[260px]"><span className="block text-foreground">{emailName(r.kind)}</span><span className="mt-0.5 block text-[12px] text-muted-foreground md:hidden">{r.why}</span></span> },
            { head: "Why", hide: "md", cell: (r) => <span className="block max-w-[420px] text-muted-foreground">{r.why}</span> },
            { head: "When", num: true, hide: "sm", cell: (r) => moment(r.at) },
            { head: "What happened", num: true, cell: (r) => <><EmailOutcome e={r} /><span className="block text-[12px] text-muted-foreground sm:hidden">{moment(r.at)}</span></> },
          ]}
        />
      </JkPanel>

      <JkPanel i={0} title="What JobKompass sends" note="Each kind of email and what makes it go out. The count is for the range you picked." file="email-kinds" sheet={{ head: ["Email", "Goes to", "When", "On", "Sent"], rows: kinds.map((k) => [k.name, GROUP[k.group], k.when, k.on ? "Yes" : "No", k.sent]) }}>
        <JkTable
          rows={kinds} rowKey={(k) => k.kind} empty=""
          columns={[
            { head: "Email", cell: (k) => <span className="block min-w-[130px]"><span className="block font-medium text-foreground">{k.name}</span><span className="mt-0.5 block text-[12px] text-muted-foreground md:hidden">{k.when}</span></span> },
            { head: "When", hide: "md", cell: (k) => <span className="block max-w-[460px] text-muted-foreground">{k.when}</span> },
            { head: "Goes to", hide: "sm", cell: (k) => <span className="whitespace-nowrap">{k.group === "you" ? "You" : k.group === "account" ? "The account" : "Customers"}</span> },
            { head: "State", cell: (k) => <span className={k.on ? "text-ok" : "text-muted-foreground"}>{k.on ? "On" : "Off"}</span> },
            { head: "Sent", num: true, cell: (k) => whole(k.sent) },
          ]}
        />
      </JkPanel>
    </>
  );
}

function Who({ name, to }: { name: string; to?: string }) {
  return <span className="block max-w-[104px] min-[380px]:max-w-[112px] sm:max-w-[220px]"><span className="block truncate font-medium text-foreground">{name}</span>{to && to !== name && <span className="block truncate text-[12px] text-muted-foreground">{to}</span>}</span>;
}

/** One email: who, why, what happened, and the words. */
export function JkEmailSheet({ id }: { id: string }) {
  const { people, set } = useAdmin();
  const e = useQuery(api.admin.email, { id });
  if (e === undefined) return <Wait />;
  if (!e) return <p className="px-6 py-24 text-[14px] text-muted-foreground">This email is no longer on record.</p>;
  const person = (pid?: string) => people.find((p) => p.id === pid);
  const to = person(e.userId), about = person(e.aboutId);
  const open = (pid: string, text: string) => <button type="button" className={cn(LINK, "text-left")} onClick={() => set({ email: null, person: pid }, true)}>{text}</button>;
  const rows: [string, React.ReactNode][] = [
    ["To", <span key="t" className="break-all">{to ? <>{open(to.id, to.name || e.to)}{to.name && <span className="block text-muted-foreground">{e.to}</span>}</> : e.to || "Deleted account"}</span>],
    ["Why", e.why],
    ...(about ? [["About", open(about.id, about.name || about.email || about.id)] as [string, React.ReactNode]] : []),
    ["When", moment(e.at)],
    ["What happened", <span key="o"><EmailOutcome e={e} />{e.deliveryAt && <span className="text-muted-foreground">, {moment(e.deliveryAt)}</span>}{!e.ok && <span className="block text-muted-foreground">{e.httpStatus ? `Resend answered ${e.httpStatus}.` : "Resend could not be reached."}</span>}</span>],
  ];
  return (
    <div className="pb-14">
      <header className="border-b border-border px-6 pb-6 pr-16 pt-7">
        <h2 className="text-[24px] font-medium leading-[29px] tracking-[-0.4px] text-foreground">{emailName(e.kind)}</h2>
        {isEmailKind(e.kind) && <p className="mt-1 text-[13.5px] text-muted-foreground">{EMAIL_KINDS[e.kind].when}.</p>}
      </header>
      <dl className="border-b border-border px-6 py-3 text-[13.5px] leading-[19px]">
        {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[104px_1fr] gap-4 border-b border-border py-3 last:border-0"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 text-foreground">{v}</dd></div>)}
      </dl>
      <section className="px-6 py-6">
        <h3 className="text-[15px] font-medium text-foreground">{e.subject}</h3>
        <p className="mt-4 whitespace-pre-wrap break-words text-[14px] leading-[22px] text-foreground">{e.text}</p>
        {/••••/.test(e.subject + e.text) && <p className="mt-5 text-[12.5px] leading-[18px] text-muted-foreground">Codes and unsubscribe links are never saved, so they show as dots.</p>}
      </section>
    </div>
  );
}
