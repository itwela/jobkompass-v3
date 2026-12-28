'use client'

/**
 * Follow-ups sent on a job, inside the job details (D05 dialog, M02 page). Read-only: agents log
 * them through the jk CLI and API. A job with none shows nothing.
 *
 *   <JkJobFollowUps jobId={job._id} className="col-span-2" />   reads the log and draws it
 *   <JkFollowUpList items={rows} />                              just the rows
 */
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CHANNEL_LABEL, followUpCount, type FollowUpFields } from "@/convex/jobFollowUpLog";
import { localDay } from "@/lib/jkJobs";
import { cn } from "@/lib/utils";
import { JkMonoLabel } from "./jkJobBits";

export type JkFollowUp = FollowUpFields & { id: string };

function FollowUpRow({ item }: { item: JkFollowUp }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-border py-3.5 md:grid-cols-[92px_minmax(0,1fr)_auto]">
      <time dateTime={new Date(item.sentAt).toISOString()} className="font-mono text-[12px] leading-5 text-muted-foreground">{localDay(new Date(item.sentAt))}</time>
      <span className="font-mono text-[12px] leading-5 text-muted-foreground md:order-last">{followUpCount(item)}</span>
      <div className="col-span-2 mt-1 min-w-0 md:col-span-1 md:mt-0">
        <p className="break-words text-[14px] leading-5 text-muted-foreground md:text-[13.5px]">
          <span className="font-medium text-foreground">{CHANNEL_LABEL[item.channel]}</span> to {item.recipient}
        </p>
        {item.subject && <p className="mt-1.5 break-words text-[14px] leading-5 text-foreground md:text-[13.5px]">{item.subject}</p>}
        <p className="mt-1 whitespace-pre-line break-words text-[13.5px] leading-5 text-muted-foreground md:text-[13px] md:leading-[19.5px]">{item.summary}</p>
        {item.body && (
          <>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => setOpen((o) => !o)}
              className="-ml-1.5 mt-1 inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {open ? "Hide message" : "Show message"}
              <ChevronDown aria-hidden className={cn("size-3.5 transition-transform", open && "rotate-180")} />
            </button>
            <p id={bodyId} hidden={!open} className="mt-1.5 whitespace-pre-wrap break-words rounded-[14px] border border-border bg-card px-4 py-[13px] text-[13.5px] leading-5 text-foreground md:text-[13px] md:leading-[19.5px]">
              {item.body}
            </p>
          </>
        )}
      </div>
    </li>
  );
}

export function JkFollowUpList({ items, className }: { items: JkFollowUp[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Follow-ups" className={className}>
      <JkMonoLabel as="p" className="mb-[9px] md:font-medium">Follow-ups</JkMonoLabel>
      <ol className="border-t border-border">{items.map((f) => <FollowUpRow key={f.id} item={f} />)}</ol>
    </section>
  );
}

export default function JkJobFollowUps({ jobId, className }: { jobId: Id<"jobs">; className?: string }) {
  const items = useQuery(api.jobFollowUps.listForJob, { jobId });
  return <JkFollowUpList items={items ?? []} className={className} />;
}
