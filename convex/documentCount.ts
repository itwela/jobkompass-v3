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
