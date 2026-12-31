/**
 * "Download your data" and "Delete account" (Settings, Your data).
 *
 * Export: the browser pages through exportProfile / exportPage / exportMessages with the
 * person's own session and builds the file itself (lib/account/exportClient.ts). Every
 * query reads only rows stored under the caller's own user id.
 *
 * Delete: app/api/account/delete stops the person's Stripe subscription first, then calls
 * deleteMyAccount. That mutation removes the sign-in records and the account row in one
 * transaction, so the person is signed out everywhere and the email is free to sign up
 * again at once; the rest of their rows are removed in small batches right after (purge).
 *
 * Which tables count as a person's data is decided in convex/accountTables.ts.
 */
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { EMAIL_CHANGE_MAIL } from "../lib/legal/copy";
import { OPERATOR } from "../lib/legal/types";
import { sendMail } from "./mail";
import { forgetLimits } from "./rateLimit";
import { isServerSecret } from "./serverSecret";
import { anonymisedPatch } from "./aiUsageModel";
import {
  EMAIL_TABLES,
  emailSpellings,
  EXPORT_TABLES,
  MESSAGES_PAGE,
  OWNED_TABLES,
  exportRow,
  isDeleteConfirmed,
  ownerKeys,
} from "./accountTables";

/** Rows removed per purge run. Small: resumes and chat messages can each be large. */
const PURGE_BATCH = 40;
/** A sign-in token issued before the delete can still be presented for up to an hour. */
const LATE_SWEEP_MS = 75 * 60 * 1000;

async function caller(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  return { userId, user, keys: ownerKeys(userId, (user as any).convex_user_id) };
}

/** The account's email, only when the person has proven it is theirs. */
function verifiedEmail(user: unknown): string | null {
  const u = user as { email?: string; emailVerificationTime?: number } | null;
  return u?.email && typeof u.emailVerificationTime === "number" ? u.email : null;
}

/**
 * Records stored under an email address and not under an account: a waitlist entry, contact
 * form messages, free generator use. Read only for a verified address (convex/accountTables.ts).
 */
export const exportEmailRecords = query({
  args: {},
  handler: async (ctx) => {
    const me = await caller(ctx);
    if (!me) return null;
    const email = verifiedEmail(me.user);
    if (!email) return { verified: false, records: {} as Record<string, Record<string, unknown>[]> };
    const records: Record<string, Record<string, unknown>[]> = {};
    for (const spec of EMAIL_TABLES) {
      const rows: Record<string, unknown>[] = [];
      for (const spelling of emailSpellings(email)) {
        const found = await (ctx.db.query(spec.table as any) as any).withIndex(spec.index, (q: any) => q.eq("email", spelling)).take(500);
        for (const row of found) rows.push(exportRow(row, spec.secret));
      }
      records[spec.exportName] = rows;
    }
    return { verified: true, records };
  },
});

/** Removes the email-keyed records of a verified address. Usage counts stay, without the email. */
async function deleteEmailRecords(ctx: MutationCtx, email: string): Promise<number> {
  let removed = 0;
  for (const spec of EMAIL_TABLES) {
    for (const spelling of emailSpellings(email)) {
      const rows = await (ctx.db.query(spec.table as any) as any).withIndex(spec.index, (q: any) => q.eq("email", spelling)).take(500);
      for (const row of rows) {
        if (spec.onDelete === "clear") await ctx.db.patch(row._id, { email: undefined } as any);
        else await ctx.db.delete(row._id);
        removed++;
      }
    }
  }
  return removed;
}

/** Google refresh tokens from the retired inbox feature, so the grant can be withdrawn at Google. */
async function googleTokens(ctx: MutationCtx, keys: string[]): Promise<string[]> {
  const tokens: string[] = [];
  for (const key of keys) {
    const rows = await ctx.db.query("emailAccounts").withIndex("by_user", (q) => q.eq("userId", key)).take(20);
    for (const row of rows) if (row.refreshToken) tokens.push(row.refreshToken);
  }
  return tokens;
}

/**
 * Everything that has to happen in the same transaction as a delete, shared by the
 * self-serve and the operator delete. Returns what the follow-up action needs.
 */
async function deleteAccountNow(ctx: MutationCtx, userId: Id<"users">, user: unknown) {
  const keys = ownerKeys(userId, (user as any).convex_user_id);
  const email = ((user as any).email ?? null) as string | null;
  const verified = verifiedEmail(user);
  const tokens = await googleTokens(ctx, keys);
  const emailRecords = verified ? await deleteEmailRecords(ctx, verified) : 0;
  const signIn = await deleteSignIn(ctx, userId);
  for (const key of keys) await forgetLimits(ctx, key);
  await ctx.scheduler.runAfter(0, internal.account.purge, { keys });
  // Anything written with a token issued just before the delete is swept once it has expired.
  await ctx.scheduler.runAfter(LATE_SWEEP_MS, internal.account.purge, { keys });
  await ctx.scheduler.runAfter(0, internal.account.afterDelete, { email: email ?? undefined, googleTokens: tokens });
  return { ...signIn, emailRecords, emailVerified: !!verified };
}

/** After a delete: tell the person it happened, and withdraw any Google grant. Best effort. */
export const afterDelete = internalAction({
  args: { email: v.optional(v.string()), googleTokens: v.array(v.string()) },
  handler: async (ctx, args) => {
    for (const token of args.googleTokens) {
      try {
        await fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: `token=${encodeURIComponent(token)}`,
        });
      } catch { /* already revoked or unreachable */ }
    }
    if (args.email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(args.email)) {
      await sendMail(ctx, {
        to: args.email,
        subject: EMAIL_CHANGE_MAIL.deletedSubject,
        text: EMAIL_CHANGE_MAIL.deletedText.replaceAll("{support}", OPERATOR.email),
      }, { kind: "account_deleted", why: "Someone deleted their account. Their address is not kept." });
    }
  },
});

/** The account itself, as the export file shows it. */
export const exportProfile = query({
  args: {},
  handler: async (ctx) => {
    const me = await caller(ctx);
    if (!me) return null;
    const u = me.user as any;
    const accounts = await ctx.db
      .query("authAccounts")
      .withIndex("userIdAndProvider", (q) => q.eq("userId", me.userId))
      .collect();
    return {
      id: me.userId,
      name: u.name ?? null,
      email: u.email ?? null,
      username: u.username ?? null,
      image: u.image ?? null,
      createdAt: u._creationTime,
      lastSignInAt: u.lastSignInAt ?? null,
      emailVerifiedAt: u.emailVerificationTime ?? null,
      defaultTemplate: u.defaultTemplate ?? null,
      writingPreferences: u.resumePreferences ?? [],
      signInMethods: accounts.map((a) => a.provider),
    };
  },
});

/**
 * One page of one table. `step` walks the caller's owner ids (almost always just one);
 * pass back `next` until it comes back null.
 */
export const exportPage = query({
  args: {
    table: v.string(),
    step: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const me = await caller(ctx);
    if (!me) throw new ConvexError("Sign in to download your data.");
    const spec = EXPORT_TABLES.find((t) => t.table === args.table);
    if (!spec) throw new ConvexError("Unknown table");
    const step = args.step ?? 0;
    const key = me.keys[step];
    if (!key) return { rows: [], next: null };

    const page = await (ctx.db.query(spec.table as any) as any)
      .withIndex(spec.index, (q: any) => q.eq(spec.field, key))
      .paginate({ cursor: args.cursor ?? null, numItems: spec.page });

    const rows = [] as Record<string, unknown>[];
    for (const doc of page.page as Record<string, unknown>[]) {
      const row = exportRow(doc, spec.secret);
      if (spec.file && doc[spec.file]) {
        row.fileUrl = await ctx.storage.getUrl(doc[spec.file] as Id<"_storage">);
      }
      rows.push(row);
    }
    const next = !page.isDone
      ? { step, cursor: page.continueCursor as string }
      : step + 1 < me.keys.length ? { step: step + 1, cursor: null } : null;
    return { rows, next };
  },
});

/** One page of one chat's messages. The thread must be the caller's. */
export const exportMessages = query({
  args: { threadId: v.id("threads"), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const me = await caller(ctx);
    if (!me) throw new ConvexError("Sign in to download your data.");
    const thread = await ctx.db.get(args.threadId);
    if (!thread || !thread.userId || !me.keys.includes(thread.userId)) throw new ConvexError("Chat not found");
    const page = await ctx.db
      .query("messages")
      .withIndex("by_thread_and_created", (q) => q.eq("threadId", args.threadId))
      .paginate({ cursor: args.cursor ?? null, numItems: MESSAGES_PAGE });
    return {
      rows: page.page.map((m) => ({ role: m.role, content: m.content, createdAt: m.createdAt, toolCalls: m.toolCalls })),
      next: page.isDone ? null : page.continueCursor,
    };
  },
});

function assertServerSecret(secret: string) {
  if (!isServerSecret(secret)) throw new ConvexError("Not allowed");
}

/** Sign-in records and the account row. One transaction: after it, no session of theirs works. */
async function deleteSignIn(ctx: MutationCtx, userId: Id<"users">) {
  const sessions = await ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", userId)).collect();
  // Half-finished Google sign-ins. The table has no index on the session and only holds
  // rows for sign-ins in flight, so it is read whole (capped).
  const sessionIds = new Set(sessions.map((s) => s._id as string));
  const verifiers = sessionIds.size ? await ctx.db.query("authVerifiers").take(1000) : [];
  for (const verifier of verifiers) {
    if (verifier.sessionId && sessionIds.has(verifier.sessionId as string)) await ctx.db.delete(verifier._id);
  }
  for (const session of sessions) {
    const tokens = await ctx.db.query("authRefreshTokens").withIndex("sessionId", (q) => q.eq("sessionId", session._id)).collect();
    for (const token of tokens) await ctx.db.delete(token._id);
    await ctx.db.delete(session._id);
  }
  const accounts = await ctx.db.query("authAccounts").withIndex("userIdAndProvider", (q) => q.eq("userId", userId)).collect();
  for (const account of accounts) {
    const codes = await ctx.db.query("authVerificationCodes").withIndex("accountId", (q) => q.eq("accountId", account._id)).collect();
    for (const code of codes) await ctx.db.delete(code._id);
    // Failed sign-in counters are stored under the account's own identifiers.
    for (const identifier of new Set([account._id as string, account.providerAccountId])) {
      const limits = await ctx.db.query("authRateLimits").withIndex("identifier", (q) => q.eq("identifier", identifier)).collect();
      for (const limit of limits) await ctx.db.delete(limit._id);
    }
    await ctx.db.delete(account._id);
  }
  await ctx.db.delete(userId);
  return { sessions: sessions.length, accounts: accounts.length };
}

/**
 * Deletes up to `budget` of one owner's rows. Returns how many it removed; fewer than the
 * budget means nothing is left. A chat goes only after all its messages are gone.
 */
async function purgeSome(ctx: MutationCtx, keys: string[], budget: number): Promise<number> {
  let left = budget;
  for (const spec of OWNED_TABLES) {
    for (const key of keys) {
      if (left <= 0) return budget;
      const rows = (await (ctx.db.query(spec.table as any) as any)
        .withIndex(spec.index, (q: any) => q.eq(spec.field, key))
        .take(left)) as Record<string, any>[];
      for (const row of rows) {
        if (left <= 0) return budget;
        if (spec.table === "threads") {
          const messages = await ctx.db
            .query("messages")
            .withIndex("by_thread", (q) => q.eq("threadId", row._id))
            .take(left);
          for (const message of messages) await ctx.db.delete(message._id);
          left -= messages.length;
          // The budget ran out inside this chat: come back for the rest before removing it.
          if (left <= 0) return budget;
        }
        if (spec.anonymise) {
          await ctx.db.patch(row._id, anonymisedPatch(row) as any);
          left -= 1;
          continue;
        }
        if (spec.file && row[spec.file]) {
          try { await ctx.storage.delete(row[spec.file]); } catch { /* already gone */ }
        }
        await ctx.db.delete(row._id);
        left -= 1;
      }
    }
  }
  return budget - left;
}

/** Removes a deleted account's rows in batches, rescheduling itself until none are left. */
export const purge = internalMutation({
  args: { keys: v.array(v.string()), removed: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const removed = await purgeSome(ctx, args.keys, PURGE_BATCH);
    const total = (args.removed ?? 0) + removed;
    if (removed >= PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.account.purge, { keys: args.keys, removed: total });
      return { done: false, removed: total };
    }
    console.log(`[Account] Purge finished: ${total} rows removed`);
    return { done: true, removed: total };
  },
});

/**
 * Deletes the signed-in person's account. Called only by app/api/account/delete (the
 * server secret), after it has stopped their Stripe subscription: called straight from a
 * browser it would leave a deleted account still being charged.
 */
export const deleteMyAccount = mutation({
  args: { serverSecret: v.string(), confirm: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret);
    if (!isDeleteConfirmed(args.confirm)) throw new ConvexError("Type the word to confirm.");
    const me = await caller(ctx);
    if (!me) throw new ConvexError("Sign in to delete your account.");
    await deleteAccountNow(ctx, me.userId, me.user);
    return { deleted: true };
  },
});

/**
 * Operator delete, for a request that arrives by email (the person cannot sign in, or asks
 * us to do it). Reached only through app/api/account/operator-delete, which reads the
 * Stripe customer with operatorLookup, stops billing, then calls operatorDelete. There is
 * deliberately no version that skips the billing step.
 */
export const operatorLookup = query({
  args: { serverSecret: v.string(), userId: v.optional(v.string()), email: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret);
    let user = null as any;
    const asId = args.userId ? ctx.db.normalizeId("users", args.userId) : null;
    if (asId) user = await ctx.db.get(asId);
    if (!user && args.email) {
      const matches = await ctx.db.query("users").withIndex("email", (q) => q.eq("email", args.email!.trim())).take(2);
      if (matches.length > 1) throw new ConvexError("More than one account has that email: use the user id");
      user = matches[0] ?? null;
    }
    if (!user) return null;
    const customers = new Set<string>();
    for (const key of ownerKeys(user._id, user.convex_user_id)) {
      const rows = await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", key)).collect();
      for (const row of rows) if (row.stripeCustomerId) customers.add(row.stripeCustomerId);
    }
    return { userId: user._id as string, email: (user.email ?? null) as string | null, emailVerified: !!verifiedEmail(user), stripeCustomerIds: [...customers] };
  },
});

export const operatorDelete = mutation({
  args: { serverSecret: v.string(), userId: v.id("users") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret);
    const user = await ctx.db.get(args.userId);
    if (!user) throw new ConvexError("No such user");
    const result = await deleteAccountNow(ctx, args.userId, user);
    return { deleted: true, ...result };
  },
});

/**
 * Accounts whose email was changed away from the address they sign in with, from before
 * the email became read-only. Counts only.
 */
export const emailAudit = internalQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").take(5000);
    let mismatched = 0;
    let sharedEmail = 0;
    const seen = new Map<string, number>();
    for (const user of users) {
      const email = String((user as any).email ?? "").trim().toLowerCase();
      if (email) seen.set(email, (seen.get(email) ?? 0) + 1);
      const accounts = await ctx.db.query("authAccounts").withIndex("userIdAndProvider", (q) => q.eq("userId", user._id)).collect();
      const password = accounts.filter((a) => a.provider === "password");
      if (password.length && email && !password.some((a) => a.providerAccountId.trim().toLowerCase() === email)) mismatched++;
    }
    for (const n of seen.values()) if (n > 1) sharedEmail += n;
    return { users: users.length, passwordEmailMismatch: mismatched, usersSharingAnEmail: sharedEmail };
  },
});

/** How many rows are stored under an owner id, per table. Counts only: used to check a delete. */
export const countOwned = internalQuery({
  args: { keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const counts: Record<string, number> = {};
    for (const spec of OWNED_TABLES) {
      for (const key of args.keys) {
        const rows = await (ctx.db.query(spec.table as any) as any)
          .withIndex(spec.index, (q: any) => q.eq(spec.field, key))
          .take(1000);
        counts[spec.table] = (counts[spec.table] ?? 0) + rows.length;
      }
    }
    return counts;
  },
});

/**
 * Rows from before owner ids were stored: jobs, resources and chats with no userId at all.
 * Nobody can reach them and no delete would find them. Counts only.
 */
export const legacyAudit = internalQuery({
  args: {},
  handler: async (ctx) => {
    const counts: Record<string, number> = {};
    for (const table of ["jobs", "resources", "threads"] as const) {
      const rows = await (ctx.db.query(table) as any).withIndex("by_user", (q: any) => q.eq("userId", undefined)).take(2000);
      counts[table] = rows.length;
    }
    return counts;
  },
});

/** How many records are stored under an email address, per table. Counts only: used to check a delete. */
export const countEmailRecords = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const counts: Record<string, number> = {};
    for (const spec of EMAIL_TABLES) {
      let n = 0;
      for (const spelling of emailSpellings(args.email)) {
        n += (await (ctx.db.query(spec.table as any) as any).withIndex(spec.index, (q: any) => q.eq("email", spelling)).take(1000)).length;
      }
      counts[spec.table] = n;
    }
    return counts;
  },
});
