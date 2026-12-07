/**
 * The monthly AI document limit, as the chat sees it. The resume and cover letter tools
 * (app/ai/tools/file.ts) return `{ limitReached: true, used, limit, planId }` instead of
 * writing a document. The chat route stops the run there and replies with
 * documentLimitMessage; the chat window reads the same result off the saved tool calls to
 * show the Upgrade button, so a reloaded thread shows it too.
 */
import { normalizePlanId, PLAN_SPECS } from "@/convex/plans";
import { unwrapToolResult, type ChatToolCall } from "@/lib/chat/toolTrace";

export const DOCUMENT_TOOL_NAMES = ["createResumeJakeTemplate", "createCoverLetterJakeTemplate"];

export interface ChatDocumentLimit {
  used: number;
  limit: number;
  planId: string;
}

/** What canGenerateDocument returns (convex/usage.ts). */
export interface DocumentGateCheck {
  allowed?: boolean;
  reason?: string;
  used?: number;
  limit?: number;
  planId?: string;
}

/**
 * What a document tool returns when it may not write. Null when it may.
 * Only a real limit (the check has a number) is `limitReached`; a signed-out check is not,
 * so nobody is asked to upgrade because their session ran out.
 */
export function documentGateResult(check: DocumentGateCheck | null | undefined, kind: "resume" | "cover letter") {
  if (check?.allowed) return null;
  if (typeof check?.limit !== "number") {
    return {
      success: false as const,
      error: check?.reason || "Not signed in",
      message: `Sign in again to write a ${kind}.`,
    };
  }
  const hit: ChatDocumentLimit = {
    used: typeof check.used === "number" ? Math.min(Math.max(check.used, 0), check.limit) : check.limit,
    limit: check.limit,
    planId: normalizePlanId(check.planId),
  };
  return {
    success: false as const,
    error: "Document limit reached",
    message: documentLimitMessage(hit),
    limitReached: true as const,
    ...hit,
  };
}

/** The limit one tool result reports, or null. Accepts the raw result or its serialised form. */
export function documentLimitFromResult(result: unknown): ChatDocumentLimit | null {
  const r = unwrapToolResult(result);
  if (r.limitReached !== true) return null;
  const planId = normalizePlanId(typeof r.planId === "string" ? r.planId : null);
  const limit = typeof r.limit === "number" && r.limit >= 0 ? r.limit : PLAN_SPECS[planId].documentsPerMonth;
  const used = typeof r.used === "number" ? Math.min(Math.max(r.used, 0), limit) : limit;
  return { used, limit, planId };
}

/** The first document limit a turn's tool calls hit, or null. */
export function documentLimitFromToolCalls(calls: ChatToolCall[] | undefined): ChatDocumentLimit | null {
  for (const call of calls ?? []) {
    if (!DOCUMENT_TOOL_NAMES.includes(call.name)) continue;
    const hit = documentLimitFromResult(call.result);
    if (hit) return hit;
  }
  return null;
}

/** "You've used 2 of 2 free AI documents this month." */
export function documentLimitMessage(hit: ChatDocumentLimit): string {
  const free = normalizePlanId(hit.planId) === "free" ? "free " : "";
  return `You've used ${hit.used} of ${hit.limit} ${free}AI documents this month.`;
}

/**
 * The agent's toolUseBehavior: when a document tool reports the limit, end the run with
 * the limit message instead of asking the model again. Other results carry on as usual.
 */
export function stopOnDocumentLimit(
  _context: unknown,
  results: Array<{ type: string; tool: { name: string }; output?: unknown }>,
): { isFinalOutput: false; isInterrupted: undefined } | { isFinalOutput: true; isInterrupted: undefined; finalOutput: string } {
  for (const r of results) {
    if (r.type !== "function_output" || !DOCUMENT_TOOL_NAMES.includes(r.tool.name)) continue;
    const hit = documentLimitFromResult(r.output);
    if (hit) return { isFinalOutput: true, isInterrupted: undefined, finalOutput: documentLimitMessage(hit) };
  }
  return { isFinalOutput: false, isInterrupted: undefined };
}
