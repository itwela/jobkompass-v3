/**
 * What can be bought, and which Stripe price each purchase is. Server code (checkout,
 * webhook) decides mode, trial and plan from this table, never from what the browser sends.
 *
 * Pricing v2 (Dec 2026):
 * - Premium monthly   $19.99 a month, 3-day free trial. This is the old Pro price: set
 *                     NEXT_PUBLIC_STRIPE_PREMIUM_PRICE_ID to switch to a new one, otherwise
 *                     NEXT_PUBLIC_STRIPE_PRO_PRICE_ID is used.
 * - Premium quarterly $39 every 3 months, no trial. NEXT_PUBLIC_STRIPE_PREMIUM_QUARTERLY_PRICE_ID.
 * - Lifetime          $99 once. A one-time price. NEXT_PUBLIC_STRIPE_LIFETIME_PRICE_ID.
 *
 * The old prices (Starter, Plus, Plus annual, Pro annual) are no longer sold but still map
 * to their plans, so renewals and cancellations from people on them keep landing correctly.
 */

export type CheckoutPlan = "premium-monthly" | "premium-quarterly" | "lifetime";

export interface CatalogEntry {
  checkout: CheckoutPlan;
  /** The plan id written on the subscription row. */
  planId: "premium" | "premium-quarterly" | "lifetime";
  priceId: string | undefined;
  mode: "subscription" | "payment";
  trialDays: number;
  /** For analytics. */
  interval: "month" | "quarter" | "one_time";
}

type Env = Record<string, string | undefined>;

function clean(v: string | undefined): string | undefined {
  const s = v?.trim();
  return s ? s : undefined;
}

export function premiumMonthlyPriceId(env: Env = process.env): string | undefined {
  return clean(env.NEXT_PUBLIC_STRIPE_PREMIUM_PRICE_ID) ?? clean(env.NEXT_PUBLIC_STRIPE_PRO_PRICE_ID);
}

export function checkoutCatalog(env: Env = process.env): Record<CheckoutPlan, CatalogEntry> {
  return {
    "premium-monthly": {
      checkout: "premium-monthly",
      planId: "premium",
      priceId: premiumMonthlyPriceId(env),
      mode: "subscription",
      trialDays: 3,
      interval: "month",
    },
    "premium-quarterly": {
      checkout: "premium-quarterly",
      planId: "premium-quarterly",
      priceId: clean(env.NEXT_PUBLIC_STRIPE_PREMIUM_QUARTERLY_PRICE_ID),
      mode: "subscription",
      trialDays: 0,
      interval: "quarter",
    },
    lifetime: {
      checkout: "lifetime",
      planId: "lifetime",
      priceId: clean(env.NEXT_PUBLIC_STRIPE_LIFETIME_PRICE_ID),
      mode: "payment",
      trialDays: 0,
      interval: "one_time",
    },
  };
}

export function isCheckoutPlan(v: unknown): v is CheckoutPlan {
  return v === "premium-monthly" || v === "premium-quarterly" || v === "lifetime";
}

/**
 * The catalog entry a checkout request asks for. `plan` is the current contract; a bare
 * `priceId` (a page loaded before the v2 release) is accepted only when it is one of the
 * prices on sale now. Anything else returns null and checkout refuses it.
 */
export function resolveCheckout(
  input: { plan?: unknown; priceId?: unknown },
  env: Env = process.env
): CatalogEntry | null {
  const catalog = checkoutCatalog(env);
  if (isCheckoutPlan(input.plan)) {
    const entry = catalog[input.plan];
    return entry.priceId ? entry : null;
  }
  if (typeof input.priceId === "string" && input.priceId) {
    return Object.values(catalog).find((e) => e.priceId === input.priceId) ?? null;
  }
  return null;
}

/** The plan id to store for a Stripe price, current or old. Unknown prices are "free". */
export function planIdForPrice(priceId: string, env: Env = process.env): string {
  if (!priceId) return "free";
  for (const entry of Object.values(checkoutCatalog(env))) {
    if (entry.priceId === priceId) return entry.planId;
  }
  const legacy: Array<[string | undefined, string]> = [
    [clean(env.NEXT_PUBLIC_STRIPE_STARTER_PRICE_ID), "starter"],
    [clean(env.NEXT_PUBLIC_STRIPE_PLUS_ANNUAL_PRICE_ID), "plus-annual"],
    [clean(env.NEXT_PUBLIC_STRIPE_PRO_ANNUAL_PRICE_ID), "pro-annual"],
    [clean(env.NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID), "plus"],
    [clean(env.NEXT_PUBLIC_STRIPE_PRO_PRICE_ID), "pro"],
  ];
  for (const [id, plan] of legacy) {
    if (id && id === priceId) return plan;
  }
  return "free";
}
