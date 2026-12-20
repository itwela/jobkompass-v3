/**
 * Shared-secret checks for Convex functions that only our own servers may call (the Stripe
 * webhook, the Next rate-limit guard, the free-resume queue). Only imports convex/values, so
 * vitest covers it and the V8 runtime loads it without Node.
 */
import { ConvexError } from "convex/values";

/**
 * Constant-time string compare. The loop runs once per character of `given` (which the
 * caller controls), never stopping early, so the time taken says nothing about how much of
 * `expected` matched or how long it is. False when either side is empty.
 */
export function constantTimeEqual(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (typeof given !== "string" || typeof expected !== "string") return false;
  if (!given || !expected) return false;
  let diff = given.length ^ expected.length;
  for (let i = 0; i < given.length; i++) {
    diff |= given.charCodeAt(i) ^ expected.charCodeAt(i % expected.length);
  }
  return diff === 0;
}

/** True when `given` is RESUME_EXPORT_SECRET, the secret Vercel and Convex both hold. */
export function isServerSecret(given: string | null | undefined): boolean {
  return constantTimeEqual(given, process.env.RESUME_EXPORT_SECRET);
}

/** Throws "Not allowed" unless `given` is RESUME_EXPORT_SECRET (constant-time). */
export function assertServerSecret(given: string | null | undefined): void {
  if (!isServerSecret(given)) throw new ConvexError("Not allowed");
}
