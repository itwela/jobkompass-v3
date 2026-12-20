import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { GenericActionCtx } from "convex/server";
import type { DataModel, Id } from "../_generated/dataModel";
import type { KeyIdentity } from "./keyIdentity";
import { sha256Hex } from "./keys";
import { requiredPlanLabel, type PlanRank } from "../plans";

export type AgentErrorData = { agentError: true; status: number; code: string; message: string; hint?: string };

/**
 * An expected, user-facing agent API failure (quota, bad input, plan). A ConvexError so its
 * status/code/message survive being thrown inside ctx.runAction/runMutation/runQuery: a plain
 * Error subclass loses its class there and would surface as a generic 500.
 */
export class AgentError extends ConvexError<AgentErrorData> {
  constructor(status: number, code: string, message: string, hint?: string) {
    super({ agentError: true, status, code, message, ...(hint ? { hint } : {}) });
    this.message = message;
  }
  get status(): number { return this.data.status; }
  get code(): string { return this.data.code; }
  get hint(): string | undefined { return this.data.hint; }
}

/** The AgentError payload of an error thrown here or in a nested Convex function, if any. */
export function agentErrorData(err: unknown): AgentErrorData | null {
  if (!(err instanceof ConvexError)) return null;
  const data = (err as { data?: unknown }).data as Partial<AgentErrorData> | null;
  if (!data || typeof data !== "object" || data.agentError !== true) return null;
  if (typeof data.status !== "number" || typeof data.code !== "string" || typeof data.message !== "string") return null;
  return data as AgentErrorData;
}

/** The key a request authenticated with. identity is null for a legacy key (no identity set). */
export type AuthedKey = {
  userId: string;
  keyId: Id<"agentApiKeys">;
  keyName: string;
  identity: KeyIdentity | null;
  scoped: boolean;
};

export async function authenticate(
  ctx: GenericActionCtx<DataModel>,
  request: Request,
  opts?: { requireRank?: PlanRank }
): Promise<AuthedKey> {
  const header = request.headers.get("Authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!key) {
    throw new AgentError(
      401,
      "unauthorized",
      "Missing API key",
      "Send header 'Authorization: Bearer <key>'. Create a key in JobKompass under Settings -> Command Line & AI Agents."
    );
  }
  const keyHash = await sha256Hex(key);
  const match = await ctx.runQuery(internal.agent.keys.lookupByHash, { keyHash });
  if (!match) {
    throw new AgentError(401, "unauthorized", "Invalid or revoked API key", "Generate a new key and run 'jk auth login <key>'.");
  }
  await ctx.runMutation(internal.agent.keys.markUsed, { id: match.keyId });

  if (opts?.requireRank) {
    const rank = await ctx.runQuery(internal.agent.fns.agentPlanRank, {
      userId: match.userId,
    });
    if (rank < opts.requireRank) {
      throw new AgentError(
        402,
        "subscription_required",
        `The JobKompass CLI requires the ${requiredPlanLabel(opts.requireRank)} plan.`,
        "Upgrade at https://www.myjobkompass.com/pricing. Run 'jk auth status' to confirm which account this key belongs to."
      );
    }
  }

  return { userId: match.userId, keyId: match.keyId, keyName: match.keyName, identity: match.identity, scoped: match.identity !== null };
}
