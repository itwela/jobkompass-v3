import { cn } from "@/lib/utils";
import { lineProgress } from "@/lib/freeResumeQueue/client";
import { formatCountdown, waitPhrase } from "@/lib/freeResumeQueue/format";
import { JkTick } from "../jkBars";
import { DOT_DIGITS } from "../jk-landing/jkLandingFreeGenerator";
import { CreamButton } from "./jkFreeCreamButton";

/** What step 3 shows while a free resume waits for the next slot. Times are this browser's clock. */
export type FreeQueueView =
  /** This tab holds a place in line and runs it when the timer ends. */
  | { phase: "inLine"; deadline: number; joinedAt: number }
  /** This network already has a resume waiting, in another tab or browser. */
  | { phase: "alreadyInLine"; deadline: number }
  /** The place was used by another tab. */
  | { phase: "ticketUsed" }
  /** The turn came and went with no page here to use it. */
  | { phase: "expired" };

export interface FreeQueuePanelProps {
  view: FreeQueueView;
  /** Current time, ticked once a second by the caller. */
  now: number;
  /** Short template name, e.g. "Jake". */
  templateName: string;
  /** True when this tab still holds the resume, so "Try again" can send it. */
  canRetry: boolean;
  onLeave: () => void;
  onBack: () => void;
  onRetry: () => void;
}

const COLON = ["0", "0", "1", "0", "1", "0", "0"];
const BLANK = Array<string>(7).fill("00000");

/** The countdown as 7 rows of dots: 5x7 digits, a 1-dot colon, one unlit column between. */
export function clockRows(text: string): string[] {
  const glyphs = text.split("").map((ch) => (ch === ":" ? COLON : DOT_DIGITS[ch] ?? BLANK));
  return Array.from({ length: 7 }, (_, r) => glyphs.map((g) => g[r]).join("0"));
}

const dot = (color: string) =>
  `radial-gradient(circle at calc(var(--dot) / 2) calc(var(--dot) / 2), ${color} calc(var(--dot) / 2), transparent calc(var(--dot) / 2 + 0.5px))`;
const PITCH = "calc(var(--dot) + 2px) calc(var(--dot) + 2px)";
// Unlit dots sit back so the lit digits read at a glance.
const UNLIT = "color-mix(in srgb, var(--border) 60%, transparent)";

/** "about 8 min" that never breaks between the number and "min". */
const phrase = (ms: number) => waitPhrase(ms).replace(/ min$/, "\u00a0min");

/**
 * The wait on the page's lantern-lit dot board, the same 5x7 digits as the "Made
 * so far" counter. The board runs on in unlit dots and fades out, with the
 * landing's lantern sheen crossing them.
 */
function DotClock({ ms }: { ms: number }) {
  const rows = clockRows(formatCountdown(ms));
  return (
    <div aria-hidden className="flex gap-[2px] overflow-hidden [--dot:6px] max-[359px]:[--dot:5px] md:[--dot:8px]">
      <div className="grid shrink-0 gap-[2px]" style={{ gridTemplateColumns: `repeat(${rows[0].length}, var(--dot))` }}>
        {rows.flatMap((row, ri) =>
          row.split("").map((on, ci) => (
            <span key={`${ri}-${ci}`} className={cn("size-[var(--dot)] rounded-full transition-colors duration-300", on === "1" ? "bg-plan" : "bg-border/60")} />
          )),
        )}
      </div>
      <div className="relative h-[calc(var(--dot)*7+12px)] min-w-0 flex-1 [mask-image:linear-gradient(to_right,black_25%,transparent)]">
        <div className="absolute inset-0" style={{ backgroundImage: dot(UNLIT), backgroundSize: PITCH }} />
        <div className="jk-sheen absolute inset-0" style={{ maskImage: dot("black"), maskSize: PITCH, WebkitMaskImage: dot("black"), WebkitMaskSize: PITCH }} />
      </div>
    </div>
  );
}

function Board({ ms, progress }: { ms: number; progress?: number }) {
  return (
    <div className="mt-6 rounded-2xl border border-input bg-background px-5 pb-5 pt-[18px] md:px-6 md:pb-6 md:pt-[22px]">
      <p className="font-mono text-[10px] font-medium uppercase tracking-[1.6px] text-subtle-foreground">Starts in</p>
      <div className="mt-4">
        <DotClock ms={ms} />
      </div>
      {progress !== undefined && (
        <div className="mt-5 h-[3px] overflow-hidden rounded-full bg-input">
          <div className="h-full rounded-full bg-bar-3 transition-[width] duration-1000 ease-linear" style={{ width: `${(progress * 100).toFixed(2)}%` }} />
        </div>
      )}
    </div>
  );
}

function Heading({ title, body }: { title: string; body: string }) {
  return (
    <div role="status" aria-live="polite">
      <p className="text-balance text-[22px] font-medium tracking-[-0.3px] text-foreground md:text-[26px]">{title}</p>
      <p className="mt-1.5 text-pretty text-[14.5px] leading-[22px] text-muted-foreground">{body}</p>
    </div>
  );
}

/** The bottom row every step uses: full width on phones, inline from md. */
function Actions({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 flex flex-col items-center gap-[13px] md:mt-auto md:flex-row md:gap-5 md:pt-[34px]">{children}</div>;
}

const linkButton = "text-[13.5px] text-muted-foreground transition-colors hover:text-foreground";

/** Step 3 of the free generator while the resume waits its turn. Props only, no data fetching. */
export default function JkFreeQueuePanel({ view, now, templateName, canRetry, onLeave, onBack, onRetry }: FreeQueuePanelProps) {
  if (view.phase === "inLine") {
    const ms = view.deadline - now;
    const starting = ms <= 0;
    return (
      <div className="flex flex-1 flex-col">
        <Heading
          title={starting ? "It's your turn" : "You're in line"}
          body={
            starting
              ? `Starting your resume in the ${templateName} template.`
              : `This hour's free resumes are used up. Yours starts on its own in ${phrase(ms)}.`
          }
        />
        <Board ms={ms} progress={lineProgress(view.joinedAt, view.deadline, now)} />
        <ul className="mt-6 space-y-3">
          {[
            { tone: 1, text: "Your resume stays in this browser" },
            { tone: 2, text: "Refresh all you like. You keep your place" },
            { tone: 3, text: "Keep this tab open so it can start" },
          ].map((r) => (
            <li key={r.text} className="flex items-center gap-3 text-[14px] text-muted-foreground">
              <JkTick tone={r.tone as 1 | 2 | 3} />
              {r.text}
            </li>
          ))}
        </ul>
        <Actions>
          <button type="button" onClick={onLeave} className={linkButton}>Leave the line</button>
        </Actions>
      </div>
    );
  }

  if (view.phase === "alreadyInLine") {
    const ms = view.deadline - now;
    return (
      <div className="flex flex-1 flex-col">
        <Heading
          title="You already have a resume in line"
          body={
            ms > 0
              ? `It starts in ${phrase(ms)} in the tab where you joined. One resume can wait at a time.`
              : "It's starting now in the tab where you joined. One resume can wait at a time."
          }
        />
        <Board ms={ms} />
        <Actions>
          <button type="button" onClick={onBack} className={linkButton}>Back to your template</button>
        </Actions>
      </div>
    );
  }

  if (view.phase === "ticketUsed") {
    return (
      <div className="flex flex-1 flex-col">
        <Heading title="This one already ran" body="Another tab already used this place in line. Check that tab for your PDF." />
        <Actions>
          <button type="button" onClick={onBack} className={linkButton}>Back to your template</button>
        </Actions>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <Heading
        title="Your place in line ran out"
        body={
          canRetry
            ? "Your turn came and went while this page was away. Try again and it runs now, or you get a new place in line."
            : "Your turn came and went while this page was away. Paste your resume again to get a new place."
        }
      />
      <Actions>
        <CreamButton onClick={onRetry}>{canRetry ? "Try again" : "Start over"}</CreamButton>
        {canRetry && <button type="button" onClick={onBack} className={linkButton}>Back to your template</button>}
      </Actions>
    </div>
  );
}
