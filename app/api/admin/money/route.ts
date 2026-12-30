import { getStripe } from "@/lib/billing/stripe";
import { adminRoute } from "@/lib/admin/server";
import { loadMoney } from "@/lib/admin/money";

export const maxDuration = 60;

/** JobKompass's payments, refunds, fees and subscriptions, straight from Stripe. Read-only. */
export const GET = adminRoute(async () => {
  const stripe = getStripe();
  return stripe ? { connected: true, ...(await loadMoney(stripe)) } : { connected: false };
});
