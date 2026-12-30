/**
 * Writes the account activity log (convex/accountEventsModel.ts says what may go in it).
 *   joined   a new account, from convex/auth.ts
 *   step     a request our server handled: its start, then how it ended
 *   log      a setup step or a press, sent by the browser through /api/activity
 * Reading it is convex/admin.ts. A person gets it in "Download your data", and it goes with
 * the account (convex/accountTables.ts).
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { alertsUs, cleanDetail, EVENTS, fromBrowser, isEvent, isReason, isSignupProblem } from "./accountEventsModel";
import { dayOf } from "./aiUsageModel";
import { newAccount, stepFailed } from "./alerts";
import { ownerKeysFor } from "./documentUsage";
import { assertServerSecret } from "./serverSecret";

/** A person clicking for an hour stays under this; a script does not. */
const HOURLY_LIMIT = 300;
/** Longer than any route may run (maxDuration 300 s): a request still open by then is dead. */
const GIVE_UP_MS = 6 * 60_000;
const SIGNUP_PROBLEMS_PER_DAY = 5000;

async function mayWrite(ctx: MutationCtx, userId: string, now: number): Promise<boolean> {
  const recent = await ctx.db.query("accountEvents").withIndex("by_user_at", (q) => q.eq("userId", userId).gte("at", now - 3_600_000)).take(HOURLY_LIMIT);
  return recent.length < HOURLY_LIMIT;
}

/** The id rows are stored under, or null for a deleted account. */
async function ownerOf(ctx: MutationCtx, rawId: string): Promise<string | null> {
  const id = ctx.db.normalizeId("users", rawId);
  if (!id || !(await ctx.db.get(id))) return null;
  const keys = await ownerKeysFor(ctx, rawId);
  return keys[keys.length - 1];
}

export const joined = internalMutation({
  args: { userId: v.string(), method: v.string() },
  handler: async (ctx, args) => {
    const userId = await ownerOf(ctx, args.userId);
    if (!userId) return null;
    await ctx.db.insert("accountEvents", { userId, at: Date.now(), event: "account_created", detail: cleanDetail("account_created", args.method) });
    await newAccount(ctx, args.userId);
    return null;
  },
});

export const step = mutation({
  args: {
    serverSecret: v.string(),
    runId: v.string(),
    event: v.string(),
    at: v.number(),
    outcome: v.union(v.literal("started"), v.literal("ok"), v.literal("failed")),
    detail: v.optional(v.string()),
    reason: v.optional(v.string()),
    ms: v.optional(v.number()),
  },
  handler: async (ctx, { serverSecret, ...args }) => {
    assertServerSecret(serverSecret);
    if (!isEvent(args.event) || EVENTS[args.event].from !== "server") return null;
    const row = {
      outcome: args.outcome,
      detail: cleanDetail(args.event, args.detail),
      reason: args.outcome === "failed" ? (isReason(args.reason) ? args.reason : "crashed") : undefined,
      ms: args.ms,
    };
    const open = await ctx.db.query("accountEvents").withIndex("by_run", (q) => q.eq("runId", args.runId)).unique();
    // The end is found by the run id alone: a session can expire while a resume is written.
    if (open) {
      if (args.outcome === "started") return null;
      await ctx.db.patch(open._id, row);
      if (alertsUs(row.reason)) await stepFailed(ctx, { ...open, ...row });
      return null;
    }
    const authId = await getAuthUserId(ctx);
    const userId = authId ? await ownerOf(ctx, authId) : null;
    if (!userId || !(await mayWrite(ctx, userId, Date.now()))) return null;
    const saved = { userId, at: args.at, event: args.event, runId: args.runId, ...row };
    const id = await ctx.db.insert("accountEvents", saved);
    if (args.outcome === "started") await ctx.scheduler.runAfter(GIVE_UP_MS, internal.accountEvents.giveUp, { id });
    else if (alertsUs(row.reason)) await stepFailed(ctx, saved);
    return null;
  },
});

/** A request that started and never reported back: the server stopped it or it crashed hard. */
export const giveUp = internalMutation({
  args: { id: v.id("accountEvents") },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row || row.outcome !== "started") return null;
    const end = { outcome: "failed", reason: "never_finished" };
    await ctx.db.patch(id, end);
    await stepFailed(ctx, { ...row, ...end });
    return null;
  },
});

export const log = mutation({
  args: { serverSecret: v.string(), event: v.string(), detail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret);
    const event = fromBrowser(args);
    const authId = event ? await getAuthUserId(ctx) : null;
    const userId = authId ? await ownerOf(ctx, authId) : null;
    if (!event || !userId) return null;
    const at = Date.now();
    if (!(await mayWrite(ctx, userId, at))) return null;
    // The same step twice in a row is a page reload, not a second step.
    const last = await ctx.db.query("accountEvents").withIndex("by_user_at", (q) => q.eq("userId", userId)).order("desc").first();
    if (last && last.event === event.event && last.detail === event.detail && at - last.at < 60_000) return null;
    await ctx.db.insert("accountEvents", { userId, at, ...event });
    return null;
  },
});

export const signupProblem = mutation({
  args: { serverSecret: v.string(), reason: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret);
    if (!isSignupProblem(args.reason)) return null;
    const day = dayOf(Date.now());
    const row = await ctx.db.query("signupProblems").withIndex("by_day_reason", (q) => q.eq("day", day).eq("reason", args.reason)).unique();
    if (!row) await ctx.db.insert("signupProblems", { day, reason: args.reason, count: 1 });
    else if (row.count < SIGNUP_PROBLEMS_PER_DAY) await ctx.db.patch(row._id, { count: row.count + 1 });
    return null;
  },
});
