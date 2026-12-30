/**
 * The account activity log: what a person did in their own account, whether it worked and why
 * not. Pure code (no Convex, no Node), shared by the writer (convex/accountEvents.ts), the
 * server routes (lib/account/trackedStep.ts), the browser (lib/account/logStep.ts) and /admin.
 *
 * Every value is from a fixed list below. Nothing a person typed, no file name, no job, no
 * resume text can be stored: anything not on the lists is dropped.
 *
 * Two kinds of event:
 *   record  the account's own record: requests our server handled and the setup steps
 *   press   a button or screen inside the app. Sent only when the person has accepted
 *           analytics (lib/account/logStep.ts)
 */

/** Emails to people who stopped (convex/remindersModel.ts). */
export const REMINDERS = ["returning", "no_resume", "no_job", "quiet"] as const;
export type Reminder = (typeof REMINDERS)[number];
export const REMINDER_NAME: Record<Reminder, string> = {
  returning: "JobKompass has been rebuilt",
  no_resume: "Try an example first",
  no_job: "Try it on one job",
  quiet: "How is the search going",
};

export const SETUP_STEPS = ["resume", "job", "ready"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

const VIEWS = ["chat", "my-jobs", "documents", "interview-prep", "performance", "resources", "help", "settings", "agent-activity", "other"] as const;

interface EventSpec {
  kind: "record" | "press";
  /** Who may write it. "server" events are refused when a browser sends them. */
  from: "server" | "browser";
  detail?: readonly string[];
}

export const EVENTS = {
  account_created: { kind: "record", from: "server", detail: ["password", "google"] },
  resume_read: { kind: "record", from: "server", detail: ["pdf", "text"] },
  job_saved: { kind: "record", from: "server", detail: ["link", "text"] },
  resume_written: { kind: "record", from: "server" },
  checkout_opened: { kind: "record", from: "server" },
  email_sent: { kind: "record", from: "server", detail: REMINDERS },
  setup_step: { kind: "record", from: "browser", detail: SETUP_STEPS },
  setup_skipped: { kind: "record", from: "browser", detail: SETUP_STEPS },
  file_refused: { kind: "record", from: "browser", detail: ["word", "not_pdf", "too_big"] },
  sample_opened: { kind: "press", from: "browser" },
  file_picker_opened: { kind: "press", from: "browser" },
  paste_chosen: { kind: "press", from: "browser" },
  view_opened: { kind: "press", from: "browser", detail: VIEWS },
  upgrade_pressed: { kind: "press", from: "browser" },
  resume_downloaded: { kind: "record", from: "browser" },
} as const satisfies Record<string, EventSpec>;

export type AccountEventName = keyof typeof EVENTS;
export type Outcome = "started" | "ok" | "failed";

/** Why something failed. `ours` means JobKompass broke, so it raises an alert. */
export const REASONS = {
  no_text: { ours: false, text: "the PDF had no readable text" },
  unreadable: { ours: false, text: "the page could not be read" },
  bad_input: { ours: false, text: "nothing usable was sent" },
  too_big: { ours: false, text: "the file was over 5 MB" },
  limit: { ours: false, text: "they were out of free uses" },
  rate_limited: { ours: false, text: "too many tries in a short time" },
  no_base: { ours: false, text: "no resume was saved yet" },
  ai_failed: { ours: true, text: "the AI did not give a usable answer" },
  crashed: { ours: true, text: "JobKompass hit an error" },
  never_finished: { ours: true, text: "it never finished" },
} as const;
export type Reason = keyof typeof REASONS;

export interface AccountEvent {
  at: number;
  event: string;
  detail?: string;
  outcome?: string;
  reason?: string;
  ms?: number;
}

const own = <T extends object>(o: T, k: unknown): k is keyof T => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
export const isEvent = (name: unknown): name is AccountEventName => own(EVENTS, name);
export const isReason = (reason: unknown): reason is Reason => own(REASONS, reason);

const BY_STATUS: Record<number, Reason> = { 400: "bad_input", 402: "limit", 404: "bad_input", 409: "bad_input", 413: "too_big", 422: "unreadable", 429: "rate_limited", 502: "ai_failed" };

/** Why a reply that is not a success failed. */
export function reasonOf(status: number, code: unknown): Reason {
  return isReason(code) ? code : BY_STATUS[status] ?? "crashed";
}

/** The detail if it is on that event's list, else nothing. */
export function cleanDetail(name: AccountEventName, detail: unknown): string | undefined {
  const allowed = (EVENTS[name] as EventSpec).detail;
  return typeof detail === "string" && allowed?.includes(detail) ? detail : undefined;
}

/** A browser's event, or null when it may not send it. An unknown view is kept as "other". */
export function fromBrowser(input: { event?: unknown; detail?: unknown }): { event: AccountEventName; detail?: string } | null {
  if (!isEvent(input.event) || EVENTS[input.event].from !== "browser") return null;
  const detail = cleanDetail(input.event, input.detail) ?? (input.event === "view_opened" ? "other" : undefined);
  if ((EVENTS[input.event] as EventSpec).detail && !detail) return null;
  return { event: input.event, detail };
}

export function alertsUs(reason: string | undefined): boolean {
  return isReason(reason) && REASONS[reason].ours;
}

const STEP_NAME: Record<SetupStep, string> = { resume: "Add your resume", job: "Paste a job", ready: "Your resume is ready" };
const DO: Record<"resume_read" | "job_saved" | "resume_written", { ok: string; failed: string; started: string }> = {
  resume_read: { ok: "Added their resume", failed: "Tried to add their resume", started: "Adding their resume" },
  job_saved: { ok: "Saved a job", failed: "Tried to save a job", started: "Saving a job" },
  resume_written: { ok: "Got a resume written for a job", failed: "Tried to get a resume written", started: "Getting a resume written" },
};
const FROM: Record<string, string> = { pdf: "from a PDF", text: "by pasting the text", link: "from a link" };
const VIEW_NAME: Record<string, string> = {
  chat: "Chat", "my-jobs": "My Jobs", documents: "My Documents", "interview-prep": "Interview Prep", performance: "Performance",
  resources: "Links & Resources", help: "Help", settings: "Settings", "agent-activity": "Agent activity",
};
const REFUSED: Record<string, string> = { word: "a Word file, which JobKompass can't read yet", not_pdf: "a file that is not a PDF", too_big: "a PDF over 5 MB" };

/** One line for a person reading /admin. `bad` marks a line where something went wrong. */
export function describe(e: AccountEvent): { text: string; bad: boolean } {
  const say = (text: string, bad = false) => ({ text, bad });
  const why = isReason(e.reason) ? `: ${REASONS[e.reason].text}` : "";
  switch (e.event) {
    case "account_created": return say(e.detail === "google" ? "Made an account with Google" : "Made an account with email and password");
    case "resume_read": case "job_saved": case "resume_written": {
      const words = DO[e.event], how = e.detail ? ` ${FROM[e.detail]}` : "";
      if (e.outcome === "failed") return say(`${words.failed}${how}${why}`, true);
      return say(`${e.outcome === "started" ? words.started : words.ok}${how}`);
    }
    case "checkout_opened": return e.outcome === "failed" ? say(`Tried to open checkout${why}`, true) : say("Opened checkout");
    case "setup_step": return say(`Reached "${STEP_NAME[e.detail as SetupStep]}"`);
    case "setup_skipped": return say(`Skipped setup at "${STEP_NAME[e.detail as SetupStep]}"`);
    case "file_refused": return say(`Picked ${REFUSED[e.detail ?? ""] ?? "a file that can't be used"}`, true);
    case "email_sent": return say(`We emailed them: "${REMINDER_NAME[e.detail as Reminder] ?? "a reminder"}"`);
    case "sample_opened": return say("Opened the sample resume");
    case "file_picker_opened": return say("Pressed Choose file");
    case "paste_chosen": return say("Pressed paste the text");
    case "view_opened": return say(`Opened ${e.detail === "other" || !e.detail ? "another screen" : VIEW_NAME[e.detail] ?? e.detail}`);
    case "upgrade_pressed": return say("Pressed Upgrade");
    case "resume_downloaded": return say("Downloaded a resume");
    default: return say(e.event);
  }
}

/** How far through setup someone got. Each stage counts only when it really happened. */
export const STAGES = ["joined", "opened", "resume", "job", "written"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_NAME: Record<Stage, string> = {
  joined: "Made an account", opened: "Opened setup", resume: "Added their resume", job: "Saved a job", written: "Got a resume written",
};

export interface Progress { stage: Stage; skippedAt: SetupStep | null; problem: string | null; lastAt: number }

/**
 * Where a person is, from their events in any order. `problem` is the last thing that went
 * wrong and was not followed by the same thing working.
 */
export function progressOf(events: AccountEvent[]): Progress {
  // An email we sent is not something they did.
  const list = events.filter((e) => e.event !== "email_sent").sort((a, b) => a.at - b.at);
  let stage = 0;
  let skippedAt: SetupStep | null = null;
  const problems = new Map<string, { at: number; text: string }>();
  for (const e of list) {
    const done = e.outcome === "ok";
    const reached: Stage =
      e.event === "resume_written" && done ? "written" : e.event === "job_saved" && done ? "job" : e.event === "resume_read" && done ? "resume" : e.event === "setup_step" ? "opened" : "joined";
    stage = Math.max(stage, STAGES.indexOf(reached));
    if (e.event === "setup_skipped") skippedAt = (e.detail as SetupStep) ?? null;
    if (e.event === "resume_written" && done) skippedAt = null;
    // A refused file is a failed try at the same thing as reading the resume.
    const about = e.event === "file_refused" ? "resume_read" : e.event;
    const said = describe(e);
    if (said.bad) problems.set(about, { at: e.at, text: said.text });
    else if (done) problems.delete(about);
  }
  const problem = [...problems.values()].sort((a, b) => b.at - a.at)[0]?.text ?? null;
  return { stage: STAGES[stage], skippedAt, problem, lastAt: list[list.length - 1]?.at ?? 0 };
}

/** Why nobody got an account out of the sign-up form. Counted per day with no one attached. */
export const SIGNUP_PROBLEMS = { email_taken: "The email already had an account", password: "The password was refused", offline: "The connection dropped", google: "Google sign-in did not open", other: "Something else" } as const;
export type SignupProblem = keyof typeof SIGNUP_PROBLEMS;
export const isSignupProblem = (reason: unknown): reason is SignupProblem => own(SIGNUP_PROBLEMS, reason);
