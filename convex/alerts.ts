/**
 * Emails JobKompass sends on its own: alerts to the people on ADMIN_USER_IDS, and one welcome
 * to each new account. Words are in convex/alertText.ts.
 *
 * Every kind has a limit per window (mailGuards), so an outage or a run of fake sign-ups
 * cannot turn into hundreds of emails. The welcome stays off until WELCOME_EMAIL=on.
 */
import { v } from "convex/values";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { parseAdminIds } from "./adminAuth";
import { aiDownText, creditText, isKeyProblem, lowCredit, newAccountText, stepFailedText, welcomeText, type Mail } from "./alertText";
import { ownerKeysFor } from "./documentUsage";
import { describe, type AccountEvent } from "./accountEventsModel";
import { isEmailKind, type EmailAbout } from "./emailLogModel";
import { sendMail } from "./mail";

const HOUR = 3_600_000;
const LIMITS = {
  joined: { max: 20, windowMs: HOUR },
  welcome: { max: 60, windowMs: HOUR },
  step: { max: 1, windowMs: HOUR },
  ai: { max: 1, windowMs: 3 * HOUR },
  credit: { max: 1, windowMs: 24 * HOUR },
} as const;
/** Failed calls in half an hour before it counts as an outage. One bad answer is normal. */
const OUTAGE_CALLS = 4;

async function may(ctx: MutationCtx, group: keyof typeof LIMITS, name = ""): Promise<boolean> {
  const kind = name ? `${group}:${name}` : group, { max, windowMs } = LIMITS[group], now = Date.now();
  const row = await ctx.db.query("mailGuards").withIndex("by_kind", (q) => q.eq("kind", kind)).unique();
  if (!row) { await ctx.db.insert("mailGuards", { kind, windowStart: now, sent: 1 }); return true; }
  if (now - row.windowStart >= windowMs) { await ctx.db.patch(row._id, { windowStart: now, sent: 1 }); return true; }
  if (row.sent >= max) return false;
  await ctx.db.patch(row._id, { sent: row.sent + 1 });
  return true;
}

const site = () => (process.env.SITE_URL || "https://www.myjobkompass.com").replace(/\/$/, "");
const personLink = (userId: string) => `${site()}/admin?view=people&person=${encodeURIComponent(userId)}`;

async function tellAdmins(ctx: MutationCtx, mail: Mail, about: EmailAbout): Promise<void> {
  for (const raw of parseAdminIds(process.env.ADMIN_USER_IDS)) {
    const id = ctx.db.normalizeId("users", raw);
    const to = id ? ((await ctx.db.get(id)) as { email?: string } | null)?.email : undefined;
    if (to) await ctx.scheduler.runAfter(0, internal.alerts.send, { to, ...mail, about });
  }
}

async function personOf(ctx: MutationCtx, rawId: string) {
  const id = ctx.db.normalizeId("users", rawId);
  return id ? ((await ctx.db.get(id)) as { _id: Id<"users">; name?: string; email?: string } | null) : null;
}

export async function newAccount(ctx: MutationCtx, rawId: string): Promise<void> {
  const user = await personOf(ctx, rawId);
  if (!user) return;
  const keys = await ownerKeysFor(ctx, rawId);
  if (await may(ctx, "joined")) await tellAdmins(ctx, newAccountText(user.name, personLink(keys[keys.length - 1])), { kind: "alert_joined", why: "Someone made an account.", aboutId: keys[keys.length - 1] });
  if (process.env.WELCOME_EMAIL === "on" && user.email && (await may(ctx, "welcome"))) {
    await ctx.scheduler.runAfter(0, internal.alerts.send, { to: user.email, ...welcomeText(user.name, site()), about: { kind: "welcome", why: "They just made an account.", userId: keys[keys.length - 1] } });
  }
}

export async function stepFailed(ctx: MutationCtx, row: AccountEvent & { userId: string }): Promise<void> {
  if (!(await may(ctx, "step", row.event))) return;
  await tellAdmins(ctx, stepFailedText(row, (await personOf(ctx, row.userId))?.name, personLink(row.userId)), { kind: "alert_step", why: `${describe(row).text}.`, aboutId: row.userId });
}

/** A call to a model failed. A refused key or no credit is an outage at once; the rest needs a few. */
export async function aiCallFailed(ctx: MutationCtx, call: { at: number; httpStatus?: number }): Promise<void> {
  const refused = isKeyProblem(call.httpStatus);
  if (!refused) {
    const recent = await ctx.db.query("aiUsage").withIndex("by_at", (q) => q.gte("at", call.at - HOUR / 2)).order("desc").take(200);
    if (recent.filter((r) => r.status !== "ok").length < OUTAGE_CALLS) return;
  }
  if (await may(ctx, "ai", refused ? "key" : "errors")) await tellAdmins(ctx, aiDownText(refused, `${site()}/admin?view=${refused ? "keys" : "calls"}`), { kind: "alert_ai", why: refused ? "OpenRouter refused a request." : "Several AI calls failed within half an hour." });
}

export const creditReading = internalMutation({
  args: { limitRemainingUsd: v.optional(v.number()), creditLeftUsd: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const low = lowCredit(args);
    // Running out is worth a second email even if "getting low" went out this morning.
    if (low && (await may(ctx, "credit", low.left <= 0 ? "out" : "low"))) await tellAdmins(ctx, creditText(low, `${site()}/admin?view=keys`), { kind: "alert_credit", why: low.left <= 0 ? "The AI credit ran out." : "Less than $5 of AI credit is left." });
    return null;
  },
});

export const send = internalAction({
  args: { to: v.string(), subject: v.string(), text: v.string(), from: v.optional(v.string()), replyTo: v.optional(v.string()), about: v.object({ kind: v.string(), why: v.string(), userId: v.optional(v.string()), aboutId: v.optional(v.string()) }) },
  handler: async (ctx, { about, ...mail }): Promise<null> => {
    if (isEmailKind(about.kind)) await sendMail(ctx, mail, { ...about, kind: about.kind });
    return null;
  },
});
