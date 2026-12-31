/**
 * Sends the reminders in convex/remindersModel.ts, once a day, and lets people switch them off.
 *
 * Nothing goes out until REMINDER_EMAILS=on and MAIL_POSTAL_ADDRESS is set: US law wants a
 * postal address in this kind of email, and it stays out of this public repo.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalAction, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { parseAdminIds, requireAdmin } from "./adminAuth";
import { ownerKeysFor } from "./documentUsage";
import { sendMail } from "./mail";
import { isReminder, reminderDue, reminderText, whyDue, type PersonState } from "./remindersModel";
import type { Reminder } from "./accountEventsModel";

const PAGE = 40;
const TOKEN = /^[0-9a-f]{32}$/;
const ADMIN_LIMIT = 200;

const address = () => (process.env.MAIL_POSTAL_ADDRESS ?? "").replace(/\s+/g, " ").trim();
const isOn = () => process.env.REMINDER_EMAILS === "on" && !!address();
const site = () => (process.env.SITE_URL || "https://www.myjobkompass.com").replace(/\/$/, "");

function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

const rowOf = (ctx: QueryCtx | MutationCtx, userId: string) => ctx.db.query("reminders").withIndex("by_user", (q) => q.eq("userId", userId)).unique();

type User = Doc<"users">;

async function stateOf(ctx: QueryCtx | MutationCtx, user: User): Promise<{ owner: string; row: Doc<"reminders"> | null; state: PersonState }> {
  const keys = await ownerKeysFor(ctx, user._id);
  const owner = keys[keys.length - 1];
  const each = async <T>(f: (key: string) => Promise<T[]>) => (await Promise.all(keys.map(f))).flat();
  const [row, events, resumes, jobs, threads, session, logged] = await Promise.all([
    rowOf(ctx, owner),
    ctx.db.query("accountEvents").withIndex("by_user_at", (q) => q.eq("userId", owner)).order("desc").take(10),
    each((k) => ctx.db.query("resumes").withIndex("by_user", (q) => q.eq("userId", k)).order("desc").take(5)),
    each((k) => ctx.db.query("jobs").withIndex("by_user", (q) => q.eq("userId", k)).order("desc").take(1)),
    each((k) => ctx.db.query("threads").withIndex("by_user", (q) => q.eq("userId", k)).order("desc").take(1)),
    ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", user._id)).order("desc").first(),
    ctx.db.query("accountEvents").withIndex("by_user_at", (q) => q.eq("userId", owner)).first(),
  ]);
  // A session renews its token while the app is open, so this sees people who only look around.
  const renewed = session ? await ctx.db.query("authRefreshTokens").withIndex("sessionId", (q) => q.eq("sessionId", session._id)).order("desc").first() : null;
  const theirs = events.filter((e) => e.event !== "email_sent");
  return {
    owner,
    row,
    state: {
      email: user.email,
      isAdmin: parseAdminIds(process.env.ADMIN_USER_IDS).has(String(user._id)),
      off: row?.off ?? false,
      joinedAt: user._creationTime,
      lastSeenAt: Math.max(user._creationTime, user.lastSignInAt ?? 0, theirs[0]?.at ?? 0, renewed?._creationTime ?? 0, ...[...resumes, ...jobs, ...threads].map((r) => r._creationTime)),
      before: logged?.event !== "account_created",
      hasResume: resumes.length > 0,
      hasWritten: resumes.some((r) => !!r.tailoring || !!r.tailoredFrom) || events.some((e) => e.event === "resume_written" && e.outcome === "ok"),
      sent: row?.sent ?? [],
    },
  };
}

/** Daily: a page of accounts at a time, so it keeps working when there are thousands. */
export const run = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, { cursor }): Promise<null> => {
    if (!isOn()) return null;
    const now = Date.now();
    const page = await ctx.db.query("users").paginate({ cursor: cursor ?? null, numItems: PAGE });
    for (const user of page.page) {
      const { owner, row, state } = await stateOf(ctx, user);
      const kind = reminderDue(state, now);
      if (!kind || !user.email) continue;
      const token = row?.token ?? newToken();
      // Written down before it is sent: a crash in between means one email too few, never two.
      const sent = [...(row?.sent ?? []), { kind, at: now }];
      if (row) await ctx.db.patch(row._id, { sent });
      else await ctx.db.insert("reminders", { userId: owner, token, off: false, sent });
      await ctx.scheduler.runAfter(0, internal.reminders.send, { userId: owner, to: user.email, name: user.name, kind, token, at: now, why: whyDue(state, kind, now) });
    }
    if (!page.isDone) await ctx.scheduler.runAfter(1000, internal.reminders.run, { cursor: page.continueCursor });
    return null;
  },
});

export const send = internalAction({
  args: { userId: v.string(), to: v.string(), name: v.optional(v.string()), kind: v.string(), token: v.string(), at: v.number(), why: v.string() },
  handler: async (ctx, { userId, to, name, kind, token, at, why }): Promise<null> => {
    if (!isOn() || !isReminder(kind)) return null;
    const mail = reminderText(kind, name, { site: site(), stop: `${site()}/reminders?t=${token}`, address: address() });
    const ok = await sendMail(ctx, {
      to, ...mail,
      headers: { "List-Unsubscribe": `<${site()}/api/reminders/stop?t=${token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }, { kind, why, userId });
    await ctx.runMutation(internal.reminders.ended, { userId, kind, at, ok });
    return null;
  },
});

/** On the account's timeline if it went out; taken off the list if it did not, so tomorrow tries again. */
export const ended = internalMutation({
  args: { userId: v.string(), kind: v.string(), at: v.number(), ok: v.boolean() },
  handler: async (ctx, { userId, kind, at, ok }) => {
    const row = await rowOf(ctx, userId);
    if (!row) return null;
    if (ok) await ctx.db.insert("accountEvents", { userId, at: Date.now(), event: "email_sent", detail: kind });
    else await ctx.db.patch(row._id, { sent: row.sent.filter((s) => !(s.kind === kind && s.at === at)) });
    return null;
  },
});

/** The link in the email. Whoever holds it can only switch these emails off, and learns nothing. */
export const stop = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!TOKEN.test(token)) return null;
    const row = await ctx.db.query("reminders").withIndex("by_token", (q) => q.eq("token", token)).unique();
    if (row && !row.off) await ctx.db.patch(row._id, { off: true });
    return null;
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const id = await getAuthUserId(ctx);
    if (!id) return null;
    const keys = await ownerKeysFor(ctx, id);
    return { on: !(await rowOf(ctx, keys[keys.length - 1]))?.off };
  },
});

export const setMine = mutation({
  args: { on: v.boolean() },
  handler: async (ctx, { on }) => {
    const id = await getAuthUserId(ctx);
    if (!id) return null;
    const keys = await ownerKeysFor(ctx, id), userId = keys[keys.length - 1];
    const row = await rowOf(ctx, userId);
    if (row) await ctx.db.patch(row._id, { off: !on });
    else await ctx.db.insert("reminders", { userId, token: newToken(), off: !on, sent: [] });
    return null;
  },
});

/** For /admin: who would get one today, what went out, and who came back after. */
export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const now = Date.now();
    const users = await ctx.db.query("users").order("desc").take(ADMIN_LIMIT);
    const people = await Promise.all(users.map((u) => stateOf(ctx, u)));
    const next: { id: string; kind: Reminder; why: string; lastSeenAt: number }[] = [];
    const sent: { id: string; kind: string; at: number; cameBackAt: number | null }[] = [];
    for (const { owner, state } of people) {
      const kind = reminderDue(state, now);
      if (kind) next.push({ id: owner, kind, why: whyDue(state, kind, now), lastSeenAt: state.lastSeenAt });
      for (const s of state.sent) sent.push({ id: owner, ...s, cameBackAt: state.lastSeenAt > s.at ? state.lastSeenAt : null });
    }
    return { on: process.env.REMINDER_EMAILS === "on", hasAddress: !!address(), off: people.filter((p) => p.state.off).length, next, sent: sent.sort((a, b) => b.at - a.at) };
  },
});
