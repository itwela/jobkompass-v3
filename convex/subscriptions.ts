import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { lifetimePatch, lifetimeRevokePatch, placeSubscriptionEvent } from "./subscriptionWrites";
import { assertServerSecret as assertSharedSecret } from "./serverSecret";

// Get user's subscription
export const getUserSubscription = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return null;
    }

    // Get the user record to get convex_user_id
    const user = await ctx.db.get(userId);
    if (!user) {
      return null;
    }

    // Get convex_user_id (should always be set)
    const convexUserId = (user as any).convex_user_id || userId;

    // Find subscription - try convexUserId first, then auth userId (subscriptions may be stored under either)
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
    
    return subscription;
  },
});

/**
 * The Stripe webhook (app/api/stripe/webhook) is the only writer of subscription rows. It
 * runs on Vercel and calls these mutations over HTTP, so each one checks a server secret:
 * without it anyone could call them and give themselves a paid plan. The secret is
 * RESUME_EXPORT_SECRET, which is already set to the same value on Vercel and on Convex.
 */
function assertServerSecret(secret: string) {
  // Constant-time compare; refuses everything when the secret is unset.
  assertSharedSecret(secret);
}

/**
 * The id subscription rows are stored under. userId might be a Convex user id,
 * convex_user_id, or the old "convexId|tokenIdentifier" format.
 */
async function resolveSubscriptionUserId(ctx: MutationCtx, rawUserId: string): Promise<string> {
  let convexUserId = rawUserId;
  // Old format: "convexId|tokenIdentifier" - the convexId part comes first.
  if (rawUserId.includes("|")) convexUserId = rawUserId.split("|")[0];

  const asUserId = ctx.db.normalizeId("users", convexUserId);
  const user = asUserId ? await ctx.db.get(asUserId) : null;
  if (user) return (user as any).convex_user_id || user._id;

  const byConvexId = await ctx.db
    .query("users")
    .withIndex("by_convex_user_id", (q) => q.eq("convex_user_id", convexUserId))
    .first();
  if (byConvexId) return (byConvexId as any).convex_user_id || byConvexId._id;

  console.log(`[Subscription] Could not resolve userId ${rawUserId} to convex_user_id, using as-is`);
  return convexUserId;
}

/**
 * Whether an account still exists for the id a Stripe event carries. Events keep arriving
 * after an account is deleted (a refund, a late retry); without this check they would write
 * a new row, with the customer's name on it, for a person who asked to be deleted.
 */
async function accountExists(ctx: MutationCtx, convexUserId: string): Promise<boolean> {
  const asUserId = ctx.db.normalizeId("users", convexUserId);
  if (asUserId && (await ctx.db.get(asUserId))) return true;
  const byConvexId = await ctx.db
    .query("users")
    .withIndex("by_convex_user_id", (q) => q.eq("convex_user_id", convexUserId))
    .first();
  return !!byConvexId;
}

/** The person's row: by the resolved id first, then by the id the webhook was given. */
async function findUserRow(ctx: MutationCtx, convexUserId: string, rawUserId: string) {
  const row = await ctx.db
    .query("subscriptions")
    .withIndex("by_user", (q) => q.eq("userId", convexUserId))
    .first();
  if (row || rawUserId === convexUserId) return row;
  return await ctx.db
    .query("subscriptions")
    .withIndex("by_user", (q) => q.eq("userId", rawUserId))
    .first();
}

// Update subscription from webhook (no userId on the event: only updates an existing row)
export const updateSubscriptionFromWebhook = mutation({
  args: {
    serverSecret: v.string(),
    stripeSubscriptionId: v.string(),
    status: v.string(),
    planId: v.string(),
    currentPeriodStart: v.number(),
    currentPeriodEnd: v.number(),
    trialEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.boolean(),
  },
  handler: async (ctx, { serverSecret, ...args }) => {
    assertServerSecret(serverSecret);
    const subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_stripe_subscription", (q) => 
        q.eq("stripeSubscriptionId", args.stripeSubscriptionId)
      )
      .first();
    
    if (subscription) {
      await ctx.db.patch(subscription._id, {
        status: args.status,
        planId: args.planId,
        currentPeriodStart: args.currentPeriodStart,
        currentPeriodEnd: args.currentPeriodEnd,
        trialEnd: args.trialEnd,
        cancelAtPeriodEnd: args.cancelAtPeriodEnd,
        updatedAt: Date.now(),
      });
    } else {
      // If subscription doesn't exist, we might need userId from webhook
      // This is a fallback - ideally webhook should include userId
      throw new Error("Subscription not found");
    }
  },
});

// Update subscription with userId (for webhooks that include it)
export const updateSubscriptionWithUserId = mutation({
  args: {
    serverSecret: v.string(),
    userId: v.string(),
    name: v.optional(v.string()),
    stripeSubscriptionId: v.string(),
    stripeCustomerId: v.string(),
    status: v.string(),
    planId: v.string(),
    currentPeriodStart: v.number(),
    currentPeriodEnd: v.number(),
    trialEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.boolean(),
  },
  handler: async (ctx, { serverSecret, ...args }) => {
    assertServerSecret(serverSecret);
    const convexUserId = await resolveSubscriptionUserId(ctx, args.userId);
    const fields = {
      userId: convexUserId, // Store convex_user_id
      name: args.name, // Store name for debugging
      stripeSubscriptionId: args.stripeSubscriptionId,
      stripeCustomerId: args.stripeCustomerId,
      status: args.status,
      planId: args.planId,
      currentPeriodStart: args.currentPeriodStart,
      currentPeriodEnd: args.currentPeriodEnd,
      trialEnd: args.trialEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      updatedAt: Date.now(),
    };

    const subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_stripe_subscription", (q) => 
        q.eq("stripeSubscriptionId", args.stripeSubscriptionId)
      )
      .first();
    if (subscription) {
      await ctx.db.patch(subscription._id, fields);
      return;
    }

    // A subscription this person has no row for yet. Write it onto their existing row
    // (keeping a Lifetime purchase on it) rather than adding a second row nothing reads.
    const userRow = await findUserRow(ctx, convexUserId, args.userId);
    const place = placeSubscriptionEvent(userRow, args.status);
    if (place === "ignore") {
      console.log(`[Subscription] Ignored ${args.status} event for an older subscription; the row has a live one`);
      return;
    }
    if (place === "update-user-row" && userRow) {
      await ctx.db.patch(userRow._id, fields);
      return;
    }
    if (!(await accountExists(ctx, convexUserId))) {
      console.log(`[Subscription] Ignored ${args.status} event: no account for this id (deleted)`);
      return;
    }
    await ctx.db.insert("subscriptions", { ...fields, createdAt: fields.updatedAt });
  },
});

/**
 * A paid Lifetime checkout ($99, one payment). Idempotent: Stripe retries webhooks, and
 * the same payment id is only recorded once.
 */
export const grantLifetime = mutation({
  args: {
    serverSecret: v.string(),
    userId: v.string(),
    name: v.optional(v.string()),
    stripeCustomerId: v.string(),
    /** The Stripe payment intent (or checkout session) id of the purchase. */
    paymentId: v.string(),
  },
  handler: async (ctx, { serverSecret, ...args }) => {
    assertServerSecret(serverSecret);
    const convexUserId = await resolveSubscriptionUserId(ctx, args.userId);
    const now = Date.now();
    const userRow = await findUserRow(ctx, convexUserId, args.userId);
    if (userRow) {
      const patch = lifetimePatch(userRow, { paymentId: args.paymentId, stripeCustomerId: args.stripeCustomerId, now });
      if (patch) await ctx.db.patch(userRow._id, { ...patch, userId: convexUserId, name: args.name ?? userRow.name });
      return;
    }
    if (!(await accountExists(ctx, convexUserId))) {
      console.log(`[Subscription] Ignored Lifetime grant: no account for this id (deleted)`);
      return;
    }
    await ctx.db.insert("subscriptions", {
      userId: convexUserId,
      name: args.name,
      // The table needs a Stripe id; a Lifetime row has no subscription, so it keeps the payment.
      stripeSubscriptionId: `lifetime:${args.paymentId}`,
      stripeCustomerId: args.stripeCustomerId,
      planId: "lifetime",
      status: "active",
      currentPeriodStart: now,
      currentPeriodEnd: now,
      cancelAtPeriodEnd: false,
      lifetimePurchasedAt: now,
      lifetimePaymentId: args.paymentId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * Takes Lifetime away after its payment was fully refunded or charged back. Idempotent, and
 * keyed by the payment so it only ever touches the row that payment paid for.
 */
export const revokeLifetime = mutation({
  args: {
    serverSecret: v.string(),
    /** The Stripe payment intent id the Lifetime was bought with. */
    paymentId: v.string(),
  },
  handler: async (ctx, { serverSecret, paymentId }) => {
    assertServerSecret(serverSecret);
    const row = await ctx.db
      .query("subscriptions")
      .withIndex("by_lifetime_payment", (q) => q.eq("lifetimePaymentId", paymentId))
      .first();
    if (!row) return { revoked: false };
    const patch = lifetimeRevokePatch(row, { paymentId, now: Date.now() });
    if (!patch) return { revoked: false };
    await ctx.db.patch(row._id, patch);
    return { revoked: true };
  },
});

// Get referral by referrer
export const getReferralsByReferrer = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    
    return await ctx.db
      .query("referrals")
      .withIndex("by_referrer", (q) => q.eq("referrerUserId", userId))
      .collect();
  },
});

// Create referral. Internal: nothing in the app calls it, and as a public mutation anyone
// could write referral rows for any user ids.
export const createReferral = internalMutation({
  args: {
    referrerUserId: v.string(),
    referredUserId: v.string(),
    paddleReferralId: v.optional(v.string()),
    status: v.string(),
    rewardAmount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("referrals", {
      ...args,
      createdAt: now,
    });
  },
});

// Update referral. Internal for the same reason: it patched any referral row by id.
export const updateReferral = internalMutation({
  args: {
    referralId: v.id("referrals"),
    status: v.string(),
    rewardAmount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { referralId, ...updates } = args;
    await ctx.db.patch(referralId, updates);
  },
});

