/**
 * The "free AI documents left" line shown next to every button that spends one of the Free
 * plan's monthly AI documents (onboarding "Write my resume", Generate in the template
 * picker, the chat's tailor and cover letter cards, and "Update resume" on the bullet
 * questions card). Pure so it can be tested; the hook is hooks/useFreeDocs.ts and the
 * line is app/jk-components/jkFreeDocsNote.tsx.
 *
 * What counts as a document is decided on the server (convex/documentCount.ts). This
 * module only words it.
 */

/** "generate" writes a new document; "update" rewrites a resume with the person's answers. */
export type FreeDocsAction = "generate" | "update";

export interface FreeDocsState {
  used: number;
  limit: number;
  left: number;
}

export interface FreeDocsInput {
  /** On the Free plan right now. Paid plans never see the line. */
  isFree: boolean;
  /** Plan or usage still loading (or signed out): say nothing rather than a wrong number. */
  loading: boolean;
  /** AI documents used this month, as Settings shows them. */
  used: number | null | undefined;
  /** The plan's monthly AI documents. */
  limit: number;
}

/** What to tell a Free user, or null when there is nothing to say. */
export function freeDocsState({ isFree, loading, used, limit }: FreeDocsInput): FreeDocsState | null {
  if (!isFree || loading) return null;
  if (typeof used !== "number" || !Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
  const u = Math.max(0, Math.floor(used));
  return { used: u, limit, left: Math.max(0, limit - u) };
}

/**
 * True when the action can go ahead. Unknown or paid (null) is left to the server, and so
 * is a resume's free first update, which never spends a document.
 */
export function canSpendFreeDoc(state: FreeDocsState | null, opts: { freeUpdate?: boolean } = {}): boolean {
  return state === null || !!opts.freeUpdate || state.left > 0;
}

/** Said instead of the count when this resume's first answers update is still free. */
export const FREE_FIRST_UPDATE_LINE = "Your first update on this resume is free.";

/**
 * "Uses 1 free AI document. 2 of 2 left this month."
 * "Updating uses your last free AI document this month."
 * "You've used your 2 free AI documents this month."
 * "Your first update on this resume is free." (an update, while the resume's free one is unused)
 */
export function freeDocsLine(state: FreeDocsState, action: FreeDocsAction = "generate", opts: { freeUpdate?: boolean } = {}): string {
  if (action === "update" && opts.freeUpdate) return FREE_FIRST_UPDATE_LINE;
  const uses = action === "update" ? "Updating uses" : "Uses";
  if (state.left <= 0) return `You've used your ${state.limit} free AI documents this month.`;
  if (state.left === 1) return `${uses} your last free AI document this month.`;
  return `${uses} 1 free AI document. ${state.left} of ${state.limit} left this month.`;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The footer under "Update resume with N skills" on the must-haves list (every plan).
 * `left` is AI documents left this month, or null when unknown or unlimited.
 */
export function mustHavesUpdateLine({ freeUpdate, left }: { freeUpdate: boolean; left: number | null }): string {
  if (freeUpdate) return FREE_FIRST_UPDATE_LINE;
  if (left === 0) return "Updating rewrites the resume, which needs an AI document. You have none left this month.";
  if (left !== null) return `Updating rewrites the resume and uses 1 of your ${plural(left, "AI document")} left this month.`;
  return "Updating rewrites the resume and uses 1 AI document.";
}
