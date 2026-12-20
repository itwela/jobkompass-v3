/**
 * How many AI documents a user has used this month. Plain module: no Convex imports,
 * so queries, the agent API, the client and tests can all share it.
 *
 * A document is a resume or cover letter with a generated file, created this month.
 * A resume the user brought in themselves (uploaded, pasted, imported at onboarding) is
 * marked `uploaded` and never counts, even after it gets a PDF. A re-run (a resume
 * rewritten in place after the user answered questions) is a paid generation too, so each
 * stamp in `rerunsAt` counts as a document. The first answers update on each resume is
 * free: it sets `freeUpdateUsedAt` instead of adding a stamp.
 */
type Countable = { fileId?: unknown; createdAt: number; rerunsAt?: number[]; uploaded?: boolean };

export function documentsUsedSince(resumes: Countable[], coverLetters: Countable[], monthStart: number): number {
  const generated = (docs: Countable[]) => docs.filter((d) => d.fileId && !d.uploaded && d.createdAt >= monthStart).length;
  const reruns = resumes.reduce((n, r) => n + (r.rerunsAt ?? []).filter((t) => t >= monthStart).length, 0);
  return generated(resumes) + generated(coverLetters) + reruns;
}

/**
 * True when the next answers update on this resume is the free one. Rows saved before the
 * rule existed have no `freeUpdateUsedAt`, so each of them gets one free update too; their
 * earlier stamps keep counting as they did. Unknown (not loaded) is not free.
 */
export function hasFreeAnswersUpdate(resume: { freeUpdateUsedAt?: number | null } | null | undefined): boolean {
  return !!resume && (resume.freeUpdateUsedAt === undefined || resume.freeUpdateUsedAt === null);
}

/** Keeps the list from growing without bound; only this month's entries ever matter. */
export const MAX_RERUN_STAMPS = 200;

/**
 * The first moment of the current month, as every quota check computes it (server time).
 */
export function monthStartOf(now: number): number {
  const d = new Date(now);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * How long a reservation holds a document slot while the AI and PDF work runs. A
 * reservation that is neither confirmed (document saved) nor released (work failed) in
 * this time stops counting, so a crashed request never eats a slot for good.
 */
export const RESERVATION_MS = 20 * 60 * 1000;

/**
 * One row of the append-only usage ledger (schema table `documentUsage`). Rows are written
 * by the server when a counted generation is saved and are never removed when the
 * document is deleted, so deleting or duplicating documents cannot hand back quota.
 *
 * - `pendingUntil` set: a reservation taken before the work started, not yet confirmed.
 * - `free`: a claim on a resume's one free answers update. It never counts.
 */
export type LedgerEntry = { at: number; pendingUntil?: number; free?: boolean };

export function ledgerCounts(rows: LedgerEntry[], monthStart: number, now: number): { confirmed: number; pending: number } {
  let confirmed = 0;
  let pending = 0;
  for (const r of rows) {
    if (r.free) continue;
    if (r.pendingUntil !== undefined && r.pendingUntil !== null) {
      if (r.pendingUntil > now) pending++;
    } else if (r.at >= monthStart) {
      confirmed++;
    }
  }
  return { confirmed, pending };
}

/**
 * Documents used this month. `live` is the count from rows that still exist (what the app
 * counted before the ledger, convex/documentCount.ts documentsUsedSince), `confirmed` is the
 * ledger. Taking the larger keeps everything generated before the ledger existed counted in
 * the month it shipped, and deleting a document can never lower the ledger. Reservations in
 * flight are not in either yet, so they are added on top.
 */
export function effectiveDocumentsUsed(c: { live: number; confirmed: number; pending: number }): number {
  return Math.max(c.live, c.confirmed) + c.pending;
}

/** A resume tailored to a job by the AI writer: it records the base it came from. */
export function isTailoredResume(resume: {
  tailoredFrom?: { baseResumeId?: unknown } | null;
  tailoring?: { baseResumeId?: unknown } | null;
} | null | undefined): boolean {
  return !!resume && !!(resume.tailoredFrom?.baseResumeId || resume.tailoring?.baseResumeId);
}

/**
 * True when the next answers update on this resume is the free one. Only a tailored resume
 * the AI wrote qualifies: the user's own resumes (uploaded, pasted, imported) never do, and
 * the markers that make a resume "tailored" are only ever written by the server when it saves
 * a counted generation (convex/documents.ts).
 */
export function qualifiesForFreeAnswersUpdate(resume: {
  freeUpdateUsedAt?: number | null;
  uploaded?: boolean;
  tailoredFrom?: { baseResumeId?: unknown } | null;
  tailoring?: { baseResumeId?: unknown } | null;
} | null | undefined): boolean {
  return hasFreeAnswersUpdate(resume) && !resume!.uploaded && isTailoredResume(resume);
}

/** `data.code` of the ConvexError a save throws at the monthly limit (convex/documentUsage.ts). */
export const DOCUMENT_LIMIT_CODE = "document_limit";

/**
 * True when an error thrown by a save is the monthly limit. Works on the error a
 * ConvexHttpClient rethrows too (a ConvexError keeps its `data`).
 */
export function isDocumentLimitError(error: unknown): boolean {
  const data = (error as { data?: { code?: unknown } } | null)?.data;
  return !!data && typeof data === "object" && data.code === DOCUMENT_LIMIT_CODE;
}
