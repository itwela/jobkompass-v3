import crypto from "crypto";
import { ConvexHttpClient } from "convex/browser";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";

/** Constant-time string compare; false when either side is empty. */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const left = crypto.createHash("sha256").update(a).digest();
  const right = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

/**
 * True when the request carries RESUME_EXPORT_SECRET in `x-jk-export-secret`: one of our own
 * Convex actions calling a PDF route on behalf of a user it has already checked.
 */
export function isTrustedExportCaller(req: Request): boolean {
  return safeEqual(req.headers.get("x-jk-export-secret"), process.env.RESUME_EXPORT_SECRET);
}

/** A Convex client authenticated as the signed-in browser user, or null when nobody is signed in. */
export async function sessionConvexClient(): Promise<ConvexHttpClient | null> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  if (!convexUrl) return null;
  const token = await convexAuthNextjsToken().catch(() => null);
  if (!token) return null;
  const client = new ConvexHttpClient(convexUrl);
  client.setAuth(token);
  return client;
}
