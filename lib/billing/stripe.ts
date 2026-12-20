import Stripe from "stripe";
import { NextResponse } from "next/server";

/**
 * The server's Stripe client, or null when STRIPE_SECRET_KEY is not set. There is no
 * fallback key: a route with no key answers 500 and touches nothing (see stripeOrError).
 */
let client: Stripe | null = null;
let clientKey = "";

export function getStripe(): Stripe | null {
  const key = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!key) return null;
  if (!client || clientKey !== key) {
    client = new Stripe(key, { apiVersion: "2025-12-15.clover" });
    clientKey = key;
  }
  return client;
}

/** The Stripe client, or the 500 response a route returns when billing is not configured. */
export function stripeOrError(route: string): { stripe: Stripe; error?: undefined } | { stripe?: undefined; error: NextResponse } {
  const stripe = getStripe();
  if (stripe) return { stripe };
  console.error(`[Billing] STRIPE_SECRET_KEY is not set; ${route} refused`);
  return { error: NextResponse.json({ error: "Billing is not available right now." }, { status: 500 }) };
}

/** Stripe search query values are single-quoted; ids never contain quotes, but escape anyway. */
export function stripeSearchValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Which Stripe customer a checkout may use for this person. Never picked by email: an
 * email match can be someone else's customer (an old account, a typo'd address), and
 * checkout can hand back a billing-portal link for it.
 *
 *  1. The customer on the person's own subscription row (written by the webhook).
 *  2. A customer whose metadata.userId is this person's id.
 *  3. Otherwise a new customer, created with metadata.userId.
 */
export async function customerForCaller(
  stripe: Stripe,
  caller: { userId: string; email: string | undefined; customerId: string | undefined },
): Promise<Stripe.Customer | null> {
  if (caller.customerId) {
    const found = await stripe.customers.retrieve(caller.customerId);
    if (!("deleted" in found && found.deleted)) return found as Stripe.Customer;
  }

  try {
    const owned = await stripe.customers.search({
      query: `metadata['userId']:'${stripeSearchValue(caller.userId)}'`,
      limit: 5,
    });
    const mine = owned.data.find((c) => c.metadata?.userId === caller.userId && !(c as { deleted?: boolean }).deleted);
    if (mine) return mine;
  } catch (e) {
    // Search can lag or be unavailable; a new customer is the safe outcome.
    console.error("[Billing] Customer search failed; creating a new customer:", e);
  }

  if (!caller.email) return null;
  return await stripe.customers.create({
    email: caller.email,
    metadata: { userId: caller.userId },
  });
}

/**
 * Whether this address already had a subscription on any customer, including ones made
 * before customers were tied to a user id. Only used to withhold a repeat free trial: it
 * never gives anyone access to those customers.
 */
export async function hadSubscriptionByEmail(stripe: Stripe, email: string | undefined, skipCustomerId: string): Promise<boolean> {
  if (!email) return false;
  try {
    const customers = await stripe.customers.list({ email, limit: 5 });
    for (const c of customers.data) {
      if (c.id === skipCustomerId) continue;
      const subs = await stripe.subscriptions.list({ customer: c.id, status: "all", limit: 1 });
      if (subs.data.length > 0) return true;
    }
  } catch (e) {
    console.error("[Billing] Trial history lookup failed:", e);
  }
  return false;
}

/**
 * Whether another customer with this address has a subscription that is still running: an
 * older customer made before customers carried metadata.userId, whose webhook row is missing.
 * Checkout refuses then, rather than sell the same person a second subscription. It never
 * gives the caller access to that customer.
 */
export async function liveSubscriptionByEmail(
  stripe: Stripe,
  email: string | undefined,
  skipCustomerId: string,
  liveStatuses: ReadonlySet<string>,
): Promise<boolean | "unknown"> {
  if (!email) return false;
  try {
    const customers = await stripe.customers.list({ email, limit: 100 });
    for (const c of customers.data) {
      if (c.id === skipCustomerId) continue;
      for (const status of liveStatuses) {
        const subs = await stripe.subscriptions.list({ customer: c.id, status: status as Stripe.SubscriptionListParams.Status, limit: 1 });
        if (subs.data.length > 0) return true;
      }
    }
    return false;
  } catch (e) {
    // Unknown is not "none": the caller refuses checkout rather than risk a second subscription.
    console.error("[Billing] Live-subscription lookup by email failed:", e);
    return "unknown";
  }
}
