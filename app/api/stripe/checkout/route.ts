import { BILLING_COPY } from "@/lib/legal/copy";
import { trackedStep } from "@/lib/account/trackedStep";
import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { resolveCheckout } from "@/lib/billing/catalog";
import { billingCaller } from "@/lib/billing/caller";
import { hasLifetime } from "@/convex/plans";
import { lifetimeCheckoutNote, planSwitch } from "@/lib/billing/lifetime";
import { customerForCaller, hadSubscriptionByEmail, liveSubscriptionByEmail, stripeOrError } from "@/lib/billing/stripe";

const LIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

/**
 * Starts a Stripe Checkout for one of the plans on sale (lib/billing/catalog.ts).
 * Body: { plan: "premium-monthly" | "premium-quarterly" | "lifetime" }. The person, their
 * email and Stripe customer come from their session; price, mode and trial from the
 * catalog. Nothing in the body is trusted beyond which plan was picked.
 *
 * Returns { checkoutUrl }, or { portalUrl } when the person already has a live
 * subscription: switching between monthly and quarterly opens Stripe's confirm screen for
 * that switch instead of starting a second subscription. Buying Lifetime with a running
 * subscription is allowed; the webhook stops that subscription from renewing once
 * Lifetime is paid. 409 { error } only for someone who already owns Lifetime.
 */
/** The renewal terms for Stripe's payment page, with the terms of service as a real link. */
function checkoutTerms(mode: "subscription" | "payment", baseUrl: string): string {
  const text = mode === "subscription" ? BILLING_COPY.checkoutSubscription : BILLING_COPY.checkoutLifetime;
  return text.replace("{terms}", `[terms of service](${baseUrl}/terms)`);
}

async function handle(request: NextRequest) {
  const { stripe, error: notConfigured } = stripeOrError("checkout");
  if (notConfigured) return notConfigured;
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

    // The person's own Stripe customer: the one on their subscription row, else the one
    // tagged with their user id, else a new one. Never one matched only by email.
    const customer = await customerForCaller(stripe, caller);
    if (!customer) {
      return NextResponse.json({ error: "Your account has no email address." }, { status: 400 });
    }

    const history = await stripe.subscriptions.list({ customer: customer.id, status: "all", limit: 20 });
    const liveInStripe = history.data.some((s) => LIVE_STATUSES.has(s.status));

    if (entry.mode === "subscription" && liveInStripe) {
      return NextResponse.json({ portalUrl: await switchPlanUrl(stripe, customer.id, history.data, entry.priceId, `${baseUrl}/app`) });
    }
    const otherLive = entry.mode === "subscription" ? await liveSubscriptionByEmail(stripe, caller.email, customer.id, LIVE_STATUSES) : false;
    if (otherLive === "unknown") {
      return NextResponse.json({ error: "We couldn't check your billing history. Try again in a minute." }, { status: 503 });
    }
    if (otherLive) {
      return NextResponse.json(
        { error: "This email already has a running JobKompass subscription. Contact support so we can connect it to your account." },
        { status: 409 },
      );
    }

    // Shown above the pay button when buying Lifetime with a running subscription: that
    // subscription stops renewing on its own once Lifetime is paid (see the webhook).
    let lifetimeNote: string | null = null;
    if (entry.checkout === "lifetime") {
      if (hasLifetime(caller.subscription) || (await ownsLifetimeInStripe(stripe, customer.id))) {
        return NextResponse.json({ error: "You already own Lifetime." }, { status: 409 });
      }
      lifetimeNote = lifetimeCheckoutNote(history.data);
    }

    // The 3-day trial is for someone's first subscription only, so it can't be restarted
    // by cancelling and subscribing again.
    const firstSubscription = entry.trialDays > 0 && history.data.length === 0
      && !(await hadSubscriptionByEmail(stripe, caller.email, customer.id));
    const trialDays = firstSubscription ? entry.trialDays : 0;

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
      // Shown above the pay button: the renewal terms and the agreement to the terms of service.
      custom_text: { submit: { message: [lifetimeNote, checkoutTerms(entry.mode, baseUrl)].filter(Boolean).join(" ") } },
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

export const POST = trackedStep("checkout_opened", handle);

/**
 * The billing page for someone who already subscribes and picked a Premium price: Stripe's
 * confirm screen for switching to that price when it's a clean switch, else the portal home
 * (a subscription they already cancelled can be renewed there).
 */
async function switchPlanUrl(
  stripe: Stripe,
  customerId: string,
  subscriptions: Stripe.Subscription[],
  priceId: string,
  returnUrl: string
): Promise<string> {
  const target = planSwitch(
    subscriptions.map((s) => ({
      id: s.id,
      status: s.status,
      cancel_at_period_end: s.cancel_at_period_end,
      cancel_at: s.cancel_at,
      items: s.items.data.map((i) => ({ id: i.id, priceId: i.price.id })),
    })),
    priceId
  );
  if (target.kind === "confirm") {
    try {
      const confirm = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
        flow_data: {
          type: "subscription_update_confirm",
          subscription_update_confirm: {
            subscription: target.subscriptionId,
            items: [{ id: target.itemId, price: priceId, quantity: 1 }],
          },
          after_completion: { type: "redirect", redirect: { return_url: returnUrl } },
        },
      });
      return confirm.url;
    } catch (e) {
      // e.g. a subscription on an old price the portal can't switch from.
      console.error("Plan switch screen failed, opening the billing portal instead:", e);
    }
  }
  const portal = await stripe.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
  return portal.url;
}

/**
 * A Lifetime on this Stripe customer that the row may not show yet (webhook still in
 * flight). A refunded or charged-back one doesn't count: they can buy Lifetime again.
 */
async function ownsLifetimeInStripe(stripe: Stripe, customerId: string): Promise<boolean> {
  try {
    const found = await stripe.paymentIntents.search({
      query: `customer:'${customerId}' AND status:'succeeded' AND metadata['plan']:'lifetime'`,
      limit: 5,
      expand: ["data.latest_charge"],
    });
    return found.data.some((intent) => {
      const charge = intent.latest_charge;
      if (!charge || typeof charge === "string") return true;
      return !charge.refunded && !charge.disputed;
    });
  } catch (e) {
    // Search is a convenience on top of the row check above; never block checkout on it.
    console.error("Lifetime lookup failed:", e);
    return false;
  }
}
