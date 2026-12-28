// Job status vocabulary shared by the status bar, chips and tables.
// Colours live in app/globals.css as --status-<key>.

export const JOB_STATUSES = [
  "Interested",
  "Applied",
  "Follow Up",
  "Callback",
  "Interviewing",
  "Offered",
  "Rejected",
  "Ghosted",
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];
type NoSpaces<S extends string> = S extends `${infer A} ${infer B}` ? `${A}${NoSpaces<B>}` : S;
/** Lower case with no spaces: "Follow Up" is "followup", as in --status-followup. */
export type StatusKey = NoSpaces<Lowercase<JobStatus>>;

const ALIASES: Record<string, StatusKey> = { offer: "offered", interview: "interviewing" };

/** Token key for a status string. Unknown values read as the neutral "ghosted". */
export function statusKey(status: string | null | undefined): StatusKey {
  const s = (status ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (ALIASES[s]) return ALIASES[s];
  return Object.keys(STATUS_BG).includes(s) ? (s as StatusKey) : "ghosted";
}

export interface StatusCount {
  status: string;
  count: number;
}

/** Width of each segment as a percentage of the bar. Bad counts are treated as zero. */
export function segmentWidths(counts: StatusCount[]): (StatusCount & { width: number })[] {
  const clean = counts.map((c) => ({ ...c, count: Number.isFinite(c.count) && c.count > 0 ? c.count : 0 }));
  const total = clean.reduce((a, c) => a + c.count, 0);
  return clean.map((c) => ({ ...c, width: total === 0 ? 0 : (c.count / total) * 100 }));
}

// Static class names so Tailwind can see them.
/** 14% wash behind a status: board column headers and the phone filter chips. */
export const STATUS_TINT: Record<StatusKey, string> = {
  interested: "bg-status-interested/14",
  applied: "bg-status-applied/14",
  followup: "bg-status-followup/14",
  callback: "bg-status-callback/14",
  interviewing: "bg-status-interviewing/14",
  offered: "bg-status-offered/14",
  rejected: "bg-status-rejected/14",
  ghosted: "bg-status-ghosted/14",
};
export const STATUS_BG: Record<StatusKey, string> = {
  interested: "bg-status-interested",
  applied: "bg-status-applied",
  followup: "bg-status-followup",
  callback: "bg-status-callback",
  interviewing: "bg-status-interviewing",
  offered: "bg-status-offered",
  rejected: "bg-status-rejected",
  ghosted: "bg-status-ghosted",
};
export const STATUS_TEXT: Record<StatusKey, string> = {
  interested: "text-status-interested",
  applied: "text-warn-ink",
  followup: "text-status-followup-ink",
  callback: "text-status-callback",
  interviewing: "text-status-interviewing",
  offered: "text-status-offered",
  rejected: "text-status-rejected",
  ghosted: "text-status-ghosted",
};
