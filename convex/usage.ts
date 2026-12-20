import { query, mutation, internalMutation, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { jobLimitFor, planRank, PLAN_SPECS } from "./plans";
import {
  checkDocumentQuota,
  expireReservationRow,
  documentUsageFor,
  ownerKeysFor,
  releaseReservation,
  reserveDocumentSlot,
  reserveRerun as reserveRerunSlot,
} from "./documentUsage";

/**
 * The signed-in caller's plan rank, for app-side callers that need to pass a
 * rank to the resume export route. Read-only: job-limit behavior below is
 * untouched by this.
 */
/** The signed-in user's plan rank (0 when signed out). Shared by queries and mutations. */
export async function planRankForUser(ctx: QueryCtx, userId: Id<"users"> | null) {
  if (!userId) return 0;
  const user = await ctx.db.get(userId);
  if (!user) return 0;
  const convexUserId = (user as any).convex_user_id || userId;
  let subscription = await ctx.db
    .query("subscriptions")
    .withIndex("by_user", (q) => q.eq("userId", convexUserId))
    .first();
  if (!subscription && convexUserId !== userId) {
    subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
  }
  return planRank(subscription);
}

export const currentPlanRank = query({
  args: {},
  handler: async (ctx) => planRankForUser(ctx, await getAuthUserId(ctx)),
});

// Get user's usage stats for feature gating
export const getUserUsage = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return null;
    }

    // Get user to access convex_user_id
    const user = await ctx.db.get(userId);
    if (!user) {
      return null;
    }

    const convexUserId = (user as any).convex_user_id || userId;
    const now = Date.now();

    // AI documents this month: the usage ledger (deletes never lower it), or the rows that
    // still exist, whichever is larger, plus generations in flight (convex/documentUsage.ts).
    const keys = await ownerKeysFor(ctx, userId);
    const { used: documentsGeneratedThisMonth, monthStart } = await documentUsageFor(ctx, keys, now);

    // Count total jobs - use userId (convex_user_id) only
    const allJobs = await ctx.db
      .query("jobs")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();

    const jobsCount = allJobs.length;

    return {
      documentsGeneratedThisMonth,
      jobsCount,
      monthStart,
    };
  },
});

// Check if user can generate a document (server-side). Read-only: the UI and early
// fast-fail use it. Generation itself must go through reserveDocument (below) and the
// save mutation, which hold and confirm the slot atomically.
export const canGenerateDocument = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return { allowed: false, reason: "Not authenticated" };
    }
    const user = await ctx.db.get(userId);
    if (!user) {
      return { allowed: false, reason: "User not found" };
    }
    // The plan's monthly AI documents (convex/plans.ts): Free 2, Lifetime 60, Premium 180.
    const check = await checkDocumentQuota(ctx, userId);
    return check.allowed
      ? { allowed: true, used: check.used, limit: check.limit }
      : { allowed: false, reason: check.reason, used: check.used, limit: check.limit, planId: check.planId };
  },
});

/** What reserveDocument / reserveRerun return: canGenerateDocument's shape plus the hold. */
export type ReservationResult = {
  allowed: boolean;
  reason?: string;
  used?: number;
  limit?: number;
  planId?: string;
  /** Pass to the save mutation (it confirms the hold), or to releaseDocument if the work fails. */
  reservationId?: Id<"documentUsage">;
  /** reserveRerun only: this rewrite is the resume's free answers update. */
  free?: boolean;
};

/**
 * Holds one AI document slot before the expensive work starts (the check and the hold are
 * one transaction, so parallel requests cannot all pass). Same shape as canGenerateDocument
 * plus `reservationId`: pass it to the save mutation, or to releaseDocument if the work fails.
 */
export const reserveDocument = mutation({
  args: { kind: v.union(v.literal("resume"), v.literal("coverLetter")) },
  handler: async (ctx, { kind }): Promise<ReservationResult> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { allowed: false, reason: "Not authenticated" };
    return await reserveDocumentSlot(ctx, userId, kind);
  },
});

/**
 * Holds an answers update (in-place AI rewrite) of one of the caller's resumes. `free` is
 * true when this one is the resume's free update (only a tailored resume the AI wrote).
 */
export const reserveRerun = mutation({
  args: { resumeId: v.id("resumes") },
  handler: async (ctx, { resumeId }): Promise<ReservationResult> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { allowed: false, reason: "Not authenticated" };
    const identity = await ctx.auth.getUserIdentity();
    const resume = await ctx.db.get(resumeId);
    if (!resume || (resume.userId !== userId && resume.userId !== identity?.tokenIdentifier)) {
      throw new Error("Resume not found or access denied");
    }
    return await reserveRerunSlot(ctx, userId, resume);
  },
});

/** Gives back a slot whose work failed. Only a pending reservation of the caller's can be released. */
export const releaseDocument = mutation({
  args: { reservationId: v.id("documentUsage") },
  handler: async (ctx, { reservationId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { released: false };
    return { released: await releaseReservation(ctx, userId, reservationId) };
  },
});

// Check if user can add a job (server-side)
export const canAddJob = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return { allowed: false, reason: "Not authenticated" };
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      return { allowed: false, reason: "User not found" };
    }

    const convexUserId = (user as any).convex_user_id || userId;

    // Get subscription - try both convexUserId and userId
    let subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .first();
    if (!subscription && convexUserId !== userId) {
      subscription = await ctx.db
        .query("subscriptions")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .first();
    }

    const rawStatus = (subscription?.status || "").toLowerCase();

    // Job limits (convex/plans.ts): Free 10, Premium and Lifetime unlimited. A lapsed
    // Pro never drops back to the free limit (hasProPlanEver).
    const { planId, limit } = jobLimitFor(subscription);
    const planLabel = PLAN_SPECS[planId].name;
    const status = planId === "free" ? "inactive" : rawStatus || "active";
    const upgradeSuggestion = "Premium and Lifetime track unlimited jobs.";

    if (limit === null) {
      return { allowed: true, used: null, limit: null, planId, planLabel, subscriptionStatus: status };
    }

    const allJobs = await ctx.db
      .query("jobs")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();
    const used = allJobs.length;

    if (used >= limit) {
      return {
        allowed: false,
        reason: "Job limit reached",
        used,
        limit,
        planId,
        planLabel,
        subscriptionStatus: status,
        upgradeSuggestion,
      };
    }

    return { allowed: true, used, limit, planId, planLabel, subscriptionStatus: status };
  },
});

/** Scheduled by every reservation: removes it if it was never confirmed (convex/documentUsage.ts). */
export const expireReservation = internalMutation({
  args: { reservationId: v.id("documentUsage") },
  handler: async (ctx, { reservationId }) => {
    await expireReservationRow(ctx, reservationId);
  },
});
