import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { sessionConvexClient } from "@/lib/security/exportAuth";

/** The signed-in admin, checked by Convex against ADMIN_USER_IDS. Null for everyone else. */
export async function currentAdmin(): Promise<{ id: string; name: string | null } | null> {
  const client = await sessionConvexClient();
  if (!client) return null;
  return await client.query(api.admin.me, {}).catch(() => null);
}

/** Answers "not found" to anyone who is not an admin, so the route does not announce itself. */
export function adminRoute(handler: () => Promise<unknown>) {
  return async () => {
    if (!(await currentAdmin())) return NextResponse.json({ error: "Not found" }, { status: 404 });
    try {
      return NextResponse.json(await handler(), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      console.error("[admin]", error instanceof Error ? error.message.slice(0, 200) : "unknown error");
      return NextResponse.json({ error: "Could not load this right now." }, { status: 502 });
    }
  };
}
