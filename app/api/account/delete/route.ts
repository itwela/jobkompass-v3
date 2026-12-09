import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { isDeleteConfirmed } from "@/convex/accountTables";
import { billingCaller } from "@/lib/billing/caller";
import { ACCOUNT_DELETED_FLAG, subscriptionsToCancel } from "@/lib/account/stripeStop";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_default", {
  apiVersion: "2025-12-15.clover",
});

/**
 * Deletes the signed-in person's account. Order matters:
 *  1. Cancel every Stripe subscription that could still charge them. If that fails, stop:
 *     nothing has been deleted and they can try again.
 *  2. Delete the account in Convex (convex/account.ts deleteMyAccount).
 * The customer comes from the session, never from the request body.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    if (!isDeleteConfirmed(typeof body?.confirm === "string" ? body.confirm : "")) {
      return NextResponse.json({ error: "Type the word to confirm." }, { status: 400 });
    }

    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
    const serverSecret = process.env.RESUME_EXPORT_SECRET || "";
    const token = convexUrl ? await convexAuthNextjsToken() : null;
    const caller = token ? await billingCaller() : null;
    if (!convexUrl || !token || !caller) {
      return NextResponse.json({ error: "Sign in to delete your account." }, { status: 401 });
    }
    if (!serverSecret) {
      console.error("[Account] RESUME_EXPORT_SECRET is not set; refusing to delete");
      return NextResponse.json({ error: "Account deletion is not available right now." }, { status: 503 });
    }

    if (caller.customerId) {
      const subs = await stripe.subscriptions.list({ customer: caller.customerId, status: "all", limit: 100 });
      for (const id of subscriptionsToCancel(subs.data)) {
        // The flag tells the webhook that the row for this subscription is gone on purpose.
        await stripe.subscriptions.update(id, { metadata: { [ACCOUNT_DELETED_FLAG]: new Date().toISOString() } });
        await stripe.subscriptions.cancel(id);
        console.log(`[Account] Cancelled ${id}: its owner is deleting their account`);
      }
    }

    const convex = new ConvexHttpClient(convexUrl);
    convex.setAuth(token);
    await convex.mutation(api.account.deleteMyAccount, { serverSecret, confirm: body.confirm });
    return NextResponse.json({ deleted: true });
  } catch (error: any) {
    console.error("[Account] Delete failed:", error);
    return NextResponse.json({ error: "Your account was not deleted. Try again, or email us and we will do it for you." }, { status: 500 });
  }
}
