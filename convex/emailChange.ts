/**
 * Change or verify the email on an account (Settings, Account).
 *
 * The email is the sign-in address and what Google sign-in matches accounts on, so it only
 * ever changes to an address the person has proven they own: we send an 8-digit code there
 * and they type it back. Asking for a code for the address already on the account verifies
 * it without changing anything.
 *
 * request (action)  makes the code, stores its hash (begin), emails the code.
 * confirm (action)  hashes what was typed and checks it (finish). On a change it also moves
 *                   the password sign-in to the new address and tells the old address.
 *                   Either way every OTHER session of the account is signed out: the inbox
 *                   owner is now in charge, and nobody else's open session should outlive that.
 * The rules live in convex/emailChangeLogic.ts. The words are in lib/legal/copy.ts.
 */
import { v } from "convex/values";
import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { EMAIL_CHANGE_MAIL } from "../lib/legal/copy";
import { OPERATOR } from "../lib/legal/types";
import { CODE_TTL_MS, RESEND_WAIT_MS, checkCode, codeFrom, hashCode, isValidEmail, normalizeEmail } from "./emailChangeLogic";
import { sendMail } from "./mail";
import { consumeOrFailOpen } from "./rateLimit";
import { signOutSessions } from "./authSessions";
import { hasLiveSession } from "./authSessions";

export type RequestResult =
  | { status: "sent"; email: string; expiresAt: number; resendAt: number }
  | { status: "signedOut" | "same" | "invalid" | "taken" | "cooldown" | "hourly" | "verified" | "send" };

export type ConfirmResult =
  | { status: "changed" | "verified"; email: string }
  | { status: "signedOut" | "none" | "expired" | "locked" | "taken" }
  | { status: "wrong"; left: number };

async function pendingFor(ctx: { db: QueryCtx["db"] }, userId: Id<"users">) {
  return await ctx.db.query("emailChanges").withIndex("by_user", (q) => q.eq("userId", userId)).first();
}

/** Whether another account already signs in with, or is stored under, this address. */
async function takenByAnother(ctx: MutationCtx, userId: Id<"users">, email: string): Promise<boolean> {
  const users = await ctx.db.query("users").withIndex("email", (q) => q.eq("email", email)).take(5);
  if (users.some((u) => u._id !== userId)) return true;
  const accounts = await ctx.db
    .query("authAccounts")
    .withIndex("providerAndAccountId", (q) => q.eq("provider", "password").eq("providerAccountId", email))
    .take(5);
  return accounts.some((a) => a.userId !== userId);
}

/** What Settings shows: the address, whether it is verified, and any code still waiting. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!userId || !user) return null;
    const pending = await pendingFor(ctx, userId);
    return {
      email: ((user as any).email ?? null) as string | null,
      verified: typeof (user as any).emailVerificationTime === "number",
      pending: pending ? { email: pending.newEmail, expiresAt: pending.expiresAt, resendAt: pending.sentAt + RESEND_WAIT_MS } : null,
    };
  },
});

export const begin = internalMutation({
  args: { email: v.optional(v.string()), codeHash: v.string() },
  handler: async (ctx, args): Promise<RequestResult | { status: "go"; to: string; expiresAt: number; resendAt: number }> => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!userId || !user || !(await hasLiveSession(ctx))) return { status: "signedOut" };
    const current = normalizeEmail(String((user as any).email ?? ""));
    const verified = typeof (user as any).emailVerificationTime === "number";
    const target = args.email === undefined ? current : normalizeEmail(args.email);
    if (!isValidEmail(target)) return { status: "invalid" };
    if (target === current && verified) return { status: args.email === undefined ? "verified" : "same" };
    if (target !== current && (await takenByAnother(ctx, userId, target))) return { status: "taken" };

    const now = Date.now();
    const pending = await pendingFor(ctx, userId);
    if (pending && now < pending.sentAt + RESEND_WAIT_MS) return { status: "cooldown" };
    const limit = await consumeOrFailOpen(ctx, "emailCode", userId);
    if (!limit.ok) return { status: "hourly" };

    if (pending) await ctx.db.delete(pending._id);
    await ctx.db.insert("emailChanges", { userId, newEmail: target, codeHash: args.codeHash, expiresAt: now + CODE_TTL_MS, attempts: 0, sentAt: now });
    return { status: "go", to: target, expiresAt: now + CODE_TTL_MS, resendAt: now + RESEND_WAIT_MS };
  },
});

/** The email could not be sent: the code nobody received is withdrawn. */
export const abort = internalMutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const pending = userId ? await pendingFor(ctx, userId) : null;
    if (pending) await ctx.db.delete(pending._id);
  },
});

/** Sends a code. With no email it verifies the address already on the account. */
export const request = action({
  args: { email: v.optional(v.string()) },
  handler: async (ctx, args): Promise<RequestResult> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { status: "signedOut" };
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const code = codeFrom(random[0]);
    const started = await ctx.runMutation(internal.emailChange.begin, { email: args.email, codeHash: await hashCode(code, userId) });
    if (started.status !== "go") return started;
    const sent = await sendMail(ctx, {
      to: started.to,
      subject: EMAIL_CHANGE_MAIL.codeSubject.replace("{code}", code),
      text: EMAIL_CHANGE_MAIL.codeText.replaceAll("{code}", code),
    }, { kind: "email_code", why: args.email ? "They asked to change their email to this address." : "They asked to verify their email.", userId });
    if (!sent) {
      await ctx.runMutation(internal.emailChange.abort, {});
      return { status: "send" };
    }
    return { status: "sent", email: started.to, expiresAt: started.expiresAt, resendAt: started.resendAt };
  },
});

export const finish = internalMutation({
  args: { codeHash: v.string() },
  handler: async (ctx, args): Promise<ConfirmResult & { oldEmail?: string }> => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!userId || !user || !(await hasLiveSession(ctx))) return { status: "signedOut" };
    const pending = await pendingFor(ctx, userId);
    const check = checkCode(pending, args.codeHash, Date.now());
    if (!pending || check.status === "none") return { status: "none" };
    if (check.status === "expired" || check.status === "locked") {
      await ctx.db.delete(pending._id);
      return { status: check.status };
    }
    if (check.status === "wrong") {
      await ctx.db.patch(pending._id, { attempts: pending.attempts + 1 });
      return check;
    }

    const oldEmail = String((user as any).email ?? "");
    const newEmail = pending.newEmail;
    const changed = normalizeEmail(oldEmail) !== newEmail;
    // Someone else may have taken the address while the code was in the inbox.
    if (changed && (await takenByAnother(ctx, userId, newEmail))) {
      await ctx.db.delete(pending._id);
      return { status: "taken" };
    }
    await ctx.db.patch(userId, { email: newEmail, emailVerificationTime: Date.now() } as any);
    // Password sign-in is looked up by this address: move it, or the new email cannot sign in.
    const accounts = await ctx.db.query("authAccounts").withIndex("userIdAndProvider", (q) => q.eq("userId", userId)).collect();
    for (const account of accounts) {
      if (account.provider === "password") await ctx.db.patch(account._id, { providerAccountId: newEmail, emailVerified: newEmail });
    }
    await ctx.db.delete(pending._id);
    // Sign out every other device/browser; the one that typed the code stays signed in.
    const currentSession = await getAuthSessionId(ctx);
    await signOutSessions(ctx.db, userId, currentSession);
    return changed ? { status: "changed", email: newEmail, oldEmail } : { status: "verified", email: newEmail };
  },
});

/** Checks the typed code. On a change, the old address is told. */
export const confirm = action({
  args: { code: v.string() },
  handler: async (ctx, args): Promise<ConfirmResult> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { status: "signedOut" };
    const result = await ctx.runMutation(internal.emailChange.finish, { codeHash: await hashCode(args.code, userId) });
    if (result.status === "changed") {
      const { oldEmail, ...rest } = result;
      if (oldEmail && isValidEmail(normalizeEmail(oldEmail))) {
        await sendMail(ctx, {
          to: oldEmail,
          subject: EMAIL_CHANGE_MAIL.noticeSubject,
          text: EMAIL_CHANGE_MAIL.noticeText.replaceAll("{newEmail}", result.email).replaceAll("{support}", OPERATOR.email),
        }, { kind: "email_changed", why: "Their sign-in email was changed. This went to the old address.", userId });
      }
      return rest;
    }
    return result;
  },
});

/** "Use a different email": withdraws the waiting code. */
export const cancel = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = (await hasLiveSession(ctx)) ? await getAuthUserId(ctx) : null;
    const pending = userId ? await pendingFor(ctx, userId) : null;
    if (pending) await ctx.db.delete(pending._id);
    return { cancelled: !!pending };
  },
});
