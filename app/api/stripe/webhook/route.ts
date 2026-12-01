import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { planIdForPrice } from "@/lib/billing/catalog";
import { rowStatusFor } from "@/convex/subscriptionWrites";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_default", {
  apiVersion: "2025-12-15.clover",
});

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "whsec_default";

/** Proves to Convex that a subscription write comes from this server (see convex/subscriptions.ts). */
const serverSecret = process.env.RESUME_EXPORT_SECRET || "";

/**
 * The billing period, in ms. Since Stripe API 2025-03-31 the period lives on the
 * subscription item, not the subscription; older payloads still carry it on the subscription.
 */
function periodOf(subscription: Stripe.Subscription): { start: number; end: number } {
  const item = subscription.items.data[0] as (Stripe.SubscriptionItem & { current_period_start?: number; current_period_end?: number }) | undefined;
  const sub = subscription as Stripe.Subscription & { current_period_start?: number; current_period_end?: number };
  const start = item?.current_period_start ?? sub.current_period_start ?? subscription.start_date;
  const end = item?.current_period_end ?? sub.current_period_end ?? start;
  return { start: start * 1000, end: end * 1000 };
}

function customerIdOf(customer: string | Stripe.Customer | Stripe.DeletedCustomer | null): string {
  if (!customer) return "";
  return typeof customer === "string" ? customer : customer.id;
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "No signature" }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err: any) {
    console.error("Webhook signature verification failed:", err.message);
    return NextResponse.json({ error: err.message }, { status: 400 });
  }

  const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.metadata?.userId;
        const stripeCustomerId = customerIdOf(session.customer);

        // Get customer name for debugging
        let customerName: string | undefined;
        if (stripeCustomerId) {
          try {
            const customer = await stripe.customers.retrieve(stripeCustomerId);
            customerName = (customer as any).name || (customer as any).email || undefined;
          } catch (e) {
            console.error("Failed to retrieve customer name:", e);
          }
        }

        if (session.mode === "subscription" && session.subscription && event.type === "checkout.session.completed") {
          const subscription = await stripe.subscriptions.retrieve(
            session.subscription as string
          ) as Stripe.Subscription;

          const priceId = subscription.items.data[0]?.price.id || "";
          const period = periodOf(subscription);
          await convex.mutation(api.subscriptions.updateSubscriptionWithUserId, {
            serverSecret,
            userId: userId || "",
            name: customerName,
            stripeSubscriptionId: subscription.id,
            stripeCustomerId: customerIdOf(subscription.customer),
            status: rowStatusFor(event.type, subscription.status),
            planId: planIdForPrice(priceId),
            currentPeriodStart: period.start,
            currentPeriodEnd: period.end,
            trialEnd: subscription.trial_end ? subscription.trial_end * 1000 : undefined,
            cancelAtPeriodEnd: subscription.cancel_at_period_end || !!subscription.cancel_at,
          });
        }

        // Lifetime: a one-time payment. Card payments are paid by the time the session completes;
        // async_payment_succeeded covers any delayed method.
        if (session.mode === "payment" && session.payment_status === "paid") {
          const items = await stripe.checkout.sessions.listLineItems(session.id, { limit: 5 });
          const priceIds = items.data.map((i) => i.price?.id || "");
          if (priceIds.some((id) => planIdForPrice(id) === "lifetime")) {
            if (!userId) {
              // Paid but not linked to an account: fail loudly so it shows in Stripe's webhook log.
              throw new Error(`Lifetime checkout ${session.id} has no userId in its metadata`);
            }
            const paymentId = typeof session.payment_intent === "string"
              ? session.payment_intent
              : session.payment_intent?.id || session.id;
            await convex.mutation(api.subscriptions.grantLifetime, {
              serverSecret,
              userId,
              name: customerName,
              stripeCustomerId,
              paymentId,
            });
            console.log(`[Webhook] Lifetime granted for checkout ${session.id}`);
          }
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        // Use Stripe's current copy, not the event's: a retried or late event carries an old
        // snapshot that could bring back a subscription that has since ended.
        let subscription = event.data.object as Stripe.Subscription;
        try {
          subscription = await stripe.subscriptions.retrieve(subscription.id);
        } catch (e) {
          console.error("Failed to re-fetch subscription, using the event's copy:", e);
        }
        const priceId = subscription.items.data[0]?.price.id || "";
        const planId = planIdForPrice(priceId);

        // Try to get userId from subscription metadata first (most reliable)
        let userId: string | undefined = subscription.metadata?.userId;

        // Get customer name for debugging
        let customerName: string | undefined;

        // Fallback: try customer metadata if not in subscription metadata
        if (subscription.customer) {
          try {
            const customer = await stripe.customers.retrieve(customerIdOf(subscription.customer));
            if (!userId) {
              userId = (customer as any).metadata?.userId;
            }
            customerName = (customer as any).name || (customer as any).email || undefined;
          } catch (e) {
            console.error("Failed to retrieve customer:", e);
          }
        }

        // A scheduled cancellation keeps the subscription active (and access on) until the
        // paid period ends; cancelAtPeriodEnd tells the app to say "ends" instead of "renews".
        // A deleted event always means canceled; otherwise Stripe's current status decides.
        const status = rowStatusFor(event.type, subscription.status);
        const cancelAtPeriodEnd = subscription.cancel_at_period_end || !!subscription.cancel_at;
        const period = periodOf(subscription);

        console.log(`[Webhook] Processing subscription update:`, {
          planId,
          status,
          cancelAtPeriodEnd,
        });

        // If we have userId, use the mutation that includes it (ensures convex_user_id is used)
        if (userId) {
          try {
            await convex.mutation(api.subscriptions.updateSubscriptionWithUserId, {
              serverSecret,
              userId: userId,
              name: customerName,
              stripeSubscriptionId: subscription.id,
              stripeCustomerId: customerIdOf(subscription.customer),
              status,
              planId,
              currentPeriodStart: period.start,
              currentPeriodEnd: period.end,
              trialEnd: subscription.trial_end ? subscription.trial_end * 1000 : undefined,
              cancelAtPeriodEnd: cancelAtPeriodEnd,
            });
            console.log(`[Webhook] Successfully updated subscription with userId`);
          } catch (error: any) {
            console.error(`[Webhook] Error updating subscription with userId:`, error);
            throw error;
          }
        } else {
          // Fallback: update without userId (only updates existing subscription)
          try {
            await convex.mutation(api.subscriptions.updateSubscriptionFromWebhook, {
              serverSecret,
              stripeSubscriptionId: subscription.id,
              status,
              planId,
              currentPeriodStart: period.start,
              currentPeriodEnd: period.end,
              trialEnd: subscription.trial_end ? subscription.trial_end * 1000 : undefined,
              cancelAtPeriodEnd: cancelAtPeriodEnd,
            });
            console.log(`[Webhook] Successfully updated subscription without userId`);
          } catch (error: any) {
            console.error(`[Webhook] Error updating subscription without userId:`, error);
            throw error;
          }
        }
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error("Webhook processing error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
