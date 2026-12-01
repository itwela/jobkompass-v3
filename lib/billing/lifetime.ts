/**
 * Billing decisions that move people between plans. Pure (no Stripe client) so vitest can
 * cover them; the Stripe routes in app/api/stripe/ apply them.
 */

/** Subscription statuses that are still running (and can still charge). */
const RUNNING = new Set(["active", "trialing", "past_due", "unpaid", "incomplete"]);

/**
 * Dispute statuses that mean the money was or may be taken back: an open chargeback, or
 * one the bank decided against us. Inquiries (`warning_*`) are not chargebacks yet, and a
 * dispute that was won or closed as an inquiry leaves the payment standing.
 */
const CHARGEBACK = new Set(["needs_response", "under_review", "lost"]);

/**
 * Whether a Lifetime payment still counts. A full refund or a chargeback takes Lifetime
 * away; a partial refund (a goodwill credit) does not. Decided from Stripe's current state
 * every time, so retried or out-of-order webhooks all land on the same answer, and a
 * chargeback that is later won gives Lifetime back.
 */
export function lifetimeStillPaid(input: {
  paymentIntentStatus: string;
  /** Stripe sets `refunded` on the charge only when the whole amount was refunded. */
  chargeRefunded: boolean;
  disputeStatuses: string[];
}): boolean {
  if (input.paymentIntentStatus !== "succeeded") return false;
  if (input.chargeRefunded) return false;
  return !input.disputeStatuses.some((s) => CHARGEBACK.has(s));
}

export interface SubscriptionLike {
  id: string;
  status: string;
  cancel_at_period_end?: boolean | null;
  cancel_at?: number | null;
  /** Unix seconds, as Stripe sends it. */
  created?: number;
}

/**
 * What to do with someone's subscriptions once they own Lifetime, so they never pay for
 * both and never have to cancel anything themselves:
 * - a paid-up or trialing subscription stops renewing. They keep Premium for the time
 *   they already paid for (or the rest of the trial, with no charge), then Lifetime.
 * - one that is behind on payment (past_due, unpaid, incomplete) is cancelled now, so
 *   Stripe stops retrying the card.
 * Subscriptions already ending or ended are left alone, and so is one started after the
 * Lifetime purchase (`boughtAt`, unix seconds): a Lifetime owner who later adds Premium for
 * the jk CLI chose to pay for it.
 */
export function subscriptionsToStop(
  subs: SubscriptionLike[],
  boughtAt: number
): { stopRenewing: string[]; cancelNow: string[] } {
  const stopRenewing: string[] = [];
  const cancelNow: string[] = [];
  for (const s of subs) {
    if (!RUNNING.has(s.status)) continue;
    if (typeof s.created === "number" && s.created > boughtAt) continue;
    if (s.status === "active" || s.status === "trialing") {
      if (!s.cancel_at_period_end && !s.cancel_at) stopRenewing.push(s.id);
    } else {
      cancelNow.push(s.id);
    }
  }
  return { stopRenewing, cancelNow };
}

/** Shown above the pay button when someone with a running subscription buys Lifetime. */
export function lifetimeCheckoutNote(subs: SubscriptionLike[]): string | null {
  const running = subs.filter((s) => RUNNING.has(s.status));
  if (running.length === 0) return null;
  if (running.every((s) => s.status === "trialing")) {
    return "Your Premium trial ends on its own when you buy Lifetime. It won't charge you. Lifetime starts when the trial is over.";
  }
  return "Your Premium plan stops renewing when you buy Lifetime. You keep Premium for the time you already paid for, then Lifetime takes over. You won't be charged for Premium again.";
}

export interface SwitchableSubscription extends SubscriptionLike {
  items: { id: string; priceId: string }[];
}

/**
 * Someone with a running subscription picked a Premium price. A different price on a
 * subscription that is still renewing opens Stripe's confirm screen for exactly that
 * switch (monthly to quarterly or back). Anything else, such as a subscription they
 * already cancelled, opens the billing portal home, where they can renew it.
 */
export function planSwitch(
  subs: SwitchableSubscription[],
  targetPriceId: string
): { kind: "confirm"; subscriptionId: string; itemId: string } | { kind: "portal" } {
  const running = subs.filter((s) => RUNNING.has(s.status));
  if (running.length !== 1) return { kind: "portal" };
  const sub = running[0];
  if (sub.cancel_at_period_end || sub.cancel_at) return { kind: "portal" };
  if (sub.items.length !== 1) return { kind: "portal" };
  const item = sub.items[0];
  if (item.priceId === targetPriceId) return { kind: "portal" };
  return { kind: "confirm", subscriptionId: sub.id, itemId: item.id };
}
