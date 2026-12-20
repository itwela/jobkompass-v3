import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chargeDocument,
  chargeRerun,
  checkDocumentQuota,
  releaseReservation,
  reserveDocumentSlot,
  reserveRerun,
} from "./documentUsage";
import { isDocumentLimitError, RESERVATION_MS } from "./documentCount";

/**
 * A tiny in-memory stand-in for a Convex mutation ctx: enough of ctx.db for the usage
 * ledger (indexes as equality/gte filters, patch with undefined removing a field).
 */
function fakeCtx() {
  const tables: Record<string, Map<string, any>> = {};
  let n = 0;
  const t = (name: string) => (tables[name] ??= new Map());
  const find = (id: string) => Object.values(tables).find((m) => m.has(id));
  const db = {
    normalizeId: (table: string, id: string) => (t(table).has(id) ? id : null),
    get: async (id: string) => {
      const row = find(id)?.get(id);
      return row ? { ...row } : null;
    },
    insert: async (table: string, doc: Record<string, unknown>) => {
      const _id = `${table}:${++n}`;
      t(table).set(_id, { _id, _creationTime: n, ...doc });
      return _id;
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      const row = find(id)!.get(id);
      for (const [k, v] of Object.entries(fields)) {
        if (v === undefined) delete row[k];
        else row[k] = v;
      }
    },
    delete: async (id: string) => {
      find(id)?.delete(id);
    },
    query: (table: string) => {
      const conds: Array<(r: any) => boolean> = [];
      const q: any = {
        eq: (f: string, v: unknown) => (conds.push((r) => r[f] === v), q),
        gte: (f: string, v: number) => (conds.push((r) => r[f] >= v), q),
      };
      const chain: any = {
        withIndex: (_name: string, fn?: (q: any) => unknown) => (fn?.(q), chain),
        collect: async () => [...t(table).values()].filter((r) => conds.every((c) => c(r))).map((r) => ({ ...r })),
        first: async () => (await chain.collect())[0] ?? null,
        take: async (k: number) => (await chain.collect()).slice(0, k),
      };
      return chain;
    },
  };
  return { ctx: { db } as any, tables, t };
}

const NOW = new Date(2026, 11, 15, 12, 0, 0).getTime();

async function setup(opts: { plan?: "free" | "premium" } = {}) {
  const f = fakeCtx();
  const userId = await f.ctx.db.insert("users", {});
  if (opts.plan === "premium") {
    await f.ctx.db.insert("subscriptions", { userId, planId: "premium", status: "active" });
  }
  const generated = async (extra: Record<string, unknown> = {}) =>
    f.ctx.db.insert("resumes", { userId, name: "r", fileId: `file-${Math.random()}`, createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  const used = async () => (await checkDocumentQuota(f.ctx, userId)).used;
  return { ...f, userId, generated, used };
}

/** What a save does: charge first, then insert the row (the save mutation's order). */
async function save(s: Awaited<ReturnType<typeof setup>>, reservationId?: string) {
  const usageId = await chargeDocument(s.ctx, { userId: s.userId, kind: "resume", reservationId: reservationId as any, enforce: true });
  const id = await s.generated();
  await s.ctx.db.patch(usageId, { documentId: id });
  return id;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("monthly quota ledger", () => {
  it("deleting a document does not give its quota back", async () => {
    const s = await setup();
    const id = await save(s);
    expect(await s.used()).toBe(1);
    await s.ctx.db.delete(id);
    expect(await s.used()).toBe(1);
  });

  it("duplicate (no file) + delete original cannot reset the count", async () => {
    const s = await setup();
    const id = await save(s);
    await s.ctx.db.insert("resumes", { userId: s.userId, name: "copy", createdAt: Date.now(), updatedAt: Date.now() });
    await s.ctx.db.delete(id);
    expect(await s.used()).toBe(1);
    await save(s);
    // Free plan: 2 a month. The third save is refused even though only one row has a file.
    await expect(save(s)).rejects.toSatisfy(isDocumentLimitError);
  });

  it("keeps documents made before the ledger counted in the switch-over month, and a later delete does not lower it", async () => {
    const s = await setup();
    const old = await s.generated(); // made before the ledger existed: no ledger row
    expect(await s.used()).toBe(1);
    await save(s); // first ledger write carries the old one over
    expect(await s.used()).toBe(2);
    await s.ctx.db.delete(old);
    expect(await s.used()).toBe(2);
  });

  it("refuses a save over the limit when nothing was reserved", async () => {
    const s = await setup();
    await save(s);
    await save(s);
    await expect(save(s)).rejects.toSatisfy(isDocumentLimitError);
    expect(await s.used()).toBe(2);
  });

  it("documents from last month do not count", async () => {
    const s = await setup();
    await s.generated({ createdAt: new Date(2026, 10, 30).getTime() });
    await s.ctx.db.insert("documentUsage", { userId: s.userId, kind: "resume", at: new Date(2026, 10, 30).getTime() });
    expect(await s.used()).toBe(0);
  });
});

describe("reservations (check-then-act race)", () => {
  it("parallel requests cannot all pass: the hold counts at once", async () => {
    const s = await setup();
    const a = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    const b = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    const c = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    expect([a.allowed, b.allowed, c.allowed]).toEqual([true, true, false]);
    expect(c).toMatchObject({ used: 2, limit: 2, planId: "free" });
  });

  it("a save confirms its reservation without counting twice", async () => {
    const s = await setup();
    const r = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    expect(await s.used()).toBe(1);
    await save(s, r.reservationId);
    expect(await s.used()).toBe(1);
    expect((await reserveDocumentSlot(s.ctx, s.userId, "resume")).allowed).toBe(true);
    expect((await reserveDocumentSlot(s.ctx, s.userId, "resume")).allowed).toBe(false);
  });

  it("a held slot is honoured at save even when the month is otherwise full", async () => {
    const s = await setup();
    const r1 = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    const r2 = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    await save(s, r1.reservationId);
    await save(s, r2.reservationId);
    expect(await s.used()).toBe(2);
  });

  it("releasing gives a failed generation's slot back; a confirmed row cannot be released", async () => {
    const s = await setup();
    const r = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    expect(await releaseReservation(s.ctx, s.userId, r.reservationId!)).toBe(true);
    expect(await s.used()).toBe(0);
    const r2 = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    await save(s, r2.reservationId);
    expect(await releaseReservation(s.ctx, s.userId, r2.reservationId!)).toBe(false);
    expect(await s.used()).toBe(1);
  });

  it("another account cannot release or use my reservation", async () => {
    const s = await setup();
    const other = await s.ctx.db.insert("users", {});
    const r = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    expect(await releaseReservation(s.ctx, other, r.reservationId!)).toBe(false);
    expect(await s.used()).toBe(1);
  });

  it("an expired hold stops counting, and a late save is checked again", async () => {
    const s = await setup();
    const r1 = await reserveDocumentSlot(s.ctx, s.userId, "resume");
    await reserveDocumentSlot(s.ctx, s.userId, "resume");
    vi.setSystemTime(NOW + RESERVATION_MS + 1);
    expect(await s.used()).toBe(0);
    await save(s);
    await save(s);
    // r1 expired and the month is now full: its late save is refused.
    await expect(save(s, r1.reservationId)).rejects.toSatisfy(isDocumentLimitError);
  });
});

describe("answers update (re-run) accounting", () => {
  const tailored = { tailoredFrom: { baseResumeId: "resumes:base" }, tailoring: { baseResumeId: "resumes:base", changes: [] } };

  it("the first update on a tailored resume is free, once, even when two requests race", async () => {
    const s = await setup();
    const id = await save(s); // the tailored resume: 1 document
    await s.ctx.db.patch(id, tailored);
    const resume = await s.ctx.db.get(id);
    const a = await reserveRerun(s.ctx, s.userId, resume);
    const b = await reserveRerun(s.ctx, s.userId, resume);
    expect(a).toMatchObject({ allowed: true, free: true });
    expect(b).toMatchObject({ allowed: true, free: false }); // paid: takes the last Free slot
    expect(await s.used()).toBe(2);
    expect(await chargeRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!, a.reservationId)).toEqual({ free: true });
    expect(await chargeRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!, b.reservationId)).toEqual({ free: false });
    const after = await s.ctx.db.get(id);
    expect(after.freeUpdateUsedAt).toBe(NOW);
    expect(after.rerunsAt).toEqual([NOW]);
    expect(await s.used()).toBe(2);
  });

  it("an uploaded or untailored resume never gets a free update", async () => {
    const s = await setup({ plan: "premium" });
    const uploaded = await s.generated({ uploaded: true, ...tailored });
    const plain = await s.generated();
    expect(await reserveRerun(s.ctx, s.userId, (await s.ctx.db.get(uploaded))!)).toMatchObject({ free: false });
    expect(await reserveRerun(s.ctx, s.userId, (await s.ctx.db.get(plain))!)).toMatchObject({ free: false });
  });

  it("without a reservation: free once, then counted, then refused at the limit", async () => {
    const s = await setup();
    const id = await save(s);
    await s.ctx.db.patch(id, tailored);
    expect(await chargeRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!)).toEqual({ free: true });
    expect(await chargeRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!)).toEqual({ free: false });
    expect(await s.used()).toBe(2);
    await expect(chargeRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!)).rejects.toSatisfy(isDocumentLimitError);
  });

  it("a released free claim can be claimed again (failed update costs nothing)", async () => {
    const s = await setup();
    const id = await save(s);
    await s.ctx.db.patch(id, tailored);
    const a = await reserveRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!);
    await releaseReservation(s.ctx, s.userId, a.reservationId!);
    expect(await reserveRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!)).toMatchObject({ free: true });
    expect(await s.used()).toBe(1);
  });

  it("a paid update at the limit is refused before any work", async () => {
    const s = await setup();
    const id = await save(s);
    await save(s);
    await s.ctx.db.patch(id, { ...tailored, freeUpdateUsedAt: NOW - 1 });
    expect(await reserveRerun(s.ctx, s.userId, (await s.ctx.db.get(id))!)).toMatchObject({ allowed: false, limit: 2 });
  });
});
