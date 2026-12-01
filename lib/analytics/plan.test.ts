import { describe, expect, it } from "vitest";
import { planFromPriceId } from "./plan";

describe("planFromPriceId", () => {
  const env = {
    NEXT_PUBLIC_STRIPE_STARTER_PRICE_ID: "price_starter",
    NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID: "price_plus",
    NEXT_PUBLIC_STRIPE_PLUS_ANNUAL_PRICE_ID: "price_plus_year",
    NEXT_PUBLIC_STRIPE_PRO_PRICE_ID: "price_pro",
    NEXT_PUBLIC_STRIPE_PRO_ANNUAL_PRICE_ID: "price_pro_year",
    NEXT_PUBLIC_STRIPE_PREMIUM_QUARTERLY_PRICE_ID: "price_premium_q",
    NEXT_PUBLIC_STRIPE_LIFETIME_PRICE_ID: "price_lifetime",
  };

  it("maps the prices on sale to the v2 plans", () => {
    // Premium monthly is the old Pro price until a Premium price is set.
    expect(planFromPriceId("price_pro", env)).toEqual({ plan_id: "premium", interval: "month" });
    expect(planFromPriceId("price_premium_q", env)).toEqual({ plan_id: "premium-quarterly", interval: "quarter" });
    expect(planFromPriceId("price_lifetime", env)).toEqual({ plan_id: "lifetime", interval: "one_time" });
  });

  it("still maps the old prices", () => {
    expect(planFromPriceId("price_starter", env)).toEqual({ plan_id: "starter", interval: "one_time" });
    expect(planFromPriceId("price_plus_year", env)).toEqual({ plan_id: "plus-annual", interval: "year" });
    expect(planFromPriceId("price_pro_year", env)).toEqual({ plan_id: "pro-annual", interval: "year" });
  });

  it("keeps the old Pro price as Pro once a separate Premium price is set", () => {
    const withPremium = { ...env, NEXT_PUBLIC_STRIPE_PREMIUM_PRICE_ID: "price_premium" };
    expect(planFromPriceId("price_premium", withPremium)).toEqual({ plan_id: "premium", interval: "month" });
    expect(planFromPriceId("price_pro", withPremium)).toEqual({ plan_id: "pro", interval: "month" });
  });

  it("returns null for an unknown price so the id is not forwarded", () => {
    expect(planFromPriceId("price_live_secret", env)).toBeNull();
    expect(planFromPriceId("", env)).toBeNull();
  });
});
