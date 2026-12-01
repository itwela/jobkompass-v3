/**
 * Map a public Stripe price id to the plan slug already used in the app.
 * Used only to label checkout success. Never returns the price id itself.
 */
import { planIdForPrice } from "../billing/catalog";

export type MappedPlan = {
  plan_id:
    | "premium"
    | "premium-quarterly"
    | "lifetime"
    | "starter"
    | "plus"
    | "plus-annual"
    | "pro"
    | "pro-annual";
  interval: "month" | "quarter" | "year" | "one_time";
};

const INTERVAL: Record<MappedPlan["plan_id"], MappedPlan["interval"]> = {
  premium: "month",
  "premium-quarterly": "quarter",
  lifetime: "one_time",
  starter: "one_time",
  plus: "month",
  "plus-annual": "year",
  pro: "month",
  "pro-annual": "year",
};

export function planFromPriceId(
  priceId: string,
  env: Record<string, string | undefined> = process.env
): MappedPlan | null {
  const planId = planIdForPrice(priceId, env);
  if (planId === "free") return null;
  const plan_id = planId as MappedPlan["plan_id"];
  return { plan_id, interval: INTERVAL[plan_id] };
}
