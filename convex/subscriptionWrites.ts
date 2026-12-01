/**
 * Decisions for writing Stripe events onto `subscriptions` rows. Pure (no Convex imports)
 * so vitest can cover them; convex/subscriptions.ts applies them.
 *
 * One row per person. The app reads that row with `.first()` everywhere, so a second row
 * for the same person is invisible: a new subscription or a Lifetime purchase is written
 * onto the existing row instead of inserting another one.
 */
import { LIFETIME_PLAN_ID, hasLiveSubscription, normalizePlanId, type PlanSubscriptionLike } from "./plans";

const LIVE = new Set(["active", "trialing", "past_due"]);

/**
 * A subscription event whose Stripe id matches no row. `userRow` is the person's existing
 * row, if any.
 * - no row: insert one.
 * - the row has no live subscription (free, ended, or Lifetime only): write over it.
 * - the row has a different live subscription: write over it only when this event's
 *   subscription is live too (the newer purchase). An ended old subscription is ignored,
 *   so a late "deleted" event can't switch off the plan the person is paying for now.
 */
export function placeSubscriptionEvent(
  userRow: PlanSubscriptionLike | null,
  incomingStatus: string
): "insert" | "update-user-row" | "ignore" {
  if (!userRow) return "insert";
  if (!hasLiveSubscription(userRow)) return "update-user-row";
  return LIVE.has(incomingStatus.toLowerCase()) ? "update-user-row" : "ignore";
}

/** The fields a Lifetime purchase writes onto an existing row. null = already recorded. */
export function lifetimePatch(
  row: PlanSubscriptionLike & { lifetimePaymentId?: string | null; stripeCustomerId?: string | null },
  input: { paymentId: string; stripeCustomerId: string; now: number }
): Record<string, unknown> | null {
  if (row.lifetimePaymentId === input.paymentId) return null;
  return {
    lifetimePurchasedAt: typeof row.lifetimePurchasedAt === "number" ? row.lifetimePurchasedAt : input.now,
    lifetimePaymentId: input.paymentId,
    stripeCustomerId: row.stripeCustomerId || input.stripeCustomerId,
    // A live Premium subscription stays on the row and keeps winning while it lasts;
    // otherwise the row becomes a plain Lifetime row.
    ...(hasLiveSubscription(row) ? {} : { planId: "lifetime", status: "active", cancelAtPeriodEnd: false, trialEnd: undefined }),
    // Given back (a chargeback that was won): clear the earlier revocation.
    lifetimeRevokedAt: undefined,
    lifetimeRevokedPaymentId: undefined,
    updatedAt: input.now,
  };
}

/**
 * The fields that take Lifetime away after its payment was fully refunded or charged back.
 * null = this row's Lifetime came from a different payment, or it was already taken away.
 * A Premium subscription on the same row is untouched; a Lifetime-only row becomes Free.
 */
export function lifetimeRevokePatch(
  row: PlanSubscriptionLike & { lifetimePaymentId?: string | null },
  input: { paymentId: string; now: number }
): Record<string, unknown> | null {
  if (row.lifetimePaymentId !== input.paymentId) return null;
  return {
    lifetimePurchasedAt: undefined,
    lifetimePaymentId: undefined,
    lifetimeRevokedAt: input.now,
    lifetimeRevokedPaymentId: input.paymentId,
    ...(normalizePlanId(row.planId) === LIFETIME_PLAN_ID ? { planId: "free", status: "canceled" } : {}),
    updatedAt: input.now,
  };
}

/**
 * The row status for a Stripe subscription event. Stripe keeps a subscription "active"
 * until the period it was paid for ends, even after the person schedules a cancellation;
 * it only becomes "canceled" when the subscription is deleted. Trials are stored as
 * "active" (the row's trialEnd says when the trial ends), as before.
 */
export function rowStatusFor(eventType: string, stripeStatus: string): string {
  if (eventType === "customer.subscription.deleted") return "canceled";
  return stripeStatus === "trialing" ? "active" : stripeStatus;
}
