import { describe, expect, it } from "vitest";
import { checkoutCatalog, planIdForPrice, resolveCheckout } from "./catalog";

const env = {
  NEXT_PUBLIC_STRIPE_PRO_PRICE_ID: "price_pro",
  NEXT_PUBLIC_STRIPE_PREMIUM_QUARTERLY_PRICE_ID: "price_q",
  NEXT_PUBLIC_STRIPE_LIFETIME_PRICE_ID: "price_life",
  NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID: "price_plus",
  NEXT_PUBLIC_STRIPE_STARTER_PRICE_ID: "price_starter",
};

describe("checkoutCatalog", () => {
  it("sells Premium monthly with a 3-day trial, quarterly without one, Lifetime as a one-time payment", () => {
    const c = checkoutCatalog(env);
    expect(c["premium-monthly"]).toMatchObject({ priceId: "price_pro", mode: "subscription", trialDays: 3, planId: "premium" });
    expect(c["premium-quarterly"]).toMatchObject({ priceId: "price_q", mode: "subscription", trialDays: 0, planId: "premium-quarterly" });
    expect(c.lifetime).toMatchObject({ priceId: "price_life", mode: "payment", trialDays: 0, planId: "lifetime" });
  });

  it("uses a dedicated Premium price once one is set", () => {
    expect(checkoutCatalog({ ...env, NEXT_PUBLIC_STRIPE_PREMIUM_PRICE_ID: " price_prem " })["premium-monthly"].priceId).toBe("price_prem");
  });
});

describe("resolveCheckout", () => {
  it("resolves a plan the browser asks for", () => {
    expect(resolveCheckout({ plan: "lifetime" }, env)?.priceId).toBe("price_life");
    expect(resolveCheckout({ plan: "premium-quarterly" }, env)?.priceId).toBe("price_q");
  });

  it("refuses a plan whose price is not configured", () => {
    expect(resolveCheckout({ plan: "lifetime" }, { NEXT_PUBLIC_STRIPE_PRO_PRICE_ID: "price_pro" })).toBeNull();
  });

  it("accepts an old-style price id only when it is on sale now", () => {
    expect(resolveCheckout({ priceId: "price_pro" }, env)?.checkout).toBe("premium-monthly");
    expect(resolveCheckout({ priceId: "price_plus" }, env)).toBeNull();
    expect(resolveCheckout({ priceId: "price_starter" }, env)).toBeNull();
    expect(resolveCheckout({ priceId: "price_someone_elses" }, env)).toBeNull();
    expect(resolveCheckout({ plan: "plus" }, env)).toBeNull();
    expect(resolveCheckout({}, env)).toBeNull();
  });
});

describe("planIdForPrice", () => {
  it("maps current and old prices to the plan stored on the row", () => {
    expect(planIdForPrice("price_pro", env)).toBe("premium");
    expect(planIdForPrice("price_q", env)).toBe("premium-quarterly");
    expect(planIdForPrice("price_life", env)).toBe("lifetime");
    expect(planIdForPrice("price_plus", env)).toBe("plus");
    expect(planIdForPrice("price_starter", env)).toBe("starter");
    expect(planIdForPrice("price_unknown", env)).toBe("free");
    expect(planIdForPrice("", env)).toBe("free");
  });

  it("never matches an unset env var against an empty price", () => {
    expect(planIdForPrice("", {})).toBe("free");
  });
});
