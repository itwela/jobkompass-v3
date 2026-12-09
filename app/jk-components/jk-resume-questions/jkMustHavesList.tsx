'use client'

/**
 * Which must-haves a tailored resume shows and which it left out, with "I have this" on
 * each missing one. Confirming is the honest path: the candidate says where they used it
 * (and optionally how), and it goes through POST /api/resume/answers like any other answer.
 * Confirmations are sent together because each rewrite costs an AI document (the first
 * update on a resume is free).
 */
import { useId, useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Check, Minus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useJobKompassResume } from "@/providers/jkResumeProvider";
import { useFreeResumeUpdate } from "@/hooks/useFreeDocs";
import { mustHavesUpdateLine } from "@/lib/freeDocs";
import {
  confirmationsToAnswers,
  MAX_DETAIL_CHARS,
  optionKey,
  pickMustHaveView,
  resumeItemOptions,
  type MustHaveConfirmation,
  type MustHaveView,
} from "@/lib/resume/mustHaveConfirm";
import type { ResumeAnswersResult } from "./types";
import { usableQuestions, usableScorecard } from "./types";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function errorText(status: number, body: { error?: string }) {
  if (status === 401) return "Sign in again to update the resume.";
  if (status === 402) return "You have used every AI document on your plan this month.";
  if (status === 429) return "Too many requests right now. Wait a minute, then try again.";
  return body.error && status < 500 ? body.error : "The resume could not be rewritten. Try again.";
}

/**
 * Must-haves for one resume: what this session's rewrite returned, else what is stored on
 * the document (survives a reload), else what the caller already had (tool result).
 */
export function useMustHaves(resumeId: string | undefined, fallback: unknown) {
  const { resumes } = useJobKompassResume();
  const doc = resumeId ? (resumes ?? []).find((r: any) => String(r._id) === String(resumeId)) : undefined;
  const [fresh, setFresh] = useState<unknown>(null);
  const view = pickMustHaveView(fresh, doc?.tailoring?.mustHaves, fallback);
  const tailored = !!(doc?.tailoredFrom?.baseResumeId ?? doc?.tailoring?.baseResumeId);
  return { view, content: doc?.content as unknown, tailored, setFresh };
}

export interface JkMustHaveListProps {
  resumeId?: string;
  view: MustHaveView;
  /** The tailored resume's content, for "Where did you use it?". */
  content: unknown;
  /** False when the resume has no base to rewrite from: the list is read-only then. */
  tailored: boolean;
  onFresh?: (mustHaves: unknown) => void;
  onUpdated?: (result: ResumeAnswersResult) => void;
  className?: string;
}

export function JkMustHaveList({ resumeId, view, content, tailored, onFresh, onUpdated, className }: JkMustHaveListProps) {
  const uid = useId();
  const options = useMemo(() => resumeItemOptions(content), [content]);
  const canConfirm = !!resumeId && tailored && options.length > 0;
  const [editing, setEditing] = useState<string | null>(null);
  const [where, setWhere] = useState("");
  const [detail, setDetail] = useState("");
  const [queued, setQueued] = useState<MustHaveConfirmation[]>([]);
  const [phase, setPhase] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const usage = useQuery(api.usage.canGenerateDocument, canConfirm ? {} : "skip");
  const left = usage && Number.isFinite(usage.limit) && typeof usage.used === "number" ? Math.max(0, (usage.limit as number) - usage.used) : null;
  // The first update on a resume is free, so it is never blocked by the monthly limit.
  const freeUpdate = useFreeResumeUpdate(resumeId);

  const labelFor = (c: MustHaveConfirmation) => options.find((o) => optionKey(o) === optionKey(c))?.label ?? "";
  const queuedFor = (term: string) => queued.find((c) => c.term === term);

  const open = (term: string) => {
    const prev = queuedFor(term);
    setEditing(term);
    setWhere(prev ? optionKey(prev) : options.length === 1 ? optionKey(options[0]) : "");
    setDetail(prev?.detail ?? "");
    if (phase !== "sending") setPhase("idle");
  };

  const add = () => {
    const item = options.find((o) => optionKey(o) === where);
    if (!editing || !item) return;
    const term = editing;
    setQueued((q) => [...q.filter((c) => c.term !== term), { term, section: item.section, index: item.index, ...(detail.trim() ? { detail: detail.trim() } : {}) }]);
    setEditing(null);
  };

  const send = async () => {
    // Each answer names the job or project picked, so the skill can go in its bullets.
    const answers = confirmationsToAnswers(queued, content as Record<string, any> | null);
    if (!resumeId || !answers.length) return;
    setPhase("sending");
    setError(null);
    try {
      const res = await fetch("/api/resume/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeId, answers }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(errorText(res.status, body)); setPhase("error"); return; }
      const scorecard = usableScorecard(body.scorecard);
      if (scorecard?.mustHaves) onFresh?.(scorecard.mustHaves);
      setQueued([]);
      setPhase("done");
      onUpdated?.({ resumeId: body.resumeId ?? resumeId, content: body.content, questions: usableQuestions(body.questions), scorecard });
    } catch {
      setError("Could not reach JobKompass. Try again.");
      setPhase("error");
    }
  };

  return (
    <div className={className}>
      <ul className="space-y-[11px]" aria-label={`${view.metCount} of ${view.total} must-haves on this resume`}>
        {view.rows.map((row) => {
          const q = queuedFor(row.term);
          return (
            <li key={`${row.met ? "met" : "missing"}-${row.term}`}>
              <div className="flex items-center gap-3">
                {row.met
                  ? <Check className="size-[13px] shrink-0 text-ok" strokeWidth={2.25} aria-hidden />
                  : <Minus className="size-[13px] shrink-0 text-subtle-foreground" strokeWidth={2} aria-hidden />}
                <span className="min-w-0 flex-1 truncate text-[14px] leading-[18px] text-foreground" title={row.evidence}>
                  {row.term}
                  <span className="sr-only">{row.met ? ", on your resume" : ", not on your resume"}</span>
                </span>
                {row.met ? (
                  <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">on your resume</span>
                ) : q ? (
                  <button type="button" onClick={() => setQueued((list) => list.filter((c) => c.term !== row.term))} disabled={phase === "sending"}
                    className="shrink-0 font-mono text-[11px] text-subtle-foreground underline-offset-4 hover:text-foreground hover:underline">
                    added · undo
                  </button>
                ) : canConfirm && phase !== "sending" ? (
                  <button type="button" onClick={() => open(row.term)} aria-expanded={editing === row.term}
                    className="shrink-0 text-[13px] font-medium text-foreground underline-offset-4 hover:underline">
                    I have this
                  </button>
                ) : (
                  <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">not on your resume</span>
                )}
              </div>
              {q && <p className="mt-1 pl-[25px] text-[12.5px] leading-[17px] text-muted-foreground">{labelFor(q)}{q.detail ? `: ${q.detail}` : ""}</p>}
              {editing === row.term && (
                <form className="mt-3 rounded-[14px] border border-border bg-background p-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
                  <label htmlFor={`${uid}-where`} className="block text-[13.5px] font-medium leading-[18px] text-foreground">Where did you use {row.term}?</label>
                  <select id={`${uid}-where`} value={where} onChange={(e) => setWhere(e.target.value)}
                    className={cn("mt-2 h-11 w-full cursor-pointer rounded-[12px] border border-input bg-background px-3 text-[16px] text-foreground outline-none focus-visible:border-plan sm:h-10 sm:text-[14px]", !where && "text-subtle-foreground")}>
                    <option value="">Pick a job or project</option>
                    {options.map((o) => <option key={optionKey(o)} value={optionKey(o)}>{o.section === "projects" ? `Project: ${o.label}` : o.label}</option>)}
                  </select>
                  <label htmlFor={`${uid}-detail`} className="mt-3 block text-[13px] leading-[18px] text-muted-foreground">What did you do with it? Optional.</label>
                  <input id={`${uid}-detail`} value={detail} maxLength={MAX_DETAIL_CHARS} onChange={(e) => setDetail(e.target.value)}
                    placeholder="e.g. Built the orders API" autoComplete="off"
                    className="mt-[6px] h-11 w-full rounded-[12px] border border-input bg-background px-3 text-[16px] text-foreground outline-none placeholder:text-subtle-foreground focus-visible:border-plan sm:h-10 sm:text-[14px]" />
                  <p className="mt-2 text-[12px] leading-[16px] text-subtle-foreground">Only add it if you really used it. It is saved with your base resume.</p>
                  <div className="mt-3 flex gap-2">
                    <Button type="submit" size="sm" className="h-8 px-4 text-[13px]" disabled={!where}>Add</Button>
                    <Button type="button" size="sm" variant="secondary" className="h-8 px-4 text-[13px]" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </form>
              )}
            </li>
          );
        })}
      </ul>

      {queued.length > 0 && phase !== "sending" && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="text-[12.5px] leading-[17px] text-muted-foreground">
            {mustHavesUpdateLine({ freeUpdate, left })}
          </p>
          {phase === "error" && error && <p role="alert" className="mt-2 text-[13px] leading-[18px] text-destructive">{error}</p>}
          <Button size="sm" className="mt-3 h-9 px-5 text-[13.5px]" onClick={() => void send()} disabled={left === 0 && !freeUpdate}>
            Update resume with {plural(queued.length, "skill")}
          </Button>
        </div>
      )}
      {phase === "sending" && (
        <div className="mt-4 flex items-center gap-3" role="status" aria-live="polite">
          <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-input border-t-foreground" />
          <p className="text-[13px] text-foreground">Rewriting the resume. This takes about a minute.</p>
        </div>
      )}
      {phase === "done" && <p className="mt-3 text-[12.5px] leading-[17px] text-muted-foreground" role="status">Resume updated. What you added is saved for next time.</p>}
    </div>
  );
}
