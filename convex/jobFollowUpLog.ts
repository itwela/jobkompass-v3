// Pure helpers for the per-job follow-up log (table jobFollowUps): input checks, order and labels.
// Kept free of Convex imports so it can be unit tested and used by the app, the agent API and tests.

export const FOLLOW_UP_CHANNELS = ["email", "linkedin"] as const;
export type FollowUpChannel = (typeof FOLLOW_UP_CHANNELS)[number];

export const FOLLOW_UP_LIMITS = { recipient: 300, subject: 500, summary: 2000, body: 20_000 } as const;
/** Entries one job can hold, so reading or deleting a job's whole log always fits one transaction. */
export const MAX_FOLLOW_UPS_PER_JOB = 100;

const DAY = 86_400_000;
/** Anything earlier is almost always epoch seconds sent as milliseconds. */
const EARLIEST = Date.UTC(2000, 0, 1);

export interface FollowUpInput {
  channel: string;
  recipient: string;
  followUpNumber: number;
  totalFollowUps?: number;
  /** Epoch ms, or an ISO date / datetime. Now when left out. */
  sentAt?: number | string;
  subject?: string;
  summary: string;
  body?: string;
}

export interface FollowUpFields {
  channel: FollowUpChannel;
  recipient: string;
  followUpNumber: number;
  totalFollowUps?: number;
  sentAt: number;
  subject?: string;
  summary: string;
  body?: string;
}

/** Input the caller can fix. The message names the param and what it should be. */
export class FollowUpInputError extends Error {}

const bad = (message: string): never => {
  throw new FollowUpInputError(message);
};

/**
 * Epoch ms for a send time. A date with no time is stored as noon UTC, so it stays on that
 * day in every US and European timezone. A datetime with no offset is read as UTC.
 */
export function parseSentAt(raw: number | string | undefined, now: number): number {
  if (raw === undefined || raw === "") return now;
  const shape = "'sentAt' must be epoch milliseconds or an ISO date/datetime, e.g. 2026-12-27 or 2026-12-27T14:30:00-05:00";
  let ms: number;
  if (typeof raw === "number") ms = raw;
  else {
    const s = raw.trim();
    const date = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/.exec(s);
    if (/^\d+$/.test(s)) ms = Number(s);
    else if (date) {
      const [y, m, d] = [Number(date[1]), Number(date[2]), Number(date[3])];
      const day = new Date(Date.UTC(y, m - 1, d));
      if (day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) bad(shape);
      const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s.slice(10));
      ms = s.length === 10 ? day.getTime() + DAY / 2 : Date.parse(s.replace(" ", "T") + (hasZone ? "" : "Z"));
    } else ms = NaN;
  }
  if (!Number.isFinite(ms)) bad(shape);
  if (ms < EARLIEST) bad("'sentAt' is before the year 2000. Epoch times must be in milliseconds, not seconds");
  if (ms > now + DAY) bad("'sentAt' is in the future. Log a follow-up after it was sent");
  return Math.round(ms);
}

function text(name: keyof typeof FOLLOW_UP_LIMITS, raw: string | undefined): string | undefined {
  const value = (raw ?? "").trim();
  const max = FOLLOW_UP_LIMITS[name];
  if (value.length > max) bad(`'${name}' is too long: ${value.length} characters, the limit is ${max}`);
  return value || undefined;
}

function count(name: string, raw: number): number {
  if (!Number.isSafeInteger(raw) || raw < 1) bad(`'${name}' must be a whole number, 1 or higher`);
  return raw;
}

/** Checks and tidies one follow-up. Throws FollowUpInputError with a message the caller can act on. */
export function parseFollowUp(input: FollowUpInput, now: number): FollowUpFields {
  const channel = FOLLOW_UP_CHANNELS.find((c) => c === input.channel) ?? bad(`'channel' must be one of: ${FOLLOW_UP_CHANNELS.join(", ")}`);
  const recipient = text("recipient", input.recipient) ?? bad("'recipient' cannot be empty");
  const summary = text("summary", input.summary) ?? bad("'summary' cannot be empty");
  const subject = text("subject", input.subject);
  const body = text("body", input.body);
  const followUpNumber = count("followUpNumber", input.followUpNumber);
  const totalFollowUps = input.totalFollowUps === undefined ? undefined : count("totalFollowUps", input.totalFollowUps);
  if (totalFollowUps !== undefined && totalFollowUps < followUpNumber) {
    bad(`'totalFollowUps' (${totalFollowUps}) cannot be lower than 'followUpNumber' (${followUpNumber})`);
  }
  return {
    channel,
    recipient,
    followUpNumber,
    ...(totalFollowUps !== undefined ? { totalFollowUps } : {}),
    sentAt: parseSentAt(input.sentAt, now),
    ...(subject ? { subject } : {}),
    summary,
    ...(body ? { body } : {}),
  };
}

/** Oldest first; entries sent at the same moment go by their number, then by when they were logged. */
export function sortFollowUps<T extends { sentAt: number; followUpNumber: number; createdAt: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.sentAt - b.sentAt || a.followUpNumber - b.followUpNumber || a.createdAt - b.createdAt);
}

/** "1 of 2", or "#1" when the planned total is not known. */
export function followUpCount(f: { followUpNumber: number; totalFollowUps?: number }): string {
  return f.totalFollowUps ? `${f.followUpNumber} of ${f.totalFollowUps}` : `#${f.followUpNumber}`;
}

export const CHANNEL_LABEL: Record<FollowUpChannel, string> = { email: "Email", linkedin: "LinkedIn" };
