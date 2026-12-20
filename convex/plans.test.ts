import { describe, expect, it } from "vitest";
import {
  effectivePlanId,
  hasLiveSubscription,
  hasProPlanEver,
  jobLimitFor,
  meetsTier,
  normalizePlanId,
  planLimits,
  planName,
  planRank,
  requiredPlanBadge,
  requiredPlanLabel,
  PLAN_SPECS,
  RANK_FREE,
  RANK_LIFETIME,
  RANK_PREMIUM,
  RANK_STARTER,
  SUBSCRIPTION_GRACE_MS,
} from "./plans";

const DAY = 24 * 60 * 60 * 1000;

describe("pricing v2 plans", () => {
  it("has the limits the pricing page sells", () => {
    expect(PLAN_SPECS.free).toMatchObject({ documentsPerMonth: 2, jobsLimit: 10, rank: RANK_FREE });
    expect(PLAN_SPECS.premium).toMatchObject({ documentsPerMonth: 180, jobsLimit: null, rank: RANK_PREMIUM });
    expect(PLAN_SPECS["premium-quarterly"]).toEqual(PLAN_SPECS.premium);
    expect(PLAN_SPECS.lifetime).toMatchObject({ documentsPerMonth: 60, jobsLimit: null, rank: RANK_LIFETIME });
  });

  it("keeps the old plans resolving for people already on them", () => {
    expect(PLAN_SPECS.plus).toMatchObject({ documentsPerMonth: 60, jobsLimit: 100, rank: RANK_LIFETIME });
    expect(PLAN_SPECS.pro).toMatchObject({ documentsPerMonth: 180, jobsLimit: null, rank: RANK_PREMIUM, name: "Premium" });
    expect(PLAN_SPECS.starter).toMatchObject({ documentsPerMonth: 10, jobsLimit: 100, rank: RANK_STARTER });
  });
});

describe("planRank", () => {
  it("treats a missing subscription as free", () => {
    expect(planRank(null)).toBe(RANK_FREE);
    expect(planRank(undefined)).toBe(RANK_FREE);
    expect(planRank({})).toBe(RANK_FREE);
  });

  it("ranks each active plan", () => {
    expect(planRank({ planId: "premium", status: "active" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "premium-quarterly", status: "active" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "lifetime", status: "active" })).toBe(RANK_LIFETIME);
    expect(planRank({ planId: "starter", status: "active" })).toBe(RANK_STARTER);
    expect(planRank({ planId: "plus", status: "active" })).toBe(RANK_LIFETIME);
    expect(planRank({ planId: "plus-annual", status: "active" })).toBe(RANK_LIFETIME);
    expect(planRank({ planId: "pro", status: "active" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "pro-annual", status: "active" })).toBe(RANK_PREMIUM);
  });

  it("grants the tier while trialing, and while past_due inside the grace", () => {
    expect(planRank({ planId: "premium", status: "trialing" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "pro", status: "past_due", currentPeriodEnd: Date.now() - DAY })).toBe(RANK_PREMIUM);
  });

  it("demotes a cancelled or expired subscription to free", () => {
    expect(planRank({ planId: "premium", status: "canceled" })).toBe(RANK_FREE);
    expect(planRank({ planId: "plus", status: "incomplete_expired" })).toBe(RANK_FREE);
  });

  it("honors a paid plan carrying an empty status, matching legacy records", () => {
    expect(planRank({ planId: "pro", status: "" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "free", status: "" })).toBe(RANK_FREE);
  });

  it("is case insensitive and ignores unknown plans", () => {
    expect(planRank({ planId: "PREMIUM", status: "ACTIVE" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "enterprise", status: "active" })).toBe(RANK_FREE);
    expect(normalizePlanId("toString")).toBe("free");
  });
});

describe("Lifetime", () => {
  it("never expires, whatever the status says", () => {
    expect(effectivePlanId({ planId: "lifetime", status: "active" })).toBe("lifetime");
    expect(effectivePlanId({ planId: "lifetime", status: "canceled" })).toBe("lifetime");
  });

  it("falls back to Lifetime when a Premium subscription on the same row ends", () => {
    const row = { planId: "premium", status: "canceled", lifetimePurchasedAt: 1 };
    expect(effectivePlanId(row)).toBe("lifetime");
    expect(planRank(row)).toBe(RANK_LIFETIME);
    expect(planLimits(row).documentsPerMonth).toBe(60);
  });

  it("lets a live Premium subscription win over Lifetime", () => {
    const row = { planId: "premium", status: "active", lifetimePurchasedAt: 1 };
    expect(effectivePlanId(row)).toBe("premium");
    expect(planLimits(row).documentsPerMonth).toBe(180);
  });

  it("beats the old Plus (same rank, unlimited jobs) and Starter", () => {
    expect(effectivePlanId({ planId: "plus", status: "active", lifetimePurchasedAt: 1 })).toBe("lifetime");
    expect(effectivePlanId({ planId: "starter", status: "active", lifetimePurchasedAt: 1 })).toBe("lifetime");
  });
});

describe("planLimits", () => {
  it("uses the free limits once a subscription has ended", () => {
    expect(planLimits({ planId: "premium", status: "canceled" })).toMatchObject({ documentsPerMonth: 2, jobsLimit: 10 });
    expect(planLimits(null)).toMatchObject({ documentsPerMonth: 2, jobsLimit: 10 });
  });
});

describe("meetsTier", () => {
  it("passes at or above the required rank", () => {
    expect(meetsTier({ planId: "premium", status: "active" }, RANK_LIFETIME)).toBe(true);
    expect(meetsTier({ planId: "lifetime", status: "active" }, RANK_LIFETIME)).toBe(true);
  });

  it("fails below the required rank", () => {
    expect(meetsTier({ planId: "lifetime", status: "active" }, RANK_PREMIUM)).toBe(false);
    expect(meetsTier({ planId: "starter", status: "active" }, RANK_LIFETIME)).toBe(false);
    expect(meetsTier(null, RANK_STARTER)).toBe(false);
  });
});

describe("hasProPlanEver / jobLimitFor", () => {
  it("stays true for a cancelled old Pro plan so its job limit never demotes", () => {
    expect(hasProPlanEver({ planId: "pro", status: "canceled" })).toBe(true);
    expect(hasProPlanEver({ planId: "pro-annual", status: "canceled" })).toBe(true);
    expect(jobLimitFor({ planId: "pro", status: "canceled" }).limit).toBeNull();
  });

  it("does not extend to Premium: a cancelled trial must not keep unlimited jobs", () => {
    expect(hasProPlanEver({ planId: "premium", status: "canceled" })).toBe(false);
    expect(hasProPlanEver({ planId: "premium-quarterly", status: "canceled" })).toBe(false);
    expect(jobLimitFor({ planId: "premium", status: "canceled" })).toEqual({ planId: "free", limit: 10 });
    expect(jobLimitFor({ planId: "premium", status: "active" })).toEqual({ planId: "premium", limit: null });
  });

  it("is false for every other plan", () => {
    expect(hasProPlanEver({ planId: "plus", status: "active" })).toBe(false);
    expect(hasProPlanEver({ planId: "lifetime", status: "active" })).toBe(false);
    expect(hasProPlanEver(null)).toBe(false);
  });

  it("gives each plan its job limit", () => {
    expect(jobLimitFor(null)).toEqual({ planId: "free", limit: 10 });
    expect(jobLimitFor({ planId: "lifetime", status: "active" })).toEqual({ planId: "lifetime", limit: null });
    expect(jobLimitFor({ planId: "plus", status: "active" })).toEqual({ planId: "plus", limit: 100 });
    expect(jobLimitFor({ planId: "plus", status: "canceled" })).toEqual({ planId: "free", limit: 10 });
  });
});

describe("names", () => {
  it("names the plan someone is on", () => {
    expect(planName(null)).toBe("Free");
    expect(planName({ planId: "pro", status: "active" })).toBe("Premium");
    expect(planName({ planId: "premium-quarterly", status: "active" })).toBe("Premium");
    expect(planName({ planId: "lifetime" })).toBe("Lifetime");
    expect(planName({ planId: "plus", status: "active" })).toBe("Plus");
  });

  it("names what a rank needs", () => {
    expect(requiredPlanLabel(RANK_FREE)).toBe("Free");
    expect(requiredPlanLabel(RANK_STARTER)).toBe("Premium or Lifetime");
    expect(requiredPlanLabel(RANK_LIFETIME)).toBe("Premium or Lifetime");
    expect(requiredPlanLabel(RANK_PREMIUM)).toBe("Premium");
    expect(requiredPlanBadge(RANK_FREE)).toBe("Free");
    expect(requiredPlanBadge(RANK_LIFETIME)).toBe("Premium");
  });
});

describe("time-bound subscriptions", () => {
  const now = Date.UTC(2026, 11, 20);

  it("uses a 7-day grace", () => {
    expect(SUBSCRIPTION_GRACE_MS).toBe(7 * DAY);
  });

  it("keeps an active subscription live through its period and the grace", () => {
    expect(hasLiveSubscription({ planId: "premium", status: "active", currentPeriodEnd: now + 20 * DAY }, now)).toBe(true);
    expect(hasLiveSubscription({ planId: "premium", status: "active", currentPeriodEnd: now - 6 * DAY }, now)).toBe(true);
  });

  it("drops trialing and past_due rows whose period ended more than 7 days ago", () => {
    for (const status of ["trialing", "past_due"]) {
      expect(hasLiveSubscription({ planId: "premium", status, currentPeriodEnd: now - 8 * DAY }, now)).toBe(false);
    }
    expect(hasLiveSubscription({ planId: "pro-annual", status: "trialing", currentPeriodEnd: now - 7 * DAY - 1 }, now)).toBe(false);
  });

  it("trusts an active row even when its stored period is stale (a missed renewal webhook must not demote a payer)", () => {
    for (const status of ["active", ""]) {
      expect(hasLiveSubscription({ planId: "premium", status, currentPeriodEnd: now - 30 * DAY }, now)).toBe(true);
    }
  });

  it("honors past_due only within 7 days of the period end", () => {
    expect(hasLiveSubscription({ planId: "premium", status: "past_due", currentPeriodEnd: now + DAY }, now)).toBe(true);
    expect(hasLiveSubscription({ planId: "premium", status: "past_due", currentPeriodEnd: now - 7 * DAY }, now)).toBe(true);
    expect(hasLiveSubscription({ planId: "premium", status: "past_due", currentPeriodEnd: now - 7 * DAY - 1 }, now)).toBe(false);
    // No period end to measure the grace from: not live.
    expect(hasLiveSubscription({ planId: "premium", status: "past_due" }, now)).toBe(false);
  });

  it("keeps legacy rows without a period end working for active/empty status", () => {
    expect(hasLiveSubscription({ planId: "pro", status: "" }, now)).toBe(true);
    expect(hasLiveSubscription({ planId: "pro", status: "active" }, now)).toBe(true);
  });

  it("never time-bounds Lifetime", () => {
    const stale = now - 400 * DAY;
    expect(effectivePlanId({ planId: "lifetime", status: "active", currentPeriodEnd: stale })).toBe("lifetime");
    // A lapsed Premium trial over a Lifetime purchase falls back to Lifetime, not Free.
    expect(effectivePlanId({ planId: "premium", status: "trialing", currentPeriodEnd: stale, lifetimePurchasedAt: 1 })).toBe("lifetime");
  });

  it("demotes a lapsed past_due row to free everywhere", () => {
    const row = { planId: "premium", status: "past_due", currentPeriodEnd: Date.now() - 30 * DAY };
    expect(planRank(row)).toBe(RANK_FREE);
    expect(planLimits(row)).toMatchObject({ documentsPerMonth: 2, jobsLimit: 10 });
    expect(meetsTier(row, RANK_LIFETIME)).toBe(false);
  });
});
