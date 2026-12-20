import { NextRequest, NextResponse } from "next/server";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { isDeleteConfirmed } from "@/convex/accountTables";
import { billingCaller } from "@/lib/billing/caller";
import { stopBilling } from "@/lib/account/stripeStop";
import { eraseAnalytics } from "@/lib/account/posthogErase";
import { stripeOrError } from "@/lib/billing/stripe";

/**
 * Deletes the signed-in person's account. Order matters:
 *  1. Cancel every Stripe subscription that could still charge them. If that fails, stop:
 *     nothing has been deleted and they can try again.
 *  2. Delete the account in Convex (convex/account.ts deleteMyAccount).
 *  3. Erase their analytics from PostHog (best effort, lib/account/posthogErase.ts).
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
      // No Stripe key: refuse rather than delete an account whose billing can't be stopped.
      const { stripe, error: notConfigured } = stripeOrError("account delete");
      if (notConfigured) return notConfigured;
      const cancelled = await stopBilling(stripe, caller.customerId);
      for (const id of cancelled) console.log(`[Account] Cancelled ${id}: its owner is deleting their account`);
    }

    const convex = new ConvexHttpClient(convexUrl);
    convex.setAuth(token);
    await convex.mutation(api.account.deleteMyAccount, { serverSecret, confirm: body.confirm });
    const analytics = await eraseAnalytics([caller.userId]);
    if (analytics !== "erased") console.warn(`[Account] Analytics for ${caller.userId}: ${analytics}`);
    return NextResponse.json({ deleted: true });
  } catch (error: any) {
    console.error("[Account] Delete failed:", error);
    return NextResponse.json({ error: "Your account was not deleted. Try again, or email us and we will do it for you." }, { status: 500 });
  }
}
