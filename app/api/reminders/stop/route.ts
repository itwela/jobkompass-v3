import { ConvexHttpClient } from "convex/browser";
import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";

/**
 * The "Unsubscribe" button in mail apps (RFC 8058): one POST, no page, no sign-in. The token
 * only switches reminder emails off (convex/reminders.ts), so the answer never says whether
 * it was a real one. A GET, which link scanners make, changes nothing and goes to the page.
 */
export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  const token = request.nextUrl.searchParams.get("t") ?? "";
  if (!url) return new NextResponse(null, { status: 503 });
  try {
    await new ConvexHttpClient(url).mutation(api.reminders.stop, { token });
    return new NextResponse(null, { status: 200 });
  } catch (error) {
    console.error("[reminders/stop]", error instanceof Error ? error.name : "");
    return new NextResponse(null, { status: 503 });
  }
}

export async function GET(request: NextRequest) {
  const to = new URL("/reminders", request.nextUrl.origin);
  to.searchParams.set("t", request.nextUrl.searchParams.get("t") ?? "");
  return NextResponse.redirect(to);
}
