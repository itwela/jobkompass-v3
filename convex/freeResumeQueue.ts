import { v } from "convex/values";
import { assertServerSecret } from "./serverSecret";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { consumeOrFailOpen } from "./rateLimit";
import {
  FREE_RESUME_QUEUE,
  isQueueTicket,
  sanitizeAnonymousKey,
  type ConsumeResult,
  type FreeResumeAdmission,
  type QueueStatus,
} from "./rateLimitConfig";

/**
 * The free resume generator's line.
 *
 * When an IP hash has spent its `freeResume` window, the request joins the line
 * instead of failing. A scheduled `reserve` runs when that window ends, spends
 * one slot of the new window on the entry's behalf, and marks it ready. The
 * browser, which kept the resume the whole time, sends the request again with
 * its ticket, and `admit` lets it through by claiming the ready entry.
 *
 * Rows hold the IP hash, a random ticket, a status and times. Nothing else.
 * See docs/rate-limiting.md.
 */

type Entry = Doc<"freeResumeQueue">;
type Consume = (ctx: MutationCtx, key: string) => Promise<ConsumeResult>;

/** Test seams. Production uses the clock and the real limiter. */
export type QueueDeps = { now?: number; consume?: Consume };

const UNKNOWN_KEY = "ip:unknown";
const ACTIVE = ["waiting", "ready"] as const satisfies readonly QueueStatus[];
const FINISHED = ["claimed", "expired", "cancelled"] as const satisfies readonly QueueStatus[];
const SWEEP_BATCH = 100;

const consumeFreeResume: Consume = (ctx, key) => consumeOrFailOpen(ctx, "freeResume", key);

function newTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function findByTicket(ctx: QueryCtx, ticket: string): Promise<Entry | null> {
  if (!isQueueTicket(ticket)) return null;
  return await ctx.db
    .query("freeResumeQueue")
    .withIndex("by_ticket", (q) => q.eq("ticket", ticket))
    .first();
}

/** Expires a waiting or ready entry whose deadline has passed. Returns the entry as it now stands. */
async function settle(ctx: MutationCtx, entry: Entry, now: number): Promise<Entry> {
  const active = entry.status === "waiting" || entry.status === "ready";
  if (!active || entry.expiresAt > now) return entry;
  await ctx.db.patch(entry._id, { status: "expired", updatedAt: now });
  return { ...entry, status: "expired", updatedAt: now };
}

/** Waiting and ready-but-unclaimed entries for one IP hash. Stale ones are expired on the way. */
async function liveEntries(ctx: MutationCtx, key: string, now: number): Promise<Entry[]> {
  const live: Entry[] = [];
  for (const status of ACTIVE) {
    const rows = await ctx.db
      .query("freeResumeQueue")
      .withIndex("by_key_and_status", (q) => q.eq("key", key).eq("status", status))
      .take(FREE_RESUME_QUEUE.maxActivePerKey + 10);
    for (const row of rows) {
      const entry = await settle(ctx, row, now);
      if (entry.status === status) live.push(entry);
    }
  }
  return live;
}

/**
 * One free generator request. With a ticket for a ready entry on the same IP
 * hash, claims it and allows the request without spending another slot. Without
 * one, spends a slot; when there is none, joins the line, at most
 * `maxActivePerKey` entries per IP hash. Reads and writes happen in one Convex
 * transaction, so two requests cannot both take the last place in line.
 */
export async function admitRequest(
  ctx: MutationCtx,
  args: { anonymousKey: string; ticket?: string },
  deps: QueueDeps = {},
): Promise<FreeResumeAdmission> {
  const now = deps.now ?? Date.now();
  const consume = deps.consume ?? consumeFreeResume;
  const key = sanitizeAnonymousKey(args.anonymousKey);

  if (args.ticket !== undefined) {
    const found = await findByTicket(ctx, args.ticket);
    // A ticket only counts on the IP hash that joined. Anything else is a fresh request.
    if (found && found.key === key) {
      const entry = await settle(ctx, found, now);
      if (entry.status === "ready") {
        await ctx.db.patch(entry._id, { status: "claimed", updatedAt: now });
        return { outcome: "allowed", claimed: true };
      }
      if (entry.status === "waiting") {
        return {
          outcome: "queued",
          ticket: entry.ticket,
          readyAt: entry.readyAt,
          expiresAt: entry.expiresAt,
          reattached: true,
        };
      }
      if (entry.status === "claimed") return { outcome: "ticketUsed" };
      // Expired or cancelled: fall through and treat it as a new request.
    }
  }

  const result = await consume(ctx, key);
  if (result.ok) return result.failOpen ? { outcome: "allowed", failOpen: true } : { outcome: "allowed" };

  const wait = Math.max(1, Math.ceil(result.retryAfter));
  // `ip:unknown` is shared by every caller without a proxy header, so one place
  // in line would block all of them. A wait longer than the line holds anyone is
  // a config change the line was not sized for. Both keep the plain 429.
  if (key === UNKNOWN_KEY || wait >= FREE_RESUME_QUEUE.maxWaitMs) {
    return { outcome: "limited", retryAfter: result.retryAfter };
  }

  const live = await liveEntries(ctx, key, now);
  if (live.length >= FREE_RESUME_QUEUE.maxActivePerKey) {
    return { outcome: "alreadyQueued", readyAt: Math.min(...live.map((e) => e.readyAt)) };
  }

  const ticket = newTicket();
  const readyAt = now + wait;
  const expiresAt = now + FREE_RESUME_QUEUE.maxWaitMs;
  const id = await ctx.db.insert("freeResumeQueue", {
    key,
    ticket,
    status: "waiting",
    createdAt: now,
    updatedAt: now,
    readyAt,
    expiresAt,
    attempts: 0,
  });
  await ctx.scheduler.runAt(readyAt, internal.freeResumeQueue.reserve, { id });
  return { outcome: "queued", ticket, readyAt, expiresAt };
}

/**
 * Runs at the entry's readyAt. Spends one slot of the new window for it and marks
 * it ready, with `claimGraceMs` to be claimed. If the slot is already gone (say
 * another tab spent the window), tries again when the limiter says it frees up.
 * Returns the entry's status afterwards, or null when there is no entry.
 */
export async function reserveSpot(
  ctx: MutationCtx,
  id: Id<"freeResumeQueue">,
  deps: QueueDeps = {},
): Promise<QueueStatus | null> {
  const entry = await ctx.db.get(id);
  if (!entry) return null;
  if (entry.status !== "waiting") return entry.status;
  const now = deps.now ?? Date.now();
  const consume = deps.consume ?? consumeFreeResume;

  if (now >= entry.expiresAt) {
    await ctx.db.patch(id, { status: "expired", updatedAt: now });
    return "expired";
  }

  const result = await consume(ctx, entry.key);
  if (result.ok) {
    const expiresAt = now + FREE_RESUME_QUEUE.claimGraceMs;
    await ctx.db.patch(id, { status: "ready", readyAt: now, expiresAt, updatedAt: now });
    await ctx.scheduler.runAt(expiresAt, internal.freeResumeQueue.expire, { id });
    return "ready";
  }

  const nextAt = now + Math.max(FREE_RESUME_QUEUE.minRetryMs, Math.ceil(result.retryAfter));
  if (nextAt >= entry.expiresAt) {
    await ctx.db.patch(id, { status: "expired", updatedAt: now });
    return "expired";
  }
  await ctx.db.patch(id, { readyAt: nextAt, attempts: (entry.attempts ?? 0) + 1, updatedAt: now });
  await ctx.scheduler.runAt(nextAt, internal.freeResumeQueue.reserve, { id });
  return "waiting";
}

/**
 * Runs when a ready entry's claim window ends. An unclaimed spot expires and its
 * slot stays spent: the window refills on its own schedule.
 */
export async function expireSpot(
  ctx: MutationCtx,
  id: Id<"freeResumeQueue">,
  now = Date.now(),
): Promise<QueueStatus | null> {
  const entry = await ctx.db.get(id);
  if (!entry) return null;
  return (await settle(ctx, entry, now)).status;
}

/** Leaves the line. A ready spot that is cancelled stays spent. */
export async function cancelTicket(ctx: MutationCtx, ticket: string, now = Date.now()): Promise<boolean> {
  const found = await findByTicket(ctx, ticket);
  if (!found) return false;
  const entry = await settle(ctx, found, now);
  if (entry.status !== "waiting" && entry.status !== "ready") return false;
  await ctx.db.patch(entry._id, { status: "cancelled", updatedAt: now });
  return true;
}

/** The only fields the browser sees: no key, no ids. */
export async function ticketStatus(
  ctx: QueryCtx,
  ticket: string,
): Promise<{ status: QueueStatus; readyAt: number; expiresAt: number } | null> {
  const entry = await findByTicket(ctx, ticket);
  if (!entry) return null;
  return { status: entry.status, readyAt: entry.readyAt, expiresAt: entry.expiresAt };
}

/**
 * Hourly safety net and cleanup. Expires live entries past their deadline (if a
 * scheduled run was missed) and deletes finished rows after `keepFinishedMs`, so
 * IP hashes are not kept longer than the line needs them.
 */
export async function sweepQueue(
  ctx: MutationCtx,
  now = Date.now(),
): Promise<{ expired: number; deleted: number }> {
  let expired = 0;
  let deleted = 0;
  for (const status of ACTIVE) {
    const rows = await ctx.db
      .query("freeResumeQueue")
      .withIndex("by_status_and_expires", (q) => q.eq("status", status).lte("expiresAt", now))
      .take(SWEEP_BATCH);
    for (const row of rows) {
      await ctx.db.patch(row._id, { status: "expired", updatedAt: now });
      expired += 1;
    }
  }
  const cutoff = now - FREE_RESUME_QUEUE.keepFinishedMs;
  for (const status of FINISHED) {
    const rows = await ctx.db
      .query("freeResumeQueue")
      .withIndex("by_status_and_updated", (q) => q.eq("status", status).lt("updatedAt", cutoff))
      .take(SWEEP_BATCH);
    for (const row of rows) {
      await ctx.db.delete(row._id);
      deleted += 1;
    }
  }
  return { expired, deleted };
}

/**
 * Called by the Next free generator route with the IP hash it minted. Like
 * `rateLimits.consume`, a key that is not `ip:<32 hex>` shares `ip:unknown`,
 * which is never queued.
 */
export const admit = mutation({
  // Server-only: a browser calling this directly could fill or drain other visitors' slots.
  args: { anonymousKey: v.string(), ticket: v.optional(v.string()), serverSecret: v.string() },
  handler: (ctx, { serverSecret, ...args }): Promise<FreeResumeAdmission> => {
    assertServerSecret(serverSecret);
    return admitRequest(ctx, args);
  },
});

/** Status for one ticket, for the browser's countdown. Unknown tickets return null. */
export const status = query({
  args: { ticket: v.string() },
  handler: (ctx, { ticket }) => ticketStatus(ctx, ticket),
});

/** "Leave the line". The ticket is the only handle, and only its holder has it. */
export const cancel = mutation({
  args: { ticket: v.string() },
  handler: async (ctx, { ticket }): Promise<{ cancelled: boolean }> => ({
    cancelled: await cancelTicket(ctx, ticket),
  }),
});

export const reserve = internalMutation({
  args: { id: v.id("freeResumeQueue") },
  handler: async (ctx, { id }): Promise<null> => {
    await reserveSpot(ctx, id);
    return null;
  },
});

export const expire = internalMutation({
  args: { id: v.id("freeResumeQueue") },
  handler: async (ctx, { id }): Promise<null> => {
    await expireSpot(ctx, id);
    return null;
  },
});

export const sweep = internalMutation({
  args: {},
  handler: (ctx): Promise<{ expired: number; deleted: number }> => sweepQueue(ctx),
});
