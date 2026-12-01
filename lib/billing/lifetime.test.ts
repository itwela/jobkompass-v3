import { describe, expect, it } from "vitest";
import { lifetimeCheckoutNote, lifetimeStillPaid, planSwitch, subscriptionsToStop } from "./lifetime";

describe("lifetimeStillPaid", () => {
  const paid = { paymentIntentStatus: "succeeded", chargeRefunded: false, disputeStatuses: [] as string[] };

  it("counts a paid, untouched payment", () => {
    expect(lifetimeStillPaid(paid)).toBe(true);
  });

  it("takes Lifetime away after a full refund", () => {
    expect(lifetimeStillPaid({ ...paid, chargeRefunded: true })).toBe(false);
  });

  it("takes Lifetime away during a chargeback and after losing it", () => {
    expect(lifetimeStillPaid({ ...paid, disputeStatuses: ["needs_response"] })).toBe(false);
    expect(lifetimeStillPaid({ ...paid, disputeStatuses: ["under_review"] })).toBe(false);
    expect(lifetimeStillPaid({ ...paid, disputeStatuses: ["lost"] })).toBe(false);
  });

  it("gives Lifetime back when the chargeback is won, and ignores inquiries", () => {
    expect(lifetimeStillPaid({ ...paid, disputeStatuses: ["won"] })).toBe(true);
    expect(lifetimeStillPaid({ ...paid, disputeStatuses: ["warning_needs_response"] })).toBe(true);
    expect(lifetimeStillPaid({ ...paid, disputeStatuses: ["warning_closed"] })).toBe(true);
  });

  it("does not count a payment that never went through", () => {
    expect(lifetimeStillPaid({ ...paid, paymentIntentStatus: "processing" })).toBe(false);
    expect(lifetimeStillPaid({ ...paid, paymentIntentStatus: "canceled" })).toBe(false);
  });
});

describe("subscriptionsToStop", () => {
  const boughtAt = 1_800_000_000;

  it("stops a paid or trialing subscription at the end of its period", () => {
    expect(subscriptionsToStop([
      { id: "a", status: "active", created: boughtAt - 100 },
      { id: "t", status: "trialing" },
    ], boughtAt)).toEqual({ stopRenewing: ["a", "t"], cancelNow: [] });
  });

  it("leaves a Premium subscription started after Lifetime was bought", () => {
    expect(subscriptionsToStop([{ id: "later", status: "active", created: boughtAt + 60 }], boughtAt))
      .toEqual({ stopRenewing: [], cancelNow: [] });
  });

  it("cancels one that is behind on payment straight away", () => {
    expect(subscriptionsToStop([
      { id: "p", status: "past_due" },
      { id: "u", status: "unpaid" },
      { id: "i", status: "incomplete" },
    ], boughtAt)).toEqual({ stopRenewing: [], cancelNow: ["p", "u", "i"] });
  });

  it("leaves subscriptions that are already ending or over", () => {
    expect(subscriptionsToStop([
      { id: "e", status: "active", cancel_at_period_end: true },
      { id: "s", status: "active", cancel_at: 123 },
      { id: "c", status: "canceled" },
      { id: "x", status: "incomplete_expired" },
    ], boughtAt)).toEqual({ stopRenewing: [], cancelNow: [] });
  });
});

describe("lifetimeCheckoutNote", () => {
  it("says nothing when no subscription is running", () => {
    expect(lifetimeCheckoutNote([])).toBeNull();
    expect(lifetimeCheckoutNote([{ id: "c", status: "canceled" }])).toBeNull();
  });

  it("explains a trial ends without a charge", () => {
    expect(lifetimeCheckoutNote([{ id: "t", status: "trialing" }])).toMatch(/won't charge you/);
  });

  it("explains a paid plan stops renewing", () => {
    expect(lifetimeCheckoutNote([{ id: "a", status: "active" }])).toMatch(/stops renewing/);
  });
});

describe("planSwitch", () => {
  const monthly = { id: "sub_1", status: "active", items: [{ id: "si_1", priceId: "price_month" }] };

  it("confirms a switch to the other Premium price", () => {
    expect(planSwitch([monthly], "price_quarter")).toEqual({ kind: "confirm", subscriptionId: "sub_1", itemId: "si_1" });
    expect(planSwitch([{ ...monthly, status: "trialing" }], "price_quarter")).toEqual({ kind: "confirm", subscriptionId: "sub_1", itemId: "si_1" });
  });

  it("opens the portal home for the same price or a subscription already ending", () => {
    expect(planSwitch([monthly], "price_month")).toEqual({ kind: "portal" });
    expect(planSwitch([{ ...monthly, cancel_at_period_end: true }], "price_quarter")).toEqual({ kind: "portal" });
  });

  it("opens the portal home when it can't tell which subscription to change", () => {
    expect(planSwitch([monthly, { ...monthly, id: "sub_2" }], "price_quarter")).toEqual({ kind: "portal" });
    expect(planSwitch([], "price_quarter")).toEqual({ kind: "portal" });
    expect(planSwitch([{ ...monthly, items: [] }], "price_quarter")).toEqual({ kind: "portal" });
  });

  it("ignores ended subscriptions in the history", () => {
    expect(planSwitch([{ ...monthly, id: "old", status: "canceled" }, monthly], "price_quarter"))
      .toEqual({ kind: "confirm", subscriptionId: "sub_1", itemId: "si_1" });
  });
});
