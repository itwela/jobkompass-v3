import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { planIdForPrice } from "@/lib/billing/catalog";
import { rowStatusFor } from "@/convex/subscriptionWrites";
import { lifetimeStillPaid, subscriptionsToStop } from "@/lib/billing/lifetime";
import { ACCOUNT_DELETED_FLAG } from "@/lib/account/stripeStop";
import { getStripe } from "@/lib/billing/stripe";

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

function idOf(ref: string | { id: string } | null | undefined): string {
  if (!ref) return "";
  return typeof ref === "string" ? ref : ref.id;
}

/**
 * Makes the app match Stripe for one Lifetime payment: grants Lifetime while the payment
 * stands, takes it away after a full refund or a chargeback, and gives it back if the
 * chargeback is won. Reads Stripe's current state each time, so retried and out-of-order
 * events all end up in the same place.
 *
 * Payments that aren't Lifetime purchases (subscription invoices) are ignored unless the
 * caller already knows it's Lifetime from the checkout's line items.
 */
async function syncLifetime(
  stripe: Stripe,
  convex: ConvexHttpClient,
  paymentIntentId: string,
  opts: {
    /** True from the checkout events: the line items already show a Lifetime purchase. */
    knownLifetime?: boolean;
    userId?: string;
    customerId?: string;
    customerName?: string;
  } = {}
) {
  if (!paymentIntentId) return;
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
  if (!opts.knownLifetime && intent.metadata?.plan !== "lifetime") return;

  const charge = intent.latest_charge && typeof intent.latest_charge !== "string" ? intent.latest_charge : null;
  const disputes = await stripe.disputes.list({ payment_intent: intent.id, limit: 10 });
  const stillPaid = lifetimeStillPaid({
    paymentIntentStatus: intent.status,
    chargeRefunded: !!charge?.refunded,
    disputeStatuses: disputes.data.map((d) => d.status),
  });

  if (!stillPaid) {
    const result = await convex.mutation(api.subscriptions.revokeLifetime, { serverSecret, paymentId: intent.id });
    console.log(`[Webhook] Lifetime ${intent.id} no longer paid (refund or chargeback): revoked=${result.revoked}`);
    return;
  }

  const userId = opts.userId || intent.metadata?.userId;
  if (!userId) {
    // Paid but not linked to an account: fail loudly so it shows in Stripe's webhook log.
    throw new Error(`Lifetime payment ${intent.id} has no userId in its metadata`);
  }
  const stripeCustomerId = customerIdOf(intent.customer) || opts.customerId || "";
  await convex.mutation(api.subscriptions.grantLifetime, {
    serverSecret,
    userId,
    name: opts.customerName,
    stripeCustomerId,
    paymentId: intent.id,
  });
  console.log(`[Webhook] Lifetime granted for ${intent.id}`);

  // They own Lifetime now: stop the Premium subscription they had when they bought it, so
  // they never pay for both and never have to cancel it themselves. Only on the purchase
  // itself, not on later refund or chargeback events. The subscription events that follow
  // update the row.
  if (opts.knownLifetime && stripeCustomerId) {
    const subs = await stripe.subscriptions.list({ customer: stripeCustomerId, status: "all", limit: 20 });
    const { stopRenewing, cancelNow } = subscriptionsToStop(subs.data, intent.created);
    for (const id of stopRenewing) {
      await stripe.subscriptions.update(id, {
        cancel_at_period_end: true,
        metadata: { endedBy: "lifetime" },
      });
      console.log(`[Webhook] ${id} stops renewing: the customer bought Lifetime`);
    }
    for (const id of cancelNow) {
      await stripe.subscriptions.cancel(id);
      console.log(`[Webhook] ${id} cancelled (behind on payment): the customer bought Lifetime`);
    }
  }
}

export async function POST(request: NextRequest) {
  // No fallback secrets: without the real ones, verify nothing and process nothing.
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  const stripe = getStripe();
  if (!webhookSecret || !stripe) {
    console.error("[Webhook] STRIPE_WEBHOOK_SECRET or STRIPE_SECRET_KEY is not set; event refused");
    return NextResponse.json({ error: "Webhook is not configured" }, { status: 500 });
  }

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
            const paymentIntentId = idOf(session.payment_intent);
            if (!paymentIntentId) throw new Error(`Lifetime checkout ${session.id} has no payment intent`);
            await syncLifetime(stripe, convex, paymentIntentId, { knownLifetime: true, userId, customerId: stripeCustomerId, customerName });
          }
        }
        break;
      }

      // A refund or chargeback on a Lifetime payment takes Lifetime away; a won chargeback
      // gives it back. syncLifetime ignores payments that aren't Lifetime.
      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        await syncLifetime(stripe, convex, idOf(charge.payment_intent));
        break;
      }

      case "charge.dispute.created":
      case "charge.dispute.closed": {
        const dispute = event.data.object as Stripe.Dispute;
        let paymentIntentId = idOf(dispute.payment_intent);
        if (!paymentIntentId && dispute.charge) {
          const charge = await stripe.charges.retrieve(idOf(dispute.charge));
          paymentIntentId = idOf(charge.payment_intent);
        }
        await syncLifetime(stripe, convex, paymentIntentId);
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

        // Cancelled because its owner deleted their account (app/api/account/delete): the
        // row is gone on purpose. Writing this event with its userId would put a row back.
        if (subscription.metadata?.[ACCOUNT_DELETED_FLAG]) {
          const period = periodOf(subscription);
          try {
            // Only updates a row that still exists (the delete failed after the cancel).
            await convex.mutation(api.subscriptions.updateSubscriptionFromWebhook, {
              serverSecret,
              stripeSubscriptionId: subscription.id,
              status: rowStatusFor(event.type, subscription.status),
              planId,
              currentPeriodStart: period.start,
              currentPeriodEnd: period.end,
              trialEnd: subscription.trial_end ? subscription.trial_end * 1000 : undefined,
              cancelAtPeriodEnd: subscription.cancel_at_period_end || !!subscription.cancel_at,
            });
          } catch {
            console.log(`[Webhook] ${subscription.id} belonged to a deleted account: nothing to update`);
          }
          break;
        }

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
