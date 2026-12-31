/**
 * Everything /admin reads and the little it writes. Each function checks requireAdmin first
 * (convex/adminAuth.ts; convex/admin.test.ts fails if one is added without it).
 */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { adminUser, requireAdmin } from "./adminAuth";
import { ownerKeysFor } from "./documentUsage";
import { effectivePlanId } from "./plans";
import { progressOf, type AccountEvent } from "./accountEventsModel";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// Under the 8,192 items Convex allows in one answer. /admin asks one calendar month at a time.
const DAILY_LIMIT = 8000;
const PEOPLE_LIMIT = 5000;
const FIRST_STEPS_LIMIT = 200;
const EMAIL_LIMIT = 1000;

/** Null for anyone who is not an admin, so the page can answer "not found". */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await adminUser(ctx);
    return user ? { id: String(user._id), name: (user as any).name ?? null } : null;
  },
});

/** The first day with a recorded call, or null. */
export const trackingSince = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return (await ctx.db.query("aiUsageDaily").withIndex("by_day_sig").first())?.day ?? null;
  },
});

/** Daily totals between two days, inclusive. */
export const usage = query({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, { from, to }) => {
    await requireAdmin(ctx);
    if (!DAY.test(from) || !DAY.test(to)) throw new ConvexError("Bad date");
    const rows = await ctx.db.query("aiUsageDaily").withIndex("by_day_sig", (q) => q.gte("day", from).lt("day", `${to}~`)).order("desc").take(DAILY_LIMIT);
    return {
      rows: rows.map(({ _id, _creationTime, sig, ...r }) => r),
      truncated: rows.length === DAILY_LIMIT,
    };
  },
});

/** Everyone with an account: who they are and the plan they are on. */
export const people = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [users, subs] = await Promise.all([
      ctx.db.query("users").order("desc").take(PEOPLE_LIMIT),
      ctx.db.query("subscriptions").take(PEOPLE_LIMIT),
    ]);
    const subOf = new Map(subs.map((s) => [s.userId, s]));
    return {
      truncated: users.length === PEOPLE_LIMIT,
      rows: users.map((u: any) => {
        const id = String(u.convex_user_id || u._id);
        const sub = subOf.get(id) ?? subOf.get(String(u._id));
        return {
          id,
          name: (u.name as string) ?? null,
          email: (u.email as string) ?? null,
          joinedAt: u._creationTime as number,
          lastSignInAt: (u.lastSignInAt as number) ?? null,
          plan: effectivePlanId(sub) as string,
          status: sub?.status ?? null,
          customerId: sub?.stripeCustomerId || null,
        };
      }),
    };
  },
});

/** What got made between two times: AI documents and free generator resumes. */
export const output = query({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, { from, to }) => {
    await requireAdmin(ctx);
    const [docs, free] = await Promise.all([
      ctx.db.query("documentUsage").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lt("_creationTime", to)).take(8000),
      ctx.db.query("freeResumeGenerations").withIndex("by_created_at", (q) => q.gte("createdAt", from).lt("createdAt", to)).take(8000),
    ]);
    return {
      // Carry-over rows are old documents written down later, and a hold is not a document yet.
      documents: docs.filter((d) => d.kind !== "carryover" && d.pendingUntil === undefined).map((d) => ({ at: d.at, kind: d.kind, userId: d.userId })),
      free: free.map((f) => ({ at: f.createdAt })),
      truncated: docs.length === 8000 || free.length === 8000,
    };
  },
});

const eventOf = ({ at, event, detail, outcome, reason, ms }: AccountEvent): AccountEvent => ({ at, event, detail, outcome, reason, ms });

/**
 * Where each person who joined between two times has got to, and sign-ups that failed.
 * `stage` is null for accounts older than the activity log: their steps were never recorded.
 */
export const firstSteps = query({
  args: { from: v.number(), to: v.number(), fromDay: v.string(), toDay: v.string() },
  handler: async (ctx, { from, to, fromDay, toDay }) => {
    await requireAdmin(ctx);
    if (!DAY.test(fromDay) || !DAY.test(toDay)) throw new ConvexError("Bad date");
    const [users, problems, first] = await Promise.all([
      ctx.db.query("users").withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lt("_creationTime", to)).order("desc").take(FIRST_STEPS_LIMIT),
      ctx.db.query("signupProblems").withIndex("by_day_reason", (q) => q.gte("day", fromDay).lte("day", toDay)).take(2000),
      ctx.db.query("accountEvents").withIndex("by_at").first(),
    ]);
    const rows = await Promise.all(users.map(async (u: any) => {
      const id = String(u.convex_user_id || u._id);
      // The first day tells where they stopped; the newest rows tell what they did last.
      const own = (order: "asc" | "desc", n: number) => ctx.db.query("accountEvents").withIndex("by_user_at", (q) => q.eq("userId", id)).order(order).take(n);
      const [early, late] = await Promise.all([own("asc", 40), own("desc", 20)]);
      const seen = new Map([...early, ...late].map((e) => [String(e._id), e]));
      return { id, joinedAt: u._creationTime as number, ...(seen.size ? progressOf([...seen.values()]) : { stage: null, skippedAt: null, problem: null, lastAt: 0 }) };
    }));
    const failed: Record<string, number> = {};
    for (const p of problems) failed[p.reason] = (failed[p.reason] ?? 0) + p.count;
    return { rows, failed, since: first?.at ?? null, truncated: users.length === FIRST_STEPS_LIMIT };
  },
});

const callFilters = {
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  userId: v.optional(v.array(v.string())),
  clientKeyId: v.optional(v.array(v.string())),
  surface: v.optional(v.array(v.string())),
  trigger: v.optional(v.array(v.string())),
  step: v.optional(v.array(v.string())),
  model: v.optional(v.array(v.string())),
  plan: v.optional(v.array(v.string())),
  keyFp: v.optional(v.array(v.string())),
  outcome: v.optional(v.union(v.literal("ok"), v.literal("failed"), v.literal("wasted"))),
};

/** Single calls, newest first. */
export const calls = query({
  args: { ...callFilters, paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const from = args.from ?? 0;
    const to = args.to ?? Number.MAX_SAFE_INTEGER;
    // One person or one key has its own index; anything else reads by time and filters.
    const one = (list?: string[]) => (list?.length === 1 ? list[0] : undefined);
    const user = one(args.userId);
    const key = one(args.clientKeyId);
    const base = user !== undefined
      ? ctx.db.query("aiUsage").withIndex("by_user_at", (q) => q.eq("userId", user || undefined).gte("at", from).lt("at", to))
      : key !== undefined
        ? ctx.db.query("aiUsage").withIndex("by_client_key_at", (q) => q.eq("clientKeyId", key || undefined).gte("at", from).lt("at", to))
        : ctx.db.query("aiUsage").withIndex("by_at", (q) => q.gte("at", from).lt("at", to));
    return await base
      .order("desc")
      .filter((q) => {
        const all = [];
        for (const f of ["userId", "clientKeyId", "surface", "trigger", "step", "model", "plan", "keyFp"] as const) {
          // "" is the value for "none": a visitor, or a call made without a customer key.
          if (args[f]?.length) all.push(q.or(...args[f].map((x) => q.eq(q.field(f), x || undefined))));
        }
        if (args.outcome === "ok") all.push(q.eq(q.field("status"), "ok"), q.eq(q.field("rejected"), undefined));
        if (args.outcome === "failed") all.push(q.neq(q.field("status"), "ok"));
        if (args.outcome === "wasted") all.push(q.neq(q.field("rejected"), undefined));
        return q.and(...all);
      })
      .paginate(args.paginationOpts);
  },
});

/** Emails that went out (or failed to) between two times, newest first. The words are read one at a time (`email`). */
export const emails = query({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, { from, to }) => {
    await requireAdmin(ctx);
    const [rows, first] = await Promise.all([
      ctx.db.query("emailLog").withIndex("by_at", (q) => q.gte("at", from).lt("at", to)).order("desc").take(EMAIL_LIMIT),
      ctx.db.query("emailLog").withIndex("by_at").first(),
    ]);
    return {
      rows: rows.map(({ text, _creationTime, providerId, httpStatus, ...r }) => r),
      truncated: rows.length === EMAIL_LIMIT,
      since: first?.at ?? null,
      welcomeOn: process.env.WELCOME_EMAIL === "on",
      reportsBack: !!process.env.RESEND_WEBHOOK_SECRET,
    };
  },
});

/** One email with its words. */
export const email = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const row = ctx.db.normalizeId("emailLog", id);
    return row ? await ctx.db.get(row) : null;
  },
});

/** Every call one action caused, in order. `id` is a call, run or OpenRouter generation id. */
export const run = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const one =
      (await ctx.db.query("aiUsage").withIndex("by_run", (q) => q.eq("runId", id)).first()) ??
      (await ctx.db.query("aiUsage").withIndex("by_call", (q) => q.eq("callId", id)).first()) ??
      (await ctx.db.query("aiUsage").withIndex("by_generation", (q) => q.eq("generationId", id)).first());
    if (!one) return null;
    const rows = await ctx.db.query("aiUsage").withIndex("by_run", (q) => q.eq("runId", one.runId)).take(300);
    return rows.sort((a, b) => a.seq - b.seq);
  },
});

/** Customer-made keys (CLI and extension). Names and dates only: hashes never leave Convex. */
export const customerKeys = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [cli, ext] = await Promise.all([ctx.db.query("agentApiKeys").order("desc").take(1000), ctx.db.query("extensionApiKeys").order("desc").take(1000)]);
    return [
      ...cli.map((k) => ({ id: String(k._id), kind: "cli" as const, userId: k.userId, name: k.name, agent: k.agentName ?? null, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null, active: k.revokedAt === undefined })),
      ...ext.map((k) => ({ id: String(k._id), kind: "extension" as const, userId: k.userId, name: "Chrome extension", agent: null, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null, active: k.isActive })),
    ];
  },
});

/** What OpenRouter says our keys spent per day, and the names given to them. */
export const providerKeys = query({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, { from, to }) => {
    await requireAdmin(ctx);
    const [snapshots, names] = await Promise.all([
      ctx.db.query("aiKeySnapshots").withIndex("by_day", (q) => q.gte("day", from).lte("day", to)).take(2000),
      ctx.db.query("adminKeyNames").take(200),
    ]);
    return {
      snapshots: snapshots.map(({ _id, _creationTime, ...s }) => s),
      names: Object.fromEntries(names.map((n) => [n.keyFp, n.name])) as Record<string, string>,
    };
  },
});

export const nameKey = mutation({
  args: { keyFp: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const name = args.name.trim().slice(0, 60);
    if (!/^[0-9a-f]{12}$/.test(args.keyFp)) throw new ConvexError("Unknown key");
    // A pasted key must never be saved as a name.
    if (/sk-[a-z0-9-]{8,}/i.test(name)) throw new ConvexError("That looks like a key. Give it a name instead.");
    const row = await ctx.db.query("adminKeyNames").withIndex("by_key", (q) => q.eq("keyFp", args.keyFp)).unique();
    if (!name) { if (row) await ctx.db.delete(row._id); return null; }
    if (row) await ctx.db.patch(row._id, { name, updatedAt: Date.now() });
    else await ctx.db.insert("adminKeyNames", { keyFp: args.keyFp, name, updatedAt: Date.now() });
    return null;
  },
});

export const costs = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("adminCosts").take(500);
  },
});

export const saveCost = mutation({
  args: {
    id: v.optional(v.id("adminCosts")),
    name: v.string(),
    amountUsd: v.number(),
    cadence: v.union(v.literal("month"), v.literal("year"), v.literal("once")),
    startDay: v.string(),
    endDay: v.optional(v.string()),
  },
  handler: async (ctx, { id, ...args }) => {
    await requireAdmin(ctx);
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new ConvexError("Give the cost a name.");
    if (!Number.isFinite(args.amountUsd) || args.amountUsd <= 0 || args.amountUsd > 1_000_000) throw new ConvexError("Enter an amount above $0.");
    if (!DAY.test(args.startDay) || (args.endDay && !DAY.test(args.endDay))) throw new ConvexError("Pick a date.");
    if (args.endDay && args.endDay < args.startDay) throw new ConvexError("The end date is before the start date.");
    const row = { name, amountUsd: args.amountUsd, cadence: args.cadence, startDay: args.startDay, endDay: args.cadence === "once" ? undefined : args.endDay, updatedAt: Date.now() };
    if (id) await ctx.db.replace(id, row);
    else await ctx.db.insert("adminCosts", row);
    return null;
  },
});

export const removeCost = mutation({
  args: { id: v.id("adminCosts") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    await ctx.db.delete(id);
    return null;
  },
});

async function rowsOf(ctx: QueryCtx, table: "agentApiKeys" | "extensionApiKeys", keys: string[]) {
  const all = await Promise.all(keys.map((k) => ctx.db.query(table).withIndex("by_user", (q) => q.eq("userId", k)).take(100)));
  return all.flat().length;
}

/** One person: what they did, lifetime use by day, documents, keys. Never their resumes, jobs or chats. */
export const person = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const user = ctx.db.normalizeId("users", id);
    const row = user ? await ctx.db.get(user) : null;
    if (!row) return null;
    const keys = await ownerKeysFor(ctx, id);
    const daily = (await Promise.all(keys.map((k) => ctx.db.query("aiUsageDaily").withIndex("by_user_day", (q) => q.eq("userId", k)).order("desc").take(3000)))).flat();
    const docs = (await Promise.all(keys.map((k) => ctx.db.query("documentUsage").withIndex("by_user_at", (q) => q.eq("userId", k)).take(3000)))).flat();
    // Newest first. AI use joins the log so the list reads as one day, whatever wrote it.
    const events = (await Promise.all(keys.map((k) => ctx.db.query("accountEvents").withIndex("by_user_at", (q) => q.eq("userId", k)).order("desc").take(300)))).flat();
    const mail = (await Promise.all(keys.map((k) => ctx.db.query("emailLog").withIndex("by_user_at", (q) => q.eq("userId", k)).order("desc").take(50)))).flat();
    const aiCalls = (await Promise.all(keys.map((k) => ctx.db.query("aiUsage").withIndex("by_user_at", (q) => q.eq("userId", k)).order("desc").take(300)))).flat();
    return {
      events: events.map(eventOf),
      emails: mail.sort((a, b) => b.at - a.at).map((m) => ({ id: String(m._id), at: m.at, kind: m.kind, why: m.why, ok: m.ok, delivery: m.delivery })),
      aiCalls: aiCalls.map((c) => ({ at: c.at, runId: c.runId, trigger: c.trigger, surface: c.surface, status: c.status })),
      daily: daily.map(({ _id, _creationTime, sig, ...r }) => r),
      documents: docs.filter((d) => d.pendingUntil === undefined).length,
      cliKeys: await rowsOf(ctx, "agentApiKeys", keys),
      extensionKeys: await rowsOf(ctx, "extensionApiKeys", keys),
    };
  },
});
