'use client'

/**
 * Staged progress for a long wait, in the step 3 onboarding style: a slow spinner on the
 * step in progress, the steps already passed in muted text, the rest dim. Mount it when
 * the wait starts and unmount it when the response arrives; it never marks the last step
 * done on its own. Past the estimate it says it is still working. Plans and timing live
 * in lib/progress/waitSteps.ts.
 */
import { useEffect, useState } from "react";
import { JkStatusGlyph } from "@/app/jk-components/jkStatusChip";
import { waitProgress, type WaitPlan } from "@/lib/progress/waitSteps";
import { cn } from "@/lib/utils";

export default function JkWaitSteps({ plan, compact, showEstimate = true, className }: {
  plan: WaitPlan;
  /** Smaller rows for tight spots like the editor's rewrite card. */
  compact?: boolean;
  /** Hide the estimate line when the heading above already gives it. */
  showEstimate?: boolean;
  className?: string;
}) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setElapsed(Date.now() - start), 500);
    return () => clearInterval(id);
  }, [plan]);

  const { active, overdue } = waitProgress(plan, elapsed);
  const note = overdue ? plan.slowNote : showEstimate ? plan.estimate : null;

  return (
    <div className={className}>
      {/* Screen readers hear the step in progress, not the whole list on every tick. */}
      <p role="status" className="sr-only">{plan.steps[active]?.label}{overdue ? `. ${plan.slowNote}` : ""}</p>
      <ol aria-label="Progress" className={compact ? "space-y-1.5" : "space-y-[11px]"}>
        {plan.steps.map((s, i) => (
          <li
            key={s.label}
            aria-current={i === active ? "step" : undefined}
            className={cn(
              "flex items-center transition-colors duration-500",
              compact ? "gap-2 text-[14px] leading-5 lg:text-[13px]" : "gap-2.5 text-[14px] leading-5",
              i === active ? "text-foreground" : i < active ? "text-muted-foreground" : "text-subtle-foreground",
            )}
          >
            <span aria-hidden className={cn("grid shrink-0 place-items-center", compact ? "size-3.5" : "size-4")}>
              {i === active ? (
                <JkStatusGlyph status="Interested" className={cn("motion-safe:animate-spin [animation-duration:1.4s]", compact ? "size-3.5" : "size-4")} />
              ) : (
                <span className={cn("size-[7px] rounded-full", i < active ? "bg-subtle-foreground" : "border border-border-strong")} />
              )}
            </span>
            {s.label}
          </li>
        ))}
      </ol>
      {note && <p className={cn("text-[13px] leading-[18px] text-subtle-foreground", compact ? "mt-2 lg:text-[12.5px]" : "mt-4")}>{note}</p>}
    </div>
  );
}
