import { NextResponse } from "next/server";
import { stripeOrError } from "@/lib/billing/stripe";
import { billingCaller } from "@/lib/billing/caller";

/**
 * Opens Stripe's billing portal for the signed-in person. The customer comes from their
 * session's subscription row, never from the request body: the portal shows a customer's
 * invoices and can cancel their plan, so it must only ever open for its owner.
 */
export async function POST() {
  const { stripe, error: notConfigured } = stripeOrError("portal");
  if (notConfigured) return notConfigured;
  try {
    const caller = await billingCaller();
    if (!caller) {
      return NextResponse.json({ error: "Sign in to manage billing." }, { status: 401 });
    }
    if (!caller.customerId) {
      return NextResponse.json({ error: "No billing account yet." }, { status: 404 });
    }
    
    // Build return URL
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 
      (process.env.NEXT_PUBLIC_VERCEL_URL 
        ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}` 
        : "http://localhost:3000");
    
    // Create customer portal session
    const session = await stripe.billingPortal.sessions.create({
      customer: caller.customerId,
      return_url: `${baseUrl}/app`, // Return to main app page (settings is a mode, not a route)
    });
    
    return NextResponse.json({
      url: session.url,
    });
  } catch (error: any) {
    console.error("Stripe portal error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to create portal session" },
      { status: 500 }
    );
  }
}
