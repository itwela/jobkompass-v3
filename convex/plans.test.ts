import { describe, expect, it } from "vitest";
import {
  effectivePlanId,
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
} from "./plans";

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

  it("grants the tier while trialing or past_due", () => {
    expect(planRank({ planId: "premium", status: "trialing" })).toBe(RANK_PREMIUM);
    expect(planRank({ planId: "pro", status: "past_due" })).toBe(RANK_PREMIUM);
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
