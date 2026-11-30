import { describe, expect, it } from "vitest";
import { getFunctionName } from "convex/server";
import { HOUR, MINUTE, SECOND } from "@convex-dev/rate-limiter";
import {
  admitRequest,
  cancelTicket,
  expireSpot,
  reserveSpot,
  sweepQueue,
  ticketStatus,
} from "./freeResumeQueue";
import { FREE_RESUME_QUEUE, RATE_LIMITS, isQueueTicket, type ConsumeResult } from "./rateLimitConfig";

type Row = Record<string, unknown> & { _id: string; _creationTime: number };
type Cond = { field: string; op: "eq" | "lt" | "lte"; value: unknown };

/**
 * In-memory stand-in for the parts of a Convex mutation ctx the queue uses:
 * index range queries (eq / lt / lte), get, insert, patch, delete, and scheduler.runAt.
 */
function fakeCtx() {
  const rows = new Map<string, Row>();
  const scheduled: { at: number; fn: string; args: Record<string, unknown> }[] = [];
  let seq = 0;

  const match = (row: Row, conds: Cond[]) =>
    conds.every(({ field, op, value }) => {
      const v = row[field];
      if (op === "eq") return v === value;
      if (op === "lt") return (v as number) < (value as number);
      return (v as number) <= (value as number);
    });

  const db = {
    query: () => ({
      withIndex: (_name: string, build: (q: unknown) => unknown) => {
        const conds: Cond[] = [];
        const q = {
          eq: (field: string, value: unknown) => (conds.push({ field, op: "eq", value }), q),
          lt: (field: string, value: unknown) => (conds.push({ field, op: "lt", value }), q),
          lte: (field: string, value: unknown) => (conds.push({ field, op: "lte", value }), q),
        };
        build(q);
        const found = () => [...rows.values()].filter((r) => match(r, conds));
        return {
          first: async () => found()[0] ?? null,
          take: async (n: number) => found().slice(0, n),
          collect: async () => found(),
        };
      },
    }),
    get: async (id: string) => rows.get(id) ?? null,
    insert: async (_table: string, doc: Record<string, unknown>) => {
      const _id = `row${++seq}`;
      rows.set(_id, { ...doc, _id, _creationTime: seq });
      return _id;
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      const row = rows.get(id);
      if (!row) throw new Error(`patch: no row ${id}`);
      rows.set(id, { ...row, ...fields });
    },
    delete: async (id: string) => {
      rows.delete(id);
    },
  };
  const scheduler = {
    runAt: async (at: number, ref: unknown, args: Record<string, unknown>) => {
      scheduled.push({ at, fn: getFunctionName(ref as never), args });
      return `job${scheduled.length}`;
    },
  };
  return { ctx: { db, scheduler } as never, rows, scheduled, row: (id: string) => rows.get(id)! };
}

/** A limiter that answers from a list and records the keys it was asked about. */
function limiter(...answers: ConsumeResult[]) {
  const keys: string[] = [];
  const consume = async (_ctx: unknown, key: string): Promise<ConsumeResult> => {
    keys.push(key);
    return answers.shift() ?? { ok: true, retryAfter: 0 };
  };
  return { consume, keys };
}

const KEY_A = `ip:${"a".repeat(32)}`;
const KEY_B = `ip:${"b".repeat(32)}`;
const T0 = 1_800_000_000_000;
const OVER = (retryAfter: number): ConsumeResult => ({ ok: false, retryAfter });
const OK: ConsumeResult = { ok: true, retryAfter: 0 };

/** Puts KEY_A in line at T0 with an 8 minute wait. Returns the ticket and row id. */
async function joinLine(f: ReturnType<typeof fakeCtx>, key = KEY_A, wait = 8 * MINUTE) {
  const result = await admitRequest(f.ctx, { anonymousKey: key }, { now: T0, consume: limiter(OVER(wait)).consume });
  if (result.outcome !== "queued") throw new Error(`expected queued, got ${result.outcome}`);
  const id = [...f.rows.values()].find((r) => r.ticket === result.ticket)!._id;
  return { ticket: result.ticket, id, readyAt: result.readyAt };
}

describe("queue config", () => {
  it("keeps the line settings next to the freeResume limit", () => {
    expect(RATE_LIMITS.freeResume).toMatchObject({ kind: "fixed window", rate: 20, period: HOUR });
    expect(FREE_RESUME_QUEUE.maxActivePerKey).toBe(1);
    expect(FREE_RESUME_QUEUE.claimGraceMs).toBe(10 * MINUTE);
    expect(FREE_RESUME_QUEUE.maxWaitMs).toBeGreaterThan(RATE_LIMITS.freeResume.period);
  });
});

describe("admitRequest", () => {
  it("allows the request and stores nothing while the window has room", async () => {
    const f = fakeCtx();
    const lim = limiter(OK);
    const result = await admitRequest(f.ctx, { anonymousKey: KEY_A }, { now: T0, consume: lim.consume });
    expect(result).toEqual({ outcome: "allowed" });
    expect(lim.keys).toEqual([KEY_A]);
    expect(f.rows.size).toBe(0);
    expect(f.scheduled).toEqual([]);
  });

  it("passes fail-open through when the limiter is missing", async () => {
    const f = fakeCtx();
    const lim = limiter({ ok: true, retryAfter: 0, failOpen: true });
    expect(await admitRequest(f.ctx, { anonymousKey: KEY_A }, { now: T0, consume: lim.consume })).toEqual({
      outcome: "allowed",
      failOpen: true,
    });
  });

  it("joins the line when over the limit and schedules the reserve for when the window ends", async () => {
    const f = fakeCtx();
    const result = await admitRequest(
      f.ctx,
      { anonymousKey: KEY_A },
      { now: T0, consume: limiter(OVER(8 * MINUTE)).consume },
    );
    expect(result.outcome).toBe("queued");
    if (result.outcome !== "queued") return;
    expect(isQueueTicket(result.ticket)).toBe(true);
    expect(result.readyAt).toBe(T0 + 8 * MINUTE);
    expect(result.expiresAt).toBe(T0 + FREE_RESUME_QUEUE.maxWaitMs);

    const rows = [...f.rows.values()];
    expect(rows).toHaveLength(1);
    // Only the key, ticket, status and times. No resume, PDF or email.
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["_creationTime", "_id", "attempts", "createdAt", "expiresAt", "key", "readyAt", "status", "ticket", "updatedAt"].sort(),
    );
    expect(rows[0]).toMatchObject({
      key: KEY_A,
      status: "waiting",
      readyAt: T0 + 8 * MINUTE,
      expiresAt: T0 + FREE_RESUME_QUEUE.maxWaitMs,
    });
    expect(f.scheduled).toEqual([
      { at: T0 + 8 * MINUTE, fn: "freeResumeQueue:reserve", args: { id: rows[0]._id } },
    ]);
  });

  it("mints a different ticket each time", async () => {
    const f = fakeCtx();
    const a = await joinLine(f, KEY_A);
    const b = await joinLine(f, KEY_B);
    expect(a.ticket).not.toBe(b.ticket);
  });

  it("holds at most one place in line per IP hash and does not hand out the ticket", async () => {
    const f = fakeCtx();
    const first = await joinLine(f);
    const result = await admitRequest(
      f.ctx,
      { anonymousKey: KEY_A },
      { now: T0 + MINUTE, consume: limiter(OVER(7 * MINUTE)).consume },
    );
    expect(result).toEqual({ outcome: "alreadyQueued", readyAt: first.readyAt });
    expect(f.rows.size).toBe(1);
    expect(f.scheduled).toHaveLength(1);
  });

  it("counts a ready, unclaimed spot against the cap too", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    await reserveSpot(f.ctx, id as never, { now: T0 + 8 * MINUTE, consume: limiter(OK).consume });
    const result = await admitRequest(
      f.ctx,
      { anonymousKey: KEY_A },
      { now: T0 + 9 * MINUTE, consume: limiter(OVER(50 * MINUTE)).consume },
    );
    expect(result).toEqual({ outcome: "alreadyQueued", readyAt: T0 + 8 * MINUTE });
    expect(f.rows.size).toBe(1);
  });

  it("lets another IP hash join while one is waiting", async () => {
    const f = fakeCtx();
    await joinLine(f, KEY_A);
    const b = await joinLine(f, KEY_B);
    expect(isQueueTicket(b.ticket)).toBe(true);
    expect(f.rows.size).toBe(2);
  });

  it("lets the same IP hash join again once its last spot is finished", async () => {
    const f = fakeCtx();
    const first = await joinLine(f);
    await cancelTicket(f.ctx, first.ticket, T0 + MINUTE);
    const again = await admitRequest(
      f.ctx,
      { anonymousKey: KEY_A },
      { now: T0 + 2 * MINUTE, consume: limiter(OVER(6 * MINUTE)).consume },
    );
    expect(again.outcome).toBe("queued");
    expect(f.rows.size).toBe(2);
  });

  it("never queues the shared ip:unknown key", async () => {
    const f = fakeCtx();
    const result = await admitRequest(
      f.ctx,
      { anonymousKey: "203.0.113.10" },
      { now: T0, consume: limiter(OVER(8 * MINUTE)).consume },
    );
    expect(result).toEqual({ outcome: "limited", retryAfter: 8 * MINUTE });
    expect(f.rows.size).toBe(0);
  });

  it("does not queue a wait longer than the line holds anyone", async () => {
    const f = fakeCtx();
    const result = await admitRequest(
      f.ctx,
      { anonymousKey: KEY_A },
      { now: T0, consume: limiter(OVER(FREE_RESUME_QUEUE.maxWaitMs)).consume },
    );
    expect(result.outcome).toBe("limited");
    expect(f.rows.size).toBe(0);
  });

  it("reattaches a browser that sends its own waiting ticket, without spending a slot", async () => {
    const f = fakeCtx();
    const { ticket, readyAt } = await joinLine(f);
    const lim = limiter();
    const result = await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket }, { now: T0 + MINUTE, consume: lim.consume });
    expect(result).toEqual({
      outcome: "queued",
      ticket,
      readyAt,
      expiresAt: T0 + FREE_RESUME_QUEUE.maxWaitMs,
      reattached: true,
    });
    expect(lim.keys).toEqual([]);
    expect(f.rows.size).toBe(1);
  });
});

describe("reserveSpot (scheduled at readyAt)", () => {
  it("spends one slot for the entry, marks it ready and schedules the claim deadline", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    const at = T0 + 8 * MINUTE;
    const lim = limiter(OK);
    expect(await reserveSpot(f.ctx, id as never, { now: at, consume: lim.consume })).toBe("ready");
    expect(lim.keys).toEqual([KEY_A]);
    expect(f.row(id)).toMatchObject({
      status: "ready",
      readyAt: at,
      expiresAt: at + FREE_RESUME_QUEUE.claimGraceMs,
    });
    expect(f.scheduled.at(-1)).toEqual({
      at: at + FREE_RESUME_QUEUE.claimGraceMs,
      fn: "freeResumeQueue:expire",
      args: { id },
    });
  });

  it("tries again later when the slot is already gone", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    const at = T0 + 8 * MINUTE;
    expect(await reserveSpot(f.ctx, id as never, { now: at, consume: limiter(OVER(20 * MINUTE)).consume })).toBe(
      "waiting",
    );
    expect(f.row(id)).toMatchObject({ status: "waiting", readyAt: at + 20 * MINUTE, attempts: 1 });
    expect(f.scheduled.at(-1)).toEqual({ at: at + 20 * MINUTE, fn: "freeResumeQueue:reserve", args: { id } });
  });

  it("waits at least minRetryMs between tries", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    const at = T0 + 8 * MINUTE;
    await reserveSpot(f.ctx, id as never, { now: at, consume: limiter(OVER(10)).consume });
    expect(f.row(id).readyAt).toBe(at + FREE_RESUME_QUEUE.minRetryMs);
  });

  it("expires instead of trying past the longest wait", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    const at = T0 + 8 * MINUTE;
    expect(await reserveSpot(f.ctx, id as never, { now: at, consume: limiter(OVER(2 * HOUR)).consume })).toBe(
      "expired",
    );
    expect(f.row(id).status).toBe("expired");
    expect(f.scheduled).toHaveLength(1);
  });

  it("does nothing for an entry that left the line", async () => {
    const f = fakeCtx();
    const { id, ticket } = await joinLine(f);
    await cancelTicket(f.ctx, ticket, T0 + MINUTE);
    const lim = limiter(OK);
    expect(await reserveSpot(f.ctx, id as never, { now: T0 + 8 * MINUTE, consume: lim.consume })).toBe("cancelled");
    expect(lim.keys).toEqual([]);
    expect(await reserveSpot(f.ctx, "missing" as never, { now: T0, consume: lim.consume })).toBeNull();
  });

  it("marks the entry ready when the limiter is missing (fail open)", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    const lim = limiter({ ok: true, retryAfter: 0, failOpen: true });
    expect(await reserveSpot(f.ctx, id as never, { now: T0 + 8 * MINUTE, consume: lim.consume })).toBe("ready");
  });
});

describe("claiming a ready spot", () => {
  async function readySpot() {
    const f = fakeCtx();
    const spot = await joinLine(f);
    await reserveSpot(f.ctx, spot.id as never, { now: T0 + 8 * MINUTE, consume: limiter(OK).consume });
    return { f, ...spot };
  }

  it("lets the request through without spending another slot", async () => {
    const { f, ticket, id } = await readySpot();
    const lim = limiter();
    const result = await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket }, { now: T0 + 9 * MINUTE, consume: lim.consume });
    expect(result).toEqual({ outcome: "allowed", claimed: true });
    expect(lim.keys).toEqual([]);
    expect(f.row(id).status).toBe("claimed");
  });

  it("ignores the ticket from another IP hash and treats it as a new request", async () => {
    const { f, ticket, id } = await readySpot();
    const lim = limiter(OK);
    const result = await admitRequest(f.ctx, { anonymousKey: KEY_B, ticket }, { now: T0 + 9 * MINUTE, consume: lim.consume });
    expect(result).toEqual({ outcome: "allowed" });
    expect(lim.keys).toEqual([KEY_B]);
    expect(f.row(id).status).toBe("ready");
  });

  it("cannot be claimed twice", async () => {
    const { f, ticket } = await readySpot();
    await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket }, { now: T0 + 9 * MINUTE, consume: limiter().consume });
    const lim = limiter();
    const second = await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket }, { now: T0 + 9 * MINUTE + 1, consume: lim.consume });
    expect(second).toEqual({ outcome: "ticketUsed" });
    expect(lim.keys).toEqual([]);
  });

  it("does not let an expired spot through; the request is judged fresh", async () => {
    const { f, ticket, id } = await readySpot();
    const late = T0 + 8 * MINUTE + FREE_RESUME_QUEUE.claimGraceMs;
    const lim = limiter(OVER(40 * MINUTE));
    const result = await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket }, { now: late, consume: lim.consume });
    expect(f.row(id).status).toBe("expired");
    expect(lim.keys).toEqual([KEY_A]);
    // The old spot is finished, so the caller may take a new place in line.
    expect(result.outcome).toBe("queued");
    if (result.outcome === "queued") expect(result.ticket).not.toBe(ticket);
  });

  it("ignores a malformed or unknown ticket", async () => {
    const f = fakeCtx();
    const lim = limiter(OK, OK);
    expect(await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket: "nope" }, { now: T0, consume: lim.consume })).toEqual({
      outcome: "allowed",
    });
    expect(
      await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket: "c".repeat(32) }, { now: T0, consume: lim.consume }),
    ).toEqual({ outcome: "allowed" });
    expect(lim.keys).toEqual([KEY_A, KEY_A]);
  });
});

describe("expiry and cleanup", () => {
  it("expires a ready spot nobody claimed once the grace period ends", async () => {
    const f = fakeCtx();
    const { id } = await joinLine(f);
    const at = T0 + 8 * MINUTE;
    await reserveSpot(f.ctx, id as never, { now: at, consume: limiter(OK).consume });
    expect(await expireSpot(f.ctx, id as never, at + FREE_RESUME_QUEUE.claimGraceMs)).toBe("expired");
  });

  it("leaves a claimed spot alone", async () => {
    const f = fakeCtx();
    const { id, ticket } = await joinLine(f);
    const at = T0 + 8 * MINUTE;
    await reserveSpot(f.ctx, id as never, { now: at, consume: limiter(OK).consume });
    await admitRequest(f.ctx, { anonymousKey: KEY_A, ticket }, { now: at + SECOND, consume: limiter().consume });
    expect(await expireSpot(f.ctx, id as never, at + FREE_RESUME_QUEUE.claimGraceMs)).toBe("claimed");
  });

  it("sweeps stale live rows and deletes finished rows after keepFinishedMs", async () => {
    const f = fakeCtx();
    const stale = await joinLine(f, KEY_A);
    const old = await joinLine(f, KEY_B);
    await cancelTicket(f.ctx, old.ticket, T0);
    const fresh = await joinLine(f, `ip:${"c".repeat(32)}`);
    await cancelTicket(f.ctx, fresh.ticket, T0 + FREE_RESUME_QUEUE.keepFinishedMs);

    const now = T0 + FREE_RESUME_QUEUE.keepFinishedMs + MINUTE;
    expect(await sweepQueue(f.ctx, now)).toEqual({ expired: 1, deleted: 1 });
    expect(f.row(stale.id).status).toBe("expired");
    expect(f.rows.has(old.id)).toBe(false);
    expect(f.rows.has(fresh.id)).toBe(true);
  });
});

describe("cancel and status", () => {
  it("leaves the line; a later reserve does nothing", async () => {
    const f = fakeCtx();
    const { ticket, id } = await joinLine(f);
    expect(await cancelTicket(f.ctx, ticket, T0 + MINUTE)).toBe(true);
    expect(f.row(id).status).toBe("cancelled");
    expect(await cancelTicket(f.ctx, ticket, T0 + MINUTE)).toBe(false);
    expect(await cancelTicket(f.ctx, "d".repeat(32), T0)).toBe(false);
  });

  it("returns only status and times, never the key", async () => {
    const f = fakeCtx();
    const { ticket, readyAt } = await joinLine(f);
    const status = await ticketStatus(f.ctx, ticket);
    expect(status).toEqual({ status: "waiting", readyAt, expiresAt: T0 + FREE_RESUME_QUEUE.maxWaitMs });
    expect(JSON.stringify(status)).not.toContain(KEY_A);
    expect(await ticketStatus(f.ctx, "e".repeat(32))).toBeNull();
    expect(await ticketStatus(f.ctx, "not a ticket")).toBeNull();
  });
});
