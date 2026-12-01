import { describe, expect, it } from "vitest";
import { lifetimePatch, placeSubscriptionEvent, rowStatusFor } from "./subscriptionWrites";

describe("placeSubscriptionEvent", () => {
  it("inserts when the person has no row", () => {
    expect(placeSubscriptionEvent(null, "active")).toBe("insert");
  });

  it("writes over a row with nothing live on it (free, ended, or Lifetime only)", () => {
    expect(placeSubscriptionEvent({ planId: "free", status: "" }, "active")).toBe("update-user-row");
    expect(placeSubscriptionEvent({ planId: "premium", status: "canceled" }, "active")).toBe("update-user-row");
    expect(placeSubscriptionEvent({ planId: "lifetime", status: "active", lifetimePurchasedAt: 1 }, "active")).toBe("update-user-row");
  });

  it("lets a newer live subscription replace an older live one", () => {
    expect(placeSubscriptionEvent({ planId: "premium", status: "active" }, "active")).toBe("update-user-row");
  });

  it("ignores an ended old subscription when a live one is on the row", () => {
    expect(placeSubscriptionEvent({ planId: "premium-quarterly", status: "active" }, "canceled")).toBe("ignore");
    expect(placeSubscriptionEvent({ planId: "pro", status: "" }, "incomplete_expired")).toBe("ignore");
  });
});

describe("lifetimePatch", () => {
  const now = 1_700_000_000_000;

  it("turns a free or ended row into Lifetime", () => {
    expect(lifetimePatch({ planId: "premium", status: "canceled", stripeCustomerId: "cus_1" }, { paymentId: "pi_1", stripeCustomerId: "cus_2", now })).toEqual({
      lifetimePurchasedAt: now,
      lifetimePaymentId: "pi_1",
      stripeCustomerId: "cus_1",
      planId: "lifetime",
      status: "active",
      cancelAtPeriodEnd: false,
      trialEnd: undefined,
      updatedAt: now,
    });
  });

  it("keeps a live Premium subscription on the row and only adds Lifetime", () => {
    const patch = lifetimePatch({ planId: "premium", status: "active", stripeCustomerId: "" }, { paymentId: "pi_1", stripeCustomerId: "cus_2", now });
    expect(patch).toEqual({ lifetimePurchasedAt: now, lifetimePaymentId: "pi_1", stripeCustomerId: "cus_2", updatedAt: now });
  });

  it("records the same payment once (Stripe retries webhooks)", () => {
    expect(lifetimePatch({ planId: "lifetime", lifetimePaymentId: "pi_1" }, { paymentId: "pi_1", stripeCustomerId: "cus", now })).toBeNull();
  });
});

describe("rowStatusFor", () => {
  it("keeps a subscription active until Stripe deletes it", () => {
    expect(rowStatusFor("customer.subscription.updated", "active")).toBe("active");
    expect(rowStatusFor("customer.subscription.updated", "trialing")).toBe("active");
    expect(rowStatusFor("customer.subscription.updated", "past_due")).toBe("past_due");
    expect(rowStatusFor("customer.subscription.deleted", "active")).toBe("canceled");
    expect(rowStatusFor("checkout.session.completed", "incomplete")).toBe("incomplete");
  });
});
