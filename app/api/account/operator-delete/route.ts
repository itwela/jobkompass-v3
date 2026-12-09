import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { stopBilling } from "@/lib/account/stripeStop";
import { eraseAnalytics } from "@/lib/account/posthogErase";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_default", {
  apiVersion: "2025-12-15.clover",
});

function secretMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Operator delete, for a deletion request that arrives by email. Same order as the
 * self-serve delete: stop Stripe billing first, then remove the account. If Stripe
 * refuses, nothing is deleted.
 *
 *   curl -X POST https://www.myjobkompass.com/api/account/operator-delete \
 *     -H "Authorization: Bearer $RESUME_EXPORT_SECRET" -H "Content-Type: application/json" \
 *     -d '{"email":"person@example.com","confirm":"delete"}'      (or "userId")
 *
 * Add "dryRun": true to see what would be deleted and cancelled without doing it.
 */
export async function POST(request: NextRequest) {
  const serverSecret = process.env.RESUME_EXPORT_SECRET || "";
  const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!serverSecret || !given || !secretMatches(given, serverSecret)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  try {
    const body = await request.json().catch(() => ({}));
    const userId = typeof body?.userId === "string" ? body.userId : undefined;
    const email = typeof body?.email === "string" ? body.email : undefined;
    if (!userId && !email) return NextResponse.json({ error: "Give a userId or an email" }, { status: 400 });

    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
    if (!convexUrl) return NextResponse.json({ error: "Convex is not configured" }, { status: 503 });
    const convex = new ConvexHttpClient(convexUrl);
    const found = await convex.query(api.account.operatorLookup, { serverSecret, userId, email });
    if (!found) return NextResponse.json({ error: "No account found" }, { status: 404 });

    if (body?.dryRun === true) return NextResponse.json({ dryRun: true, ...found });
    if (body?.confirm !== "delete") return NextResponse.json({ error: 'Send "confirm": "delete"' }, { status: 400 });

    const cancelled: string[] = [];
    for (const customerId of found.stripeCustomerIds) cancelled.push(...(await stopBilling(stripe, customerId)));
    await convex.mutation(api.account.operatorDelete, { serverSecret, userId: found.userId as Id<"users"> });
    console.log(`[Account] Operator deleted ${found.userId}; cancelled ${cancelled.length} subscription(s)`);
    const analytics = await eraseAnalytics([found.userId]);
    return NextResponse.json({ deleted: true, userId: found.userId, cancelledSubscriptions: cancelled, analytics });
  } catch (error: any) {
    console.error("[Account] Operator delete failed:", error);
    return NextResponse.json({ error: error?.message || "Delete failed; nothing was removed from the account" }, { status: 500 });
  }
}
