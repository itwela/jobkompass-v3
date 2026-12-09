import { NextResponse } from "next/server";
import Stripe from "stripe";
import { billingCaller } from "@/lib/billing/caller";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_default", {
  apiVersion: "2025-12-15.clover",
});

/**
 * After a verified email change: points the person's Stripe customer at the new address so
 * receipts follow it. The address and the customer both come from the session, never from
 * the request. Nothing to do for someone who has never paid.
 */
export async function POST() {
  try {
    const caller = await billingCaller();
    if (!caller) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    if (!caller.customerId || !caller.email) return NextResponse.json({ updated: false });
    await stripe.customers.update(caller.customerId, { email: caller.email });
    return NextResponse.json({ updated: true });
  } catch (error) {
    console.error("[Account] Billing email not updated:", error);
    return NextResponse.json({ updated: false }, { status: 500 });
  }
}
