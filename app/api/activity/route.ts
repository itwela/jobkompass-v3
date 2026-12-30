import { ConvexHttpClient } from "convex/browser";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";

/**
 * One step or press for the signed-in person's activity log, or a count of a sign-up that
 * failed. Convex checks both against fixed lists and drops anything else. Always answers 204:
 * the page that sent it has nothing to do with the result.
 */
export async function POST(request: NextRequest) {
  const done = new NextResponse(null, { status: 204 });
  // Only our own pages: another site cannot write into someone's log.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return done;
  const url = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  const serverSecret = process.env.RESUME_EXPORT_SECRET;
  const body = (await request.json().catch(() => null)) as { event?: unknown; detail?: unknown; signupProblem?: unknown } | null;
  if (!url || !serverSecret || !body) return done;
  const client = new ConvexHttpClient(url);
  try {
    if (typeof body.signupProblem === "string") {
      await client.mutation(api.accountEvents.signupProblem, { serverSecret, reason: body.signupProblem });
    } else if (typeof body.event === "string") {
      const token = await convexAuthNextjsToken();
      if (!token) return done;
      client.setAuth(token);
      await client.mutation(api.accountEvents.log, { serverSecret, event: body.event, ...(typeof body.detail === "string" ? { detail: body.detail } : {}) });
    }
  } catch (error) {
    console.error("[activity] not saved", error instanceof Error ? error.name : "");
  }
  return done;
}
