/** What one person did, newest day first: the activity log joined with their AI use. */
import { describe, type AccountEvent } from "../../convex/accountEventsModel";
import { dayOf } from "../../convex/aiUsageModel";

export interface AiCall { at: number; runId: string; trigger: string; surface: string; status: string }
export interface Line { key: string; at: number; text: string; bad: boolean; runId?: string }
export interface TimelineDay { day: string; lines: Line[] }

/** The log already says these happened, with the reason when they failed. */
const LOGGED: Record<string, string> = { "import-resume": "resume_read", "add-job": "job_saved", "tailor-resume": "resume_written" };
const NEAR_MS = 5 * 60_000;

export function timelineOf(events: AccountEvent[], calls: AiCall[], titles: { trigger: (id: string) => string; surface: (id: string) => string }): TimelineDay[] {
  const lines: Line[] = events.map((e, i) => ({ key: `e${i}-${e.at}`, at: e.at, ...describe(e) }));
  const runs = new Map<string, AiCall[]>();
  for (const c of calls) runs.set(c.runId, [...(runs.get(c.runId) ?? []), c]);
  for (const [runId, list] of runs) {
    const first = list.reduce((a, c) => (c.at < a.at ? c : a));
    if (first.trigger === "rename-chat") continue; // JobKompass does this by itself
    const same = LOGGED[first.trigger];
    if (same && events.some((e) => e.event === same && Math.abs(e.at - first.at) < NEAR_MS)) continue;
    const bad = list.every((c) => c.status !== "ok");
    lines.push({ key: runId, at: first.at, runId, bad, text: `${titles.trigger(first.trigger)}${first.surface === "web" ? "" : `, ${titles.surface(first.surface)}`}${bad ? ": the AI did not answer" : ""}` });
  }
  const days = new Map<string, Line[]>();
  for (const line of lines.sort((a, b) => b.at - a.at)) {
    const day = dayOf(line.at);
    days.set(day, [...(days.get(day) ?? []), line]);
  }
  return [...days].map(([day, list]) => ({ day, lines: list }));
}
