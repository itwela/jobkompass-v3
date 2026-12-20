import { v } from "convex/values";
import { action, internalAction, mutation, query, internalQuery, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import { hasLiveSession } from "./authSessions";
import {
  hasLegacyKeyShape,
  isLegacyStoredKey,
  isPresentableKey,
  lastFourOf,
  maskedKey,
  newExtensionKey,
  storedFormOf,
} from "./extensionKeyFormat";

/**
 * Chrome extension API keys. Only a SHA-256 hash of each key is stored (format and the
 * legacy plaintext rows: convex/extensionKeyFormat.ts). The plaintext is returned once, by
 * `generate`, and can never be read back.
 */

/** The id rows are written under: users.convex_user_id, else the auth id. */
async function currentConvexUserId(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  return (user as any).convex_user_id || userId;
}

/**
 * Generate a new key for the signed-in user, revoking any earlier one. Returns the
 * plaintext ONCE. An action because the hash needs Web Crypto (`crypto.subtle`), which is
 * only guaranteed in the action runtime (same as convex/agent/keys.ts).
 */
export const generate = action({
  args: {},
  handler: async (ctx): Promise<string> => {
    const apiKey = newExtensionKey();
    const stored = await storedFormOf(apiKey);
    await ctx.runMutation(internal.extensionApiKeys.storeNew, { stored });
    return apiKey;
  },
});

/** Stores a freshly hashed key for the signed-in user (auth carries over from `generate`). */
export const storeNew = internalMutation({
  args: { stored: v.string() },
  handler: async (ctx, args) => {
    const convexUserId = await currentConvexUserId(ctx);
    if (!convexUserId || !(await hasLiveSession(ctx))) throw new Error("Not authenticated");

    // Revoke any existing keys for this user
    const existingKeys = await ctx.db
      .query("extensionApiKeys")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();
    for (const key of existingKeys) {
      if (key.isActive) await ctx.db.patch(key._id, { isActive: false });
    }

    const now = Date.now();
    await ctx.db.insert("extensionApiKeys", {
      userId: convexUserId,
      key: args.stored,
      isActive: true,
      createdAt: now,
      lastUsedAt: now,
    });
  },
});

/** The active key's details for Settings. Never the key itself (it is not stored). */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const convexUserId = await currentConvexUserId(ctx);
    if (!convexUserId) return null;

    const activeKey = await ctx.db
      .query("extensionApiKeys")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .first();

    if (!activeKey) return null;

    return {
      masked: maskedKey(activeKey.key),
      last4: lastFourOf(activeKey.key),
      createdAt: activeKey.createdAt,
      lastUsedAt: activeKey.lastUsedAt,
    };
  },
});

// Revoke the current API key
export const revoke = mutation({
  args: {},
  handler: async (ctx) => {
    const convexUserId = await currentConvexUserId(ctx);
    if (!convexUserId) throw new Error("Not authenticated");

    const activeKeys = await ctx.db
      .query("extensionApiKeys")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    for (const key of activeKeys) {
      await ctx.db.patch(key._id, { isActive: false });
    }

    return { success: true };
  },
});

/** Internal: the active key row stored as `stored` (the hashed form). */
export const lookupByKey = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const apiKeyRecord = await ctx.db
      .query("extensionApiKeys")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();

    if (!apiKeyRecord || !apiKeyRecord.isActive) {
      return null;
    }

    return {
      _id: apiKeyRecord._id,
      userId: apiKeyRecord.userId,
    };
  },
});

/**
 * Internal: a key made before keys were hashed. Finds the row still holding `presented` in
 * plaintext and rewrites it to `stored` (the hashed form), so the Chrome extension keeps
 * working with the key people already saved and the plaintext leaves the database the first
 * time it is used. Only a real "jk_" key can match, and only a plaintext row: a stored hash
 * sent as a key never matches.
 */
export const lookupLegacyAndMigrate = internalMutation({
  args: { presented: v.string(), stored: v.string() },
  handler: async (ctx, args) => {
    if (!isPresentableKey(args.presented) || !hasLegacyKeyShape(args.presented)) return null;
    const row = await ctx.db
      .query("extensionApiKeys")
      .withIndex("by_key", (q) => q.eq("key", args.presented))
      .first();
    if (!row || !isLegacyStoredKey(row.key) || row.key !== args.presented) return null;
    // Migrate inactive rows too: no plaintext key should stay in the table.
    await ctx.db.patch(row._id, { key: args.stored });
    if (!row.isActive) return null;
    return { _id: row._id, userId: row.userId };
  },
});

/** Internal: up to `limit` rows still holding a plaintext key ("jk_" sorts between these bounds). */
export const legacyBatch = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("extensionApiKeys")
      .withIndex("by_key", (q) => q.gte("key", "jk_").lt("key", "jk`"))
      .take(Math.max(1, Math.min(args.limit, 200)));
    return rows.filter((r) => isLegacyStoredKey(r.key)).map((r) => ({ _id: r._id, key: r.key }));
  },
});

/** Internal: swaps one row's plaintext for its hash, if it still holds that plaintext. */
export const replaceLegacy = internalMutation({
  args: { id: v.id("extensionApiKeys"), presented: v.string(), stored: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (row && row.key === args.presented && isLegacyStoredKey(row.key)) await ctx.db.patch(row._id, { key: args.stored });
  },
});

/**
 * One-off: hash every plaintext key still in the table (active ones are also migrated on
 * first use). Safe to run any number of times; existing keys keep working.
 *   npx convex run extensionApiKeys:backfillHashes
 */
export const backfillHashes = internalAction({
  args: {},
  handler: async (ctx): Promise<{ migrated: number }> => {
    let migrated = 0;
    for (let round = 0; round < 1000; round++) {
      const batch: Array<{ _id: Id<"extensionApiKeys">; key: string }> = await ctx.runQuery(internal.extensionApiKeys.legacyBatch, { limit: 100 });
      if (batch.length === 0) break;
      for (const row of batch) {
        await ctx.runMutation(internal.extensionApiKeys.replaceLegacy, { id: row._id, presented: row.key, stored: await storedFormOf(row.key) });
        migrated++;
      }
    }
    return { migrated };
  },
});

// Internal: Update lastUsedAt timestamp (called from extension action)
export const markUsed = internalMutation({
  args: { keyId: v.id("extensionApiKeys") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.keyId, { lastUsedAt: Date.now() });
  },
});
