import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "./_generated/server";
import { consumeOrFailOpen, type ConsumeResult } from "./rateLimit";
import { resolvePublicConsume } from "./rateLimitConfig";
import { assertServerSecret } from "./serverSecret";

/**
 * Next.js AI routes call this before they touch a model.
 * The user id comes from the auth token. The anonymous key is an IP hash
 * minted by the Next server, never a raw IP and never a client-supplied user id.
 *
 * Server-only: `serverSecret` must be RESUME_EXPORT_SECRET (constant-time check). Without
 * it any browser could call this with any bucket and anonymous key and spend other
 * visitors' limits (the shared "ip:unknown" bucket, or a victim's IP hash).
 */
export const consume = mutation({
  args: {
    bucket: v.union(v.literal("ai"), v.literal("freeResume"), v.literal("render")),
    anonymousKey: v.optional(v.string()),
    serverSecret: v.string(),
  },
  handler: async (ctx, args): Promise<ConsumeResult> => {
    assertServerSecret(args.serverSecret);
    const userId = await getAuthUserId(ctx);
    const resolved = resolvePublicConsume({
      bucket: args.bucket,
      userId: userId ? String(userId) : null,
      anonymousKey: args.anonymousKey,
    });
    return await consumeOrFailOpen(ctx, resolved.bucket, resolved.key);
  },
});
