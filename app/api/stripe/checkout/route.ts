import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { resolveCheckout } from "@/lib/billing/catalog";
import { billingCaller } from "@/lib/billing/caller";
import { hasLifetime, hasLiveSubscription } from "@/convex/plans";

// Initialize Stripe
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_default", {
  apiVersion: "2025-12-15.clover",
});

const LIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

const CANCEL_FIRST_MESSAGE = "Your Premium plan is still running. Cancel it in Settings under Manage billing, then buy Lifetime.";

/**
 * Starts a Stripe Checkout for one of the plans on sale (lib/billing/catalog.ts).
 * Body: { plan: "premium-monthly" | "premium-quarterly" | "lifetime" }. The person, their
 * email and Stripe customer come from their session; price, mode and trial from the
 * catalog. Nothing in the body is trusted beyond which plan was picked.
 *
 * Returns { checkoutUrl }, or { portalUrl } when the person already has a live
 * subscription (they switch between monthly and quarterly in Stripe's billing portal
 * instead of paying for two subscriptions), or 409 { error } for a Lifetime purchase
 * that would double-charge them.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));

    const caller = await billingCaller();
    if (!caller) {
      return NextResponse.json({ error: "Sign in to choose a plan." }, { status: 401 });
    }

    const entry = resolveCheckout({ plan: body.plan, priceId: body.priceId });
    if (!entry || !entry.priceId) {
      return NextResponse.json({ error: "That plan is not available. Refresh the page and try again." }, { status: 400 });
    }

    // Build success and cancel URLs
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.NEXT_PUBLIC_VERCEL_URL
        ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}`
        : "http://localhost:3000");

    // The person's Stripe customer: the one on their subscription row, else the one with
    // their email, else a new one.
    let customer: Stripe.Customer;
    if (caller.customerId) {
      customer = await stripe.customers.retrieve(caller.customerId) as Stripe.Customer;
    } else if (caller.email) {
      const existingCustomers = await stripe.customers.list({
        email: caller.email,
        limit: 1,
      });

      if (existingCustomers.data.length > 0) {
        customer = existingCustomers.data[0];
      } else {
        customer = await stripe.customers.create({
          email: caller.email,
          metadata: {
            userId: caller.userId,
          },
        });
      }
    } else {
      return NextResponse.json({ error: "Your account has no email address." }, { status: 400 });
    }

    const history = await stripe.subscriptions.list({ customer: customer.id, status: "all", limit: 20 });
    const liveInStripe = history.data.some((s) => LIVE_STATUSES.has(s.status));

    if (entry.mode === "subscription" && liveInStripe) {
      const portal = await stripe.billingPortal.sessions.create({
        customer: customer.id,
        return_url: `${baseUrl}/app`,
      });
      return NextResponse.json({ portalUrl: portal.url });
    }

    if (entry.checkout === "lifetime") {
      // Lifetime doesn't stop a running subscription by itself: ask them to cancel it first
      // rather than charge $99 on top of a plan that keeps renewing.
      if (liveInStripe || hasLiveSubscription(caller.subscription)) {
        return NextResponse.json({ error: CANCEL_FIRST_MESSAGE }, { status: 409 });
      }
      if (hasLifetime(caller.subscription) || (await ownsLifetimeInStripe(customer.id))) {
        return NextResponse.json({ error: "You already own Lifetime." }, { status: 409 });
      }
    }

    // The 3-day trial is for someone's first subscription only, so it can't be restarted
    // by cancelling and subscribing again.
    const trialDays = entry.trialDays > 0 && history.data.length === 0 ? entry.trialDays : 0;

    // plan and interval on the success URL are slugs for analytics, not Stripe ids.
    const planQuery = `&plan=${encodeURIComponent(entry.planId)}&interval=${encodeURIComponent(entry.interval)}`;
    const metadata = { userId: caller.userId, plan: entry.planId };
    const session = await stripe.checkout.sessions.create({
      customer: customer.id,
      payment_method_types: ["card"],
      line_items: [
        {
          price: entry.priceId,
          quantity: 1,
        },
      ],
      mode: entry.mode,
      success_url: `${baseUrl}/stripe/success?session_id={CHECKOUT_SESSION_ID}${planQuery}`,
      cancel_url: `${baseUrl}/pricing`,
      metadata,
      ...(entry.mode === "subscription"
        ? {
            subscription_data: {
              metadata: { userId: caller.userId },
              ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
            },
          }
        : { payment_intent_data: { metadata } }),
    });

    return NextResponse.json({
      checkoutUrl: session.url,
      sessionId: session.id,
    });
  } catch (error: any) {
    console.error("Stripe checkout error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to create checkout session" },
      { status: 500 }
    );
  }
}

/** A paid Lifetime on this Stripe customer that the row may not show yet (webhook still in flight). */
async function ownsLifetimeInStripe(customerId: string): Promise<boolean> {
  try {
    const found = await stripe.paymentIntents.search({
      query: `customer:'${customerId}' AND status:'succeeded' AND metadata['plan']:'lifetime'`,
      limit: 1,
    });
    return found.data.length > 0;
  } catch (e) {
    // Search is a convenience on top of the row check above; never block checkout on it.
    console.error("Lifetime lookup failed:", e);
    return false;
  }
}
