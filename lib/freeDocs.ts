/**
 * The "free docs left" line shown next to every button that spends one of the Free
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

/** True when the action can go ahead. Unknown or paid (null) is left to the server. */
export function canSpendFreeDoc(state: FreeDocsState | null): boolean {
  return state === null || state.left > 0;
}

/**
 * "Uses 1 free doc. 2 of 2 left this month."
 * "Updating uses your last free doc this month."
 * "You've used your 2 free docs this month."
 */
export function freeDocsLine(state: FreeDocsState, action: FreeDocsAction = "generate"): string {
  const uses = action === "update" ? "Updating uses" : "Uses";
  if (state.left <= 0) return `You've used your ${state.limit} free docs this month.`;
  if (state.left === 1) return `${uses} your last free doc this month.`;
  return `${uses} 1 free doc. ${state.left} of ${state.limit} left this month.`;
}
