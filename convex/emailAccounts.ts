import { v } from "convex/values";
import { internalMutation, internalQuery, internalAction } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { api, internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";

export const list = internalQuery({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    const convexUserId = (user as any)?.convex_user_id || userId;

    const accounts = await ctx.db
      .query("emailAccounts")
      .withIndex("by_user", (q) => q.eq("userId", convexUserId))
      .collect();

    return accounts.map((a) => ({
      _id: a._id,
      email: a.email,
      status: a.status,
      pausedAt: a.pausedAt,
      connectedAt: a.connectedAt,
    }));
  },
});

// Pause/resume lead scanning for ONE inbox. Pausing only flips status — tokens and the
// Gmail historyId checkpoint are left untouched, so resuming re-scans from that old
// checkpoint and catches up on everything that landed during the pause. (Gmail expires a
// historyId after ~1 week; past that, listNewMessageIds re-seeds from the last 14 days.)
// Deliberately refuses to touch a "revoked" account — that needs a real reconnect.
export const setPaused = internalMutation({
  args: { accountId: v.id("emailAccounts"), paused: v.boolean() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    const convexUserId = (user as any)?.convex_user_id || userId;

    const account = await ctx.db.get(args.accountId);
    if (!account || account.userId !== convexUserId) {
      throw new Error("Account not found");
    }
    if (account.status === "revoked") {
      throw new Error("This inbox is disconnected — reconnect it before pausing or resuming.");
    }

    await ctx.db.patch(args.accountId, {
      status: args.paused ? ("paused" as const) : ("active" as const),
      pausedAt: args.paused ? Date.now() : undefined,
    });
    return { success: true };
  },
});

export const disconnect = internalMutation({
  args: { accountId: v.id("emailAccounts") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    const convexUserId = (user as any)?.convex_user_id || userId;

    const account = await ctx.db.get(args.accountId);
    if (!account || account.userId !== convexUserId) {
      throw new Error("Account not found");
    }
    await ctx.db.patch(args.accountId, { status: "revoked" as const });
    return { success: true };
  },
});

export const saveTokens = internalMutation({
  args: {
    userId: v.string(),
    email: v.string(),
    accessToken: v.string(),
    refreshToken: v.string(),
    tokenExpiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("emailAccounts")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("email"), args.email))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        accessToken: args.accessToken,
        refreshToken: args.refreshToken,
        tokenExpiresAt: args.tokenExpiresAt,
        status: "active" as const,
        pausedAt: undefined, // a fresh connect always resumes scanning
      });
      return existing._id;
    }

    return await ctx.db.insert("emailAccounts", {
      userId: args.userId,
      email: args.email,
      accessToken: args.accessToken,
      refreshToken: args.refreshToken,
      tokenExpiresAt: args.tokenExpiresAt,
      status: "active" as const,
      connectedAt: Date.now(),
    });
  },
});

// Public wrapper around saveTokens.
//
// saveTokens is intentionally an internalMutation (per the plan) so other Convex
// functions can call it via ctx.runMutation without exposing raw token-writing to
// clients. But the Next.js OAuth callback route (app/api/gmail/oauth/callback/route.ts)
// runs OUTSIDE Convex and talks to the deployment only over the public HTTP client -
// Convex rejects any attempt to invoke an internalMutation/internalQuery/internalAction
// that way ("Internal functions can only be called by other Convex functions"). This
// thin action is the sanctioned bridge for that one trusted caller.
//
// connectAccount must never trust a caller-supplied userId: unlike the earlier version
// of this action, it no longer accepts a userId argument at all. Instead it resolves the
// acting user's identity itself, the same way list/disconnect above do (getAuthUserId ->
// users row -> convex_user_id fallback) - here via api.auth.getConvexUserId, which
// performs that exact resolution and is already the source of truth the callback route
// used to verify the caller before this fix. ctx.runQuery propagates the action's own
// auth context, so this reflects only the identity of whoever is actually calling this
// action, never a client-supplied value. Without this, any caller could pass an
// arbitrary userId and overwrite another user's stored Gmail tokens via saveTokens'
// existing-row lookup. This also matches convex/jobs.ts's add mutation, which never
// accepts a client-supplied userId either.
export const connectAccount = internalAction({
  args: {
    email: v.string(),
    accessToken: v.string(),
    refreshToken: v.string(),
    tokenExpiresAt: v.number(),
  },
  handler: async (ctx, args): Promise<Id<"emailAccounts">> => {
    const convexUserId = await ctx.runQuery(api.auth.getConvexUserId, {});
    if (!convexUserId) throw new Error("Not authenticated");

    return await ctx.runMutation(internal.emailAccounts.saveTokens, {
      ...args,
      userId: convexUserId,
    });
  },
});

export const getActiveAccounts = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("emailAccounts")
      .filter((q) => q.eq(q.field("status"), "active"))
      .collect();
  },
});

// Active accounts for ONE user only. Backs the manual "Scan now" button so a user
// can trigger a poll of their own inboxes without kicking off a scan across every
// account in the app (which is what the cron's getActiveAccounts does).
export const getActiveAccountsForUser = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("emailAccounts")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("status"), "active"))
      .collect();
  },
});

// How many of this user's inboxes are paused. Lets the manual "Scan now" button say
// "all your inboxes are paused" instead of the misleading "no connected inboxes".
export const countPausedForUser = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const paused = await ctx.db
      .query("emailAccounts")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("status"), "paused"))
      .collect();
    return paused.length;
  },
});

export const updateTokens = internalMutation({
  args: {
    accountId: v.id("emailAccounts"),
    accessToken: v.string(),
    tokenExpiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.accountId, {
      accessToken: args.accessToken,
      tokenExpiresAt: args.tokenExpiresAt,
    });
  },
});

export const updateHistoryId = internalMutation({
  args: { accountId: v.id("emailAccounts"), historyId: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.accountId, { historyId: args.historyId });
  },
});

export const markRevoked = internalMutation({
  args: { accountId: v.id("emailAccounts") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.accountId, { status: "revoked" as const });
  },
});

export const getById = internalQuery({
  args: { accountId: v.id("emailAccounts") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.accountId);
  },
});

// ── Retirement of the job-leads email agent (Nov 17 2026) ─────────────────────
// One-off cleanup: revoke every stored Gmail grant at Google, then delete the row.
// Run with: npx convex run emailAccounts:revokeAndPurgeAll

export const countStored = internalQuery({
  args: {},
  handler: async (ctx): Promise<number> => (await ctx.db.query("emailAccounts").collect()).length,
});

export const tokensForPurge = internalQuery({
  args: {},
  handler: async (ctx): Promise<Array<{ id: Id<"emailAccounts">; refreshToken: string }>> =>
    (await ctx.db.query("emailAccounts").collect()).map((a) => ({ id: a._id, refreshToken: a.refreshToken })),
});

export const deleteStored = internalMutation({
  args: { id: v.id("emailAccounts") },
  handler: async (ctx, args): Promise<null> => {
    await ctx.db.delete(args.id);
    return null;
  },
});

export const revokeAndPurgeAll = internalAction({
  args: {},
  handler: async (ctx): Promise<{ total: number; revoked: number; revokeFailed: number; deleted: number }> => {
    const accounts: Array<{ id: Id<"emailAccounts">; refreshToken: string }> = await ctx.runQuery(internal.emailAccounts.tokensForPurge, {});
    let revoked = 0;
    let revokeFailed = 0;
    let deleted = 0;
    for (const account of accounts) {
      // Revoking the refresh token ends the grant at Google. A token that is already
      // dead returns 400; the row is deleted either way.
      const res = await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: account.refreshToken }).toString(),
      }).catch(() => null);
      if (res?.ok) revoked++;
      else revokeFailed++;
      await ctx.runMutation(internal.emailAccounts.deleteStored, { id: account.id });
      deleted++;
    }
    return { total: accounts.length, revoked, revokeFailed, deleted };
  },
});
