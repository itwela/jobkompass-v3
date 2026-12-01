import { describe, expect, it } from "vitest";
import { lifetimePatch, lifetimeRevokePatch, placeSubscriptionEvent, rowStatusFor } from "./subscriptionWrites";
import { effectivePlanId } from "./plans";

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

  it("gives Lifetime back after it was taken away (a chargeback that was won)", () => {
    const revoked = { planId: "free", status: "canceled", lifetimeRevokedAt: 1, lifetimeRevokedPaymentId: "pi_1" };
    const patch = lifetimePatch(revoked, { paymentId: "pi_1", stripeCustomerId: "cus", now });
    expect(patch).toMatchObject({ lifetimePurchasedAt: now, lifetimePaymentId: "pi_1", planId: "lifetime", status: "active" });
    expect(patch).toHaveProperty("lifetimeRevokedAt", undefined);
    expect(effectivePlanId({ ...revoked, ...(patch as object) })).toBe("lifetime");
  });
});

describe("lifetimeRevokePatch", () => {
  const now = 1_700_000_000_000;

  it("turns a Lifetime-only row into Free", () => {
    const row = { planId: "lifetime", status: "active", lifetimePurchasedAt: 1, lifetimePaymentId: "pi_1" };
    const patch = lifetimeRevokePatch(row, { paymentId: "pi_1", now });
    expect(patch).toEqual({ lifetimeRevokedAt: now, lifetimeRevokedPaymentId: "pi_1", planId: "free", status: "canceled", updatedAt: now });
    expect(patch).toHaveProperty("lifetimePurchasedAt", undefined);
    expect(patch).toHaveProperty("lifetimePaymentId", undefined);
    // Convex removes fields patched to undefined.
    const after = { ...row, ...(patch as object), lifetimePurchasedAt: undefined };
    expect(effectivePlanId(after)).toBe("free");
  });

  it("leaves a running Premium subscription on the row alone", () => {
    const row = { planId: "premium", status: "active", lifetimePurchasedAt: 1, lifetimePaymentId: "pi_1" };
    const patch = lifetimeRevokePatch(row, { paymentId: "pi_1", now });
    expect(patch).not.toHaveProperty("planId");
    expect(effectivePlanId({ ...row, ...(patch as object), lifetimePurchasedAt: undefined })).toBe("premium");
    // ...and once that subscription ends there is no Lifetime to fall back to.
    expect(effectivePlanId({ ...row, ...(patch as object), lifetimePurchasedAt: undefined, status: "canceled" })).toBe("free");
  });

  it("ignores another payment and a Lifetime already taken away", () => {
    expect(lifetimeRevokePatch({ planId: "lifetime", lifetimePaymentId: "pi_2" }, { paymentId: "pi_1", now })).toBeNull();
    expect(lifetimeRevokePatch({ planId: "free", lifetimeRevokedPaymentId: "pi_1" } as never, { paymentId: "pi_1", now })).toBeNull();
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
