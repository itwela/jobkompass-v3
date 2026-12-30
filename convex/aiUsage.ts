/**
 * Writes the AI ledger. Two doors:
 *   record          our Next server (RESUME_EXPORT_SECRET); the person comes from the session token
 *   recordInternal  Convex actions (CLI, extension), which already know the person
 * Reading it is convex/admin.ts.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalAction, internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { keyFingerprint } from "../lib/ai/meter";
import { addCall, dayAndHour, dayOf, emptyTotals, sigOf, VISITOR, type UsageDims } from "./aiUsageModel";
import { ownerKeysFor } from "./documentUsage";
import { effectivePlanId } from "./plans";
import { assertServerSecret } from "./serverSecret";
import { aiCallFailed } from "./alerts";
import { fetchKeyReading } from "../lib/ai/keyReading";

const row = v.object({
  callId: v.string(),
  runId: v.string(),
  seq: v.number(),
  attempt: v.number(),
  at: v.number(),
  surface: v.string(),
  trigger: v.string(),
  step: v.string(),
  model: v.string(),
  provider: v.optional(v.string()),
  keyFp: v.optional(v.string()),
  clientKeyId: v.optional(v.string()),
  status: v.string(),
  httpStatus: v.optional(v.number()),
  finishReason: v.optional(v.string()),
  latencyMs: v.number(),
  inputTokens: v.optional(v.number()),
  outputTokens: v.optional(v.number()),
  reasoningTokens: v.optional(v.number()),
  cachedTokens: v.optional(v.number()),
  costUsd: v.optional(v.number()),
  generationId: v.optional(v.string()),
});
const event = {
  row: v.optional(row),
  rejection: v.optional(v.object({ callId: v.string(), rejected: v.string() })),
};
type Row = typeof row.type;
type Person = { userId?: string; signedIn: boolean };

/** The id rows are stored under (convex_user_id when there is one) and the plan right now. */
async function identify(ctx: MutationCtx, rawId: string): Promise<{ userId: string; plan: string } | null> {
  const id = ctx.db.normalizeId("users", rawId);
  if (!id || !(await ctx.db.get(id))) return null;
  const keys = await ownerKeysFor(ctx, rawId);
  let plan = "free";
  for (const key of [...keys].reverse()) {
    const sub = await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", key)).first();
    if (sub) { plan = effectivePlanId(sub); break; }
  }
  return { userId: keys[keys.length - 1], plan };
}

async function dailyRow(ctx: MutationCtx, dims: UsageDims, day: string) {
  const sig = sigOf(dims);
  return { sig, found: await ctx.db.query("aiUsageDaily").withIndex("by_day_sig", (q) => q.eq("day", day).eq("sig", sig)).unique() };
}

async function saveCall(ctx: MutationCtx, call: Row, person: Person): Promise<void> {
  const seen = await ctx.db.query("aiUsage").withIndex("by_call", (q) => q.eq("callId", call.callId)).unique();
  if (seen) return; // the first write landed and its reply was lost
  const who = person.userId ? await identify(ctx, person.userId) : null;
  const signedIn = person.signedIn;
  const plan = who?.plan ?? (signedIn ? "unknown" : VISITOR);
  await ctx.db.insert("aiUsage", { ...call, ...(who ? { userId: who.userId } : {}), signedIn, plan });

  if (call.status !== "ok") await aiCallFailed(ctx, call);

  const dims: UsageDims = {
    userId: who?.userId, plan, surface: call.surface, trigger: call.trigger, step: call.step,
    model: call.model, keyFp: call.keyFp, clientKeyId: call.clientKeyId,
  };
  const { day, hour } = dayAndHour(call.at);
  const { sig, found } = await dailyRow(ctx, dims, day);
  if (found) await ctx.db.patch(found._id, addCall(found, call, hour));
  else await ctx.db.insert("aiUsageDaily", { day, sig, ...dims, ...addCall(emptyTotals(), call, hour) });
}

async function saveRejection(ctx: MutationCtx, r: { callId: string; rejected: string }): Promise<void> {
  const call = await ctx.db.query("aiUsage").withIndex("by_call", (q) => q.eq("callId", r.callId)).unique();
  if (!call || call.rejected) return;
  await ctx.db.patch(call._id, { rejected: r.rejected });
  const { found } = await dailyRow(ctx, call, dayOf(call.at));
  if (found) await ctx.db.patch(found._id, { rejected: found.rejected + 1, rejectedCostUsd: found.rejectedCostUsd + (call.costUsd ?? 0) });
}

export const record = mutation({
  args: { serverSecret: v.string(), sessionLost: v.optional(v.boolean()), ...event },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret);
    const userId = await getAuthUserId(ctx);
    if (args.row) await saveCall(ctx, args.row, { userId: userId ?? undefined, signedIn: !!userId || !!args.sessionLost });
    if (args.rejection) await saveRejection(ctx, args.rejection);
    return null;
  },
});

export const recordInternal = internalMutation({
  args: { userId: v.string(), ...event },
  handler: async (ctx, args) => {
    if (args.row) await saveCall(ctx, args.row, { userId: args.userId, signedIn: true });
    if (args.rejection) await saveRejection(ctx, args.rejection);
    return null;
  },
});

/** Hourly (convex/crons.ts): asks OpenRouter what this server's key has spent and saves it. */
export const readKey = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    const key = process.env.OPENROUTER_API_KEY?.trim();
    const keyFp = await keyFingerprint(key);
    if (!key || !keyFp) return null;
    const reading = await fetchKeyReading(key);
    if (!reading) return null; // OpenRouter did not answer; the next hour tries again
    await ctx.runMutation(internal.aiUsage.saveKeyReading, {
      keyFp,
      usageUsd: reading.usageUsd,
      limitUsd: reading.limitUsd,
      limitRemainingUsd: reading.limitRemainingUsd,
      creditsBoughtUsd: reading.creditsBoughtUsd,
      creditsUsedUsd: reading.creditsUsedUsd,
    });
    await ctx.runMutation(internal.alerts.creditReading, {
      limitRemainingUsd: reading.limitRemainingUsd,
      creditLeftUsd: reading.creditsBoughtUsd !== undefined && reading.creditsUsedUsd !== undefined ? reading.creditsBoughtUsd - reading.creditsUsedUsd : undefined,
    });
    return null;
  },
});

export const saveKeyReading = internalMutation({
  args: {
    keyFp: v.string(),
    usageUsd: v.number(),
    limitUsd: v.optional(v.number()),
    limitRemainingUsd: v.optional(v.number()),
    creditsBoughtUsd: v.optional(v.number()),
    creditsUsedUsd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const at = Date.now();
    const day = dayOf(at);
    const last = await ctx.db.query("aiKeySnapshots").withIndex("by_key_day", (q) => q.eq("keyFp", args.keyFp)).order("desc").first();
    if (last?.day === day) await ctx.db.patch(last._id, { ...args, at });
    // A new day starts from the last reading, so nothing spent between readings is lost.
    else await ctx.db.insert("aiKeySnapshots", { ...args, day, at, firstUsageUsd: last?.usageUsd ?? args.usageUsd });
    return null;
  },
});
