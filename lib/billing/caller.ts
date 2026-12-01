import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";

/**
 * Who is asking to pay or manage billing, from their Convex session. Checkout and the
 * billing portal use this instead of the user id, email and Stripe customer id in the
 * request body: a browser can send anyone's, and the portal shows that person's invoices
 * and lets you cancel their plan.
 */
export interface BillingCaller {
  userId: string;
  email: string | undefined;
  /** The Stripe customer on the person's subscription row, when they have one. */
  customerId: string | undefined;
  /** The raw subscription row (convex/subscriptions.ts getUserSubscription). */
  subscription: Record<string, any> | null;
}

export async function billingCaller(): Promise<BillingCaller | null> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  const token = convexUrl ? await convexAuthNextjsToken() : null;
  if (!convexUrl || !token) return null;
  const convex = new ConvexHttpClient(convexUrl);
  convex.setAuth(token);
  const user = await convex.query(api.auth.currentUser, {});
  if (!user) return null;
  const subscription = (await convex.query(api.subscriptions.getUserSubscription, {})) as Record<string, any> | null;
  return {
    userId: String(user.convex_user_id || user._id),
    email: user.email || undefined,
    customerId: subscription?.stripeCustomerId || undefined,
    subscription,
  };
}
