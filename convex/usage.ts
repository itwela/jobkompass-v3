import { query, mutation, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { effectivePlanId, jobLimitFor, planLimits, planRank, PLAN_SPECS } from "./plans";
import { documentsUsedSince } from "./documentCount";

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

    // Get current month start timestamp
    const now = Date.now();
    const currentMonth = new Date(now);
    currentMonth.setDate(1);
    currentMonth.setHours(0, 0, 0, 0);
    const monthStart = currentMonth.getTime();

    // Count AI-generated documents this month (resumes and cover letters with fileId)
    const allResumes = await ctx.db
      .query("resumes")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();

    const allCoverLetters = await ctx.db
      .query("coverLetters")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();

    // Generated documents this month, plus in-place AI rewrites.
    const documentsGeneratedThisMonth = documentsUsedSince(allResumes, allCoverLetters, monthStart);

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

// Check if user can generate a document (server-side)
export const canGenerateDocument = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return { allowed: false, reason: "Not authenticated" };
    }

    // Get user and subscription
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

    const planKey = effectivePlanId(subscription);
    // The plan's monthly AI documents (convex/plans.ts): Free 2, Lifetime 60, Premium 180.
    const limit = planLimits(subscription).documentsPerMonth;

    // Calculate usage inline (can't call other queries from within a query)
    // Get current month start timestamp
    const now = Date.now();
    const currentMonth = new Date(now);
    currentMonth.setDate(1);
    currentMonth.setHours(0, 0, 0, 0);
    const monthStart = currentMonth.getTime();

    // Count AI-generated documents this month
    const allResumes = await ctx.db
      .query("resumes")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();

    const allCoverLetters = await ctx.db
      .query("coverLetters")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();

    const used = documentsUsedSince(allResumes, allCoverLetters, monthStart);

    if (used >= limit) {
      return {
        allowed: false,
        reason: "Document limit reached",
        used,
        limit,
        planId: planKey,
      };
    }

    return { allowed: true, used, limit };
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
