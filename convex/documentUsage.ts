/**
 * The monthly AI document quota, enforced on the server.
 *
 * Counting: convex/documentCount.ts effectiveDocumentsUsed (the append-only ledger in the
 * `documentUsage` table, or the rows that still exist, whichever is larger, plus
 * reservations in flight).
 *
 * Enforcement has two parts:
 * - reserve: before the expensive AI/PDF work, a mutation checks the limit and inserts a
 *   pending ledger row in the same transaction, so N parallel requests cannot all pass a
 *   check that only one of them fits under.
 * - charge: the mutation that saves the generated document confirms that reservation, or,
 *   when there is none (or it expired or vanished), checks the limit again and refuses
 *   over it. Either way the save and its ledger row commit together.
 *
 * Releasing a reservation (the work failed) removes only a pending row; a confirmed row is
 * never removed, not even when the document is deleted.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { effectivePlanId, planLimits } from "./plans";
import {
  DOCUMENT_LIMIT_CODE,
  documentsUsedSince,
  effectiveDocumentsUsed,
  hasFreeAnswersUpdate,
  ledgerCounts,
  MAX_RERUN_STAMPS,
  monthStartOf,
  qualifiesForFreeAnswersUpdate,
  RESERVATION_MS,
} from "./documentCount";

type Ctx = QueryCtx | MutationCtx;
export type CountedKind = "resume" | "coverLetter" | "rerun";

/** Upper bound on carry-over rows written in one go (the largest plan allows 180 a month). */
const MAX_CARRYOVER = 250;

/**
 * Every id a person's rows may be stored under: the auth user id and the `convex_user_id`
 * copy on the user row (convex/accountTables.ts ownerKeys).
 */
export async function ownerKeysFor(ctx: Ctx, userId: string): Promise<string[]> {
  const keys = [userId];
  const id = ctx.db.normalizeId("users", userId);
  const user = id ? await ctx.db.get(id) : null;
  const copy = (user as { convex_user_id?: string } | null)?.convex_user_id;
  if (typeof copy === "string" && copy && copy !== userId) keys.push(copy);
  return keys;
}

/** The plan's monthly AI documents (convex/plans.ts). Looks the subscription up under every owner key. */
export async function documentLimitFor(ctx: Ctx, keys: string[]): Promise<{ limit: number; planId: string }> {
  let subscription: Doc<"subscriptions"> | null = null;
  // convex_user_id first, as convex/usage.ts always did, then the auth id.
  for (const key of [...keys].reverse()) {
    subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", key))
      .first();
    if (subscription) break;
  }
  return { limit: planLimits(subscription).documentsPerMonth, planId: effectivePlanId(subscription) };
}

export type UsageSnapshot = {
  used: number;
  live: number;
  confirmed: number;
  pending: number;
  monthStart: number;
  ledger: Doc<"documentUsage">[];
};

/** Documents used this month across every owner key. */
export async function documentUsageFor(ctx: Ctx, keys: string[], now: number): Promise<UsageSnapshot> {
  const monthStart = monthStartOf(now);
  const resumes: Doc<"resumes">[] = [];
  const letters: Doc<"coverLetters">[] = [];
  const ledger: Doc<"documentUsage">[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    for (const r of await ctx.db.query("resumes").withIndex("by_user", (q) => q.eq("userId", key)).collect()) {
      if (!seen.has(r._id)) (seen.add(r._id), resumes.push(r));
    }
    for (const c of await ctx.db.query("coverLetters").withIndex("by_user", (q) => q.eq("userId", key)).collect()) {
      if (!seen.has(c._id)) (seen.add(c._id), letters.push(c));
    }
    // Pending rows are at most RESERVATION_MS old while they still count.
    const rows = await ctx.db
      .query("documentUsage")
      .withIndex("by_user_at", (q) => q.eq("userId", key).gte("at", Math.min(monthStart, now - RESERVATION_MS)))
      .collect();
    for (const row of rows) if (!seen.has(row._id)) (seen.add(row._id), ledger.push(row));
  }
  const live = documentsUsedSince(resumes, letters, monthStart);
  const { confirmed, pending } = ledgerCounts(ledger, monthStart, now);
  return { used: effectiveDocumentsUsed({ live, confirmed, pending }), live, confirmed, pending, monthStart, ledger };
}

export type QuotaCheck = {
  allowed: boolean;
  reason?: string;
  used: number;
  limit: number;
  planId: string;
};

/** Read-only check, for the UI and early fast-fail. Enforcement is reserve + charge. */
export async function checkDocumentQuota(ctx: Ctx, userId: string, now = Date.now()): Promise<QuotaCheck> {
  const keys = await ownerKeysFor(ctx, userId);
  const [{ used }, { limit, planId }] = await Promise.all([documentUsageFor(ctx, keys, now), documentLimitFor(ctx, keys)]);
  return used >= limit
    ? { allowed: false, reason: "Document limit reached", used, limit, planId }
    : { allowed: true, used, limit, planId };
}

function limitError(used: number, limit: number, planId: string) {
  return new ConvexError({ code: DOCUMENT_LIMIT_CODE, message: "Document limit reached", used, limit, planId });
}

/**
 * Before the first ledger write of a month, documents that only the live rows count (made
 * before the ledger existed, or a PDF attached to a generated copy) are written down once,
 * so deleting them afterwards cannot lower the count.
 */
async function carryOver(ctx: MutationCtx, userId: string, usage: UsageSnapshot, now: number) {
  const missing = Math.min(usage.live - usage.confirmed, MAX_CARRYOVER);
  for (let i = 0; i < missing; i++) {
    await ctx.db.insert("documentUsage", { userId, kind: "carryover", at: now });
  }
}

function isLivePending(row: Doc<"documentUsage"> | null, keys: string[], now: number): row is Doc<"documentUsage"> {
  return !!row && keys.includes(row.userId) && typeof row.pendingUntil === "number" && row.pendingUntil > now;
}

/**
 * Deletes a hold once it can no longer be confirmed, so a crashed generation stops showing as
 * used in reactive queries (an expiry that is only checked against Date.now() never re-runs them).
 */
async function scheduleExpiry(ctx: MutationCtx, reservationId: Id<"documentUsage">) {
  if (!ctx.scheduler) return; // unit-test contexts
  await ctx.scheduler.runAfter(RESERVATION_MS + 60_000, internal.usage.expireReservation, { reservationId });
}

/** The hold is still pending and past its deadline: drop it. Confirmed rows are kept. */
export async function expireReservationRow(ctx: MutationCtx, reservationId: Id<"documentUsage">, now = Date.now()) {
  const row = await ctx.db.get(reservationId);
  if (row && typeof row.pendingUntil === "number" && row.pendingUntil <= now) await ctx.db.delete(reservationId);
}

export type Reservation = QuotaCheck & { reservationId?: Id<"documentUsage">; free?: boolean };

/**
 * Atomically checks the limit and holds one slot for a generation that is about to run.
 * The returned id is passed to the save, which confirms it; on failure, release it.
 */
export async function reserveDocumentSlot(
  ctx: MutationCtx,
  userId: string,
  kind: CountedKind,
  documentId?: string,
): Promise<Reservation> {
  const now = Date.now();
  const keys = await ownerKeysFor(ctx, userId);
  const usage = await documentUsageFor(ctx, keys, now);
  const { limit, planId } = await documentLimitFor(ctx, keys);
  if (usage.used >= limit) return { allowed: false, reason: "Document limit reached", used: usage.used, limit, planId };
  const reservationId = await ctx.db.insert("documentUsage", {
    userId,
    kind,
    at: now,
    pendingUntil: now + RESERVATION_MS,
    ...(documentId ? { documentId } : {}),
  });
  await scheduleExpiry(ctx, reservationId);
  return { allowed: true, used: usage.used, limit, planId, reservationId };
}

/** Drops a reservation whose work failed. A confirmed row is never removed. */
export async function releaseReservation(ctx: MutationCtx, userId: string, reservationId: Id<"documentUsage">): Promise<boolean> {
  const keys = await ownerKeysFor(ctx, userId);
  const row = await ctx.db.get(reservationId);
  if (!row || !keys.includes(row.userId) || typeof row.pendingUntil !== "number") return false;
  await ctx.db.delete(reservationId);
  return true;
}

/**
 * Records one counted generation for `userId`, in the same transaction as its save. Call it
 * BEFORE inserting the document (the live count must not include it yet) and link the
 * returned row with {@link linkUsage}. A live reservation of the same kind is confirmed;
 * without one, `enforce` refuses (throws) at the limit.
 */
export async function chargeDocument(
  ctx: MutationCtx,
  args: { userId: string; kind: CountedKind; reservationId?: Id<"documentUsage"> | null; enforce: boolean; documentId?: string },
): Promise<Id<"documentUsage">> {
  const now = Date.now();
  const keys = await ownerKeysFor(ctx, args.userId);
  const usage = await documentUsageFor(ctx, keys, now);
  const reservation = args.reservationId ? await ctx.db.get(args.reservationId) : null;
  await carryOver(ctx, args.userId, usage, now);

  if (isLivePending(reservation, keys, now) && reservation.kind === args.kind && !reservation.free) {
    await ctx.db.patch(reservation._id, {
      pendingUntil: undefined,
      at: now,
      ...(args.documentId ? { documentId: args.documentId } : {}),
    });
    return reservation._id;
  }

  // An expired, mismatched or foreign reservation is no reservation: check again. The
  // caller's own leftover hold is dropped (and no longer counted against this save).
  let used = usage.used;
  if (reservation && keys.includes(reservation.userId) && typeof reservation.pendingUntil === "number") {
    if (isLivePending(reservation, keys, now) && !reservation.free) used -= 1;
    await ctx.db.delete(reservation._id);
  }
  if (args.enforce) {
    const { limit, planId } = await documentLimitFor(ctx, keys);
    if (used >= limit) throw limitError(used, limit, planId);
  }
  return await ctx.db.insert("documentUsage", {
    userId: args.userId,
    kind: args.kind,
    at: now,
    ...(args.documentId ? { documentId: args.documentId } : {}),
  });
}

export async function linkUsage(ctx: MutationCtx, usageId: Id<"documentUsage">, documentId: string) {
  await ctx.db.patch(usageId, { documentId });
}

/** A live claim on this resume's free answers update, held by another request. */
function activeFreeClaim(ledger: Doc<"documentUsage">[], resumeId: string, now: number) {
  return ledger.find((r) => r.free && r.documentId === resumeId && typeof r.pendingUntil === "number" && r.pendingUntil > now);
}

/**
 * Reserves an answers update (an in-place AI rewrite) of `resume`. The first one on a
 * tailored resume the AI wrote is free: it is claimed here so two parallel requests cannot
 * both take it. Every other one holds a counted slot like a new document.
 */
export async function reserveRerun(ctx: MutationCtx, userId: string, resume: Doc<"resumes">): Promise<Reservation> {
  const now = Date.now();
  const keys = await ownerKeysFor(ctx, userId);
  if (qualifiesForFreeAnswersUpdate(resume)) {
    const usage = await documentUsageFor(ctx, keys, now);
    if (!activeFreeClaim(usage.ledger, resume._id, now)) {
      const { limit, planId } = await documentLimitFor(ctx, keys);
      const reservationId = await ctx.db.insert("documentUsage", {
        userId,
        kind: "rerun",
        at: now,
        pendingUntil: now + RESERVATION_MS,
        free: true,
        documentId: resume._id,
      });
      await scheduleExpiry(ctx, reservationId);
      return { allowed: true, free: true, used: usage.used, limit, planId, reservationId };
    }
  }
  const out = await reserveDocumentSlot(ctx, userId, "rerun", resume._id);
  return { ...out, free: false };
}

/**
 * Records an answers update of `resume`, in the transaction that saves it. The free one sets
 * `freeUpdateUsedAt`; a paid one adds a `rerunsAt` stamp (the pre-ledger count) and a ledger
 * row, and is refused at the limit unless a live paid reservation covers it.
 */
export async function chargeRerun(
  ctx: MutationCtx,
  userId: string,
  resume: Doc<"resumes">,
  reservationId?: Id<"documentUsage"> | null,
): Promise<{ free: boolean }> {
  const now = Date.now();
  const keys = await ownerKeysFor(ctx, userId);
  const reservation = reservationId ? await ctx.db.get(reservationId) : null;
  const held = isLivePending(reservation, keys, now) && reservation.kind === "rerun" && reservation.documentId === resume._id
    ? reservation
    : null;

  if (held?.free) {
    await ctx.db.delete(held._id);
    if (hasFreeAnswersUpdate(resume)) {
      await ctx.db.patch(resume._id, { freeUpdateUsedAt: now });
      return { free: true };
    }
  } else if (!held && qualifiesForFreeAnswersUpdate(resume)) {
    // No reservation (an older caller): the free update goes to the first save, unless
    // another request is holding it right now.
    const usage = await documentUsageFor(ctx, keys, now);
    if (!activeFreeClaim(usage.ledger, resume._id, now)) {
      await ctx.db.patch(resume._id, { freeUpdateUsedAt: now });
      return { free: true };
    }
  }

  await chargeDocument(ctx, {
    userId,
    kind: "rerun",
    // Only a reservation held for this very rewrite is confirmed; anything else is checked fresh.
    reservationId: held && !held.free ? held._id : null,
    enforce: true,
    documentId: resume._id,
  });
  const stamps = [...(resume.rerunsAt ?? []), now].slice(-MAX_RERUN_STAMPS);
  await ctx.db.patch(resume._id, { rerunsAt: stamps });
  return { free: false };
}
