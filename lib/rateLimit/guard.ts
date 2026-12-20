import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import {
  retryAfterSeconds,
  type ClientBucket,
  type ConsumeResult,
} from "../../convex/rateLimitConfig";
import { anonymousKeyFromHeaders } from "./anonymousKey";

const consumeRef = makeFunctionReference<
  "mutation",
  { bucket: ClientBucket; anonymousKey: string; serverSecret: string },
  ConsumeResult
>("rateLimits:consume");

/**
 * Returns a 429 response when the caller is over the limit.
 * Returns null when the request may proceed, including when the Convex
 * function or component is not deployed yet.
 *
 * `rateLimits:consume` only answers our own server: it is sent RESUME_EXPORT_SECRET. If that
 * is not set here the limiter cannot be reached, so the request is allowed (the same
 * fail-open as a missing Convex URL) and an error is logged.
 */
export async function enforceAiRateLimit(
  request: NextRequest,
  bucket: ClientBucket,
): Promise<NextResponse | null> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  if (!convexUrl) {
    console.warn("Rate limiter unavailable; allowing request (no Convex URL).");
    return null;
  }
  const serverSecret = process.env.RESUME_EXPORT_SECRET || "";
  if (!serverSecret) {
    console.error("Rate limiter unavailable; allowing request (RESUME_EXPORT_SECRET is not set).");
    return null;
  }

  const args = { bucket, anonymousKey: anonymousKeyFromHeaders(request.headers), serverSecret };
  try {
    const client = new ConvexHttpClient(convexUrl);
    const token = await convexAuthNextjsToken().catch(() => null);
    let result: ConsumeResult;
    if (token) {
      client.setAuth(token);
      try {
        result = await client.mutation(consumeRef, args);
      } catch (authError) {
        // The cookie only proves a token is present, not that it is valid: Convex rejects a
        // forged or expired one. Fall back to the IP bucket instead of failing open, or a
        // fake cookie would switch the limiter off.
        const name = authError instanceof Error ? authError.name : "Error";
        console.warn(`Rate limiter: session token rejected (${name}); limiting by IP.`);
        client.clearAuth();
        result = await client.mutation(consumeRef, args);
      }
    } else {
      client.clearAuth();
      result = await client.mutation(consumeRef, args);
    }
    if (result?.ok !== false) return null;

    const seconds = retryAfterSeconds(result.retryAfter);
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(seconds),
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    console.warn(`Rate limiter unavailable; allowing request (${name}).`);
    return null;
  }
}
