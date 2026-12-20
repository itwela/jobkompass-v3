import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { sessionConvexClient } from "./exportAuth";

/**
 * 401 unless a real signed-in user is on the request (the session token is checked by
 * Convex, not just present). For routes that spend AI or compile money.
 */
export async function requireSignedIn(): Promise<NextResponse | null> {
  const client = await sessionConvexClient();
  const user = client ? await client.query(api.auth.currentUser, {}).catch(() => null) : null;
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return null;
}

/** 413 when the declared body is larger than `maxBytes` (Vercel caps bodies at 4.5 MB anyway). */
export function rejectLargeBody(req: Request, maxBytes: number): NextResponse | null {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > maxBytes) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  return null;
}
