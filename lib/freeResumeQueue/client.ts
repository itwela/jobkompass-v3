import { rateLimitMessageFromResponse } from "../rateLimit/message";

/**
 * Browser-side logic for the free generator's line, kept pure so it is tested
 * without a DOM. The page wires it to fetch, IndexedDB and the Convex status query.
 */

export type QueueStatus = "waiting" | "ready" | "claimed" | "expired" | "cancelled";

/** What `freeResumeQueue.status` returns for a ticket. */
export type QueueServerStatus = { status: QueueStatus; readyAt: number; expiresAt: number } | null;

/** The request body the free generator route takes. Only ever stored in this browser. */
export type FreeResumePayload = {
  email: string;
  templateId: string;
  resumeText?: string;
  resumePdf?: string;
  styleInstructions?: string;
};

export type GenerateOutcome =
  | { kind: "pdf"; pdfBase64: string }
  | { kind: "queued"; ticket: string; readyAt: number; expiresAt: number; waitMs: number }
  | { kind: "alreadyQueued"; readyAt: number; waitMs: number; message: string }
  | { kind: "ticketUsed"; message: string }
  | { kind: "rateLimited"; message: string }
  | { kind: "limitReached"; message: string; details?: string }
  | { kind: "emailRejected"; message: string; details?: string }
  | { kind: "error"; message: string; details?: string };

type ResponseLike = {
  status: number;
  statusText?: string;
  ok?: boolean;
  headers: { get(name: string): string | null };
};

const TICKET = /^[a-f0-9]{32}$/;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** Reads the free generator route's answer into one of the cases the page handles. */
export function readGenerateResponse(res: ResponseLike, data: Record<string, unknown>): GenerateOutcome {
  const ok = res.ok ?? (res.status >= 200 && res.status < 300);
  const error = str(data.error);
  const details = str(data.details);

  if (res.status === 202 && data.queued === true && typeof data.ticket === "string" && TICKET.test(data.ticket) && num(data.readyAt)) {
    const waitMs = num(data.waitMs) ? Math.max(0, data.waitMs) : 0;
    const expiresAt = num(data.expiresAt) ? data.expiresAt : data.readyAt + waitMs;
    return { kind: "queued", ticket: data.ticket, readyAt: data.readyAt, expiresAt, waitMs };
  }
  if (res.status === 429 && data.alreadyQueued === true && num(data.readyAt)) {
    return {
      kind: "alreadyQueued",
      readyAt: data.readyAt,
      waitMs: num(data.waitMs) ? Math.max(0, data.waitMs) : 0,
      message: error ?? "You already have a resume in line.",
    };
  }
  if (res.status === 429) return { kind: "rateLimited", message: rateLimitMessageFromResponse(res) };
  if (res.status === 409 && data.ticketUsed === true) {
    return { kind: "ticketUsed", message: error ?? "This resume already ran in another tab." };
  }
  if (!ok) {
    const message = error ?? "Failed to parse resume";
    const fallback = res.status >= 500 ? `Status: ${res.status} ${res.statusText ?? ""}`.trim() : undefined;
    if (res.status === 403 && data.limitReached === true) return { kind: "limitReached", message, details };
    if (res.status === 403) return { kind: "emailRejected", message, details };
    return { kind: "error", message, details: details ?? fallback };
  }
  const pdfBase64 = str(data.pdfBase64);
  if (pdfBase64) return { kind: "pdf", pdfBase64 };
  return { kind: "error", message: "The server did not send a PDF. Please try again." };
}

/** Server clock minus this browser's clock, from a response carrying readyAt (server) and waitMs. */
export function clockSkew(readyAt: number, waitMs: number, clientNow: number): number {
  return readyAt - (clientNow + waitMs);
}

/** A server timestamp on this browser's clock. */
export function toLocalTime(serverTime: number, skewMs: number): number {
  return serverTime - skewMs;
}

/** How far through the wait we are, 0 to 1. */
export function lineProgress(joinedAt: number, deadline: number, now: number): number {
  const total = deadline - joinedAt;
  if (!(total > 0)) return now >= deadline ? 1 : 0;
  return Math.min(1, Math.max(0, (now - joinedAt) / total));
}

export type QueueAction =
  | { type: "wait"; readyAt: number; expiresAt: number }
  /** Ready: send the request again with the ticket. */
  | { type: "claim" }
  /** This tab already sent it. */
  | { type: "claiming" }
  | { type: "expired" }
  | { type: "cancelled" }
  /** Claimed, and not by this tab. */
  | { type: "usedElsewhere" };

/**
 * What the page should do for a status update. `undefined` is "still loading"
 * and returns null. A ticket the server no longer knows counts as expired.
 */
export function queueAction(status: QueueServerStatus | undefined, claimingHere: boolean): QueueAction | null {
  if (status === undefined) return null;
  if (status === null) return { type: "expired" };
  switch (status.status) {
    case "waiting":
      return { type: "wait", readyAt: status.readyAt, expiresAt: status.expiresAt };
    case "ready":
      return claimingHere ? { type: "claiming" } : { type: "claim" };
    case "claimed":
      return claimingHere ? { type: "claiming" } : { type: "usedElsewhere" };
    case "cancelled":
      return { type: "cancelled" };
    default:
      return { type: "expired" };
  }
}

/** One place in line, saved in this browser so a refresh can pick it up again. */
export type PendingQueue = {
  v: 1;
  ticket: string;
  /** Server time. */
  readyAt: number;
  /** Server time. Past this the server has given the spot up. */
  expiresAt: number;
  skewMs: number;
  /** Local time the wait started, for the progress bar. */
  joinedAt: number;
  payload: FreeResumePayload;
  pdfName?: string;
  savedAt: number;
};

/** Checks a stored record. Anything malformed is treated as nothing stored. */
export function parsePending(raw: unknown): PendingQueue | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const p = r.payload as Record<string, unknown> | undefined;
  if (r.v !== 1 || typeof r.ticket !== "string" || !TICKET.test(r.ticket)) return null;
  if (![r.readyAt, r.expiresAt, r.skewMs, r.joinedAt, r.savedAt].every(num)) return null;
  if (!p || typeof p !== "object" || !str(p.email) || !str(p.templateId)) return null;
  if (!str(p.resumeText) && !str(p.resumePdf)) return null;
  return raw as PendingQueue;
}

/** True once the server's deadline has passed on this browser's clock, with a minute of slack. */
export function isPendingStale(pending: PendingQueue, now: number): boolean {
  return now > toLocalTime(pending.expiresAt, pending.skewMs) + 60_000;
}
