import { describe, expect, it } from "vitest";
import { addCall, anonymisedPatch, dayAndHour, dayStart, DELETED_USER, emptyTotals, sigOf } from "./aiUsageModel";

describe("days are New York days", () => {
  it("puts a late-evening call on that evening, in summer and winter", () => {
    expect(dayAndHour(Date.parse("2026-12-31T04:30:00Z"))).toEqual({ day: "2026-12-30", hour: 23 });
    expect(dayAndHour(Date.parse("2026-07-01T04:30:00Z"))).toEqual({ day: "2026-07-01", hour: 0 });
    expect(dayAndHour(Date.parse("2026-12-31T05:00:00Z"))).toEqual({ day: "2026-12-31", hour: 0 });
  });
});

describe("dayStart", () => {
  it("is New York midnight in both clocks and on the days they change", () => {
    expect(new Date(dayStart("2026-12-30")).toISOString()).toBe("2026-12-30T05:00:00.000Z");
    expect(new Date(dayStart("2026-07-01")).toISOString()).toBe("2026-07-01T04:00:00.000Z");
    expect(new Date(dayStart("2026-03-08")).toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(new Date(dayStart("2026-11-01")).toISOString()).toBe("2026-11-01T04:00:00.000Z");
  });
});

describe("addCall", () => {
  it("adds cost, tokens, hours, runs and failures", () => {
    let t = addCall(emptyTotals(), { seq: 1, status: "ok", costUsd: 0.02, inputTokens: 10, outputTokens: 5, latencyMs: 100 }, 9);
    t = addCall(t, { seq: 2, status: "error", latencyMs: 50 }, 9);
    t = addCall(t, { seq: 3, status: "ok", latencyMs: 50 }, 10);
    expect(t).toMatchObject({ calls: 3, runs: 1, errors: 1, unpriced: 1, costUsd: 0.02, inputTokens: 10, latencyMs: 200 });
    expect(t.hourCalls[9]).toBe(2);
    expect(t.hourCost[9]).toBe(0.02);
    expect(t.hourCalls[10]).toBe(1);
  });
});

describe("deleting an account", () => {
  const dims = { userId: "u1", plan: "free", surface: "web", trigger: "chat", step: "chat-reply", model: "m", keyFp: "f", clientKeyId: "k" };
  it("removes the person and their key from the totals", () => {
    const p = anonymisedPatch({ ...dims, _id: "row1", costUsd: 5 });
    expect(p.userId).toBe(DELETED_USER);
    expect(p.clientKeyId).toBeUndefined();
    expect(String(p.sig)).not.toContain("u1");
    expect(p).not.toHaveProperty("costUsd");
  });
  it("does not collide with another deleted account or a later call", () => {
    expect(anonymisedPatch({ ...dims, _id: "a" }).sig).not.toBe(anonymisedPatch({ ...dims, _id: "b" }).sig);
    expect(anonymisedPatch({ ...dims, _id: "a" }).sig).not.toBe(sigOf({ ...dims, userId: DELETED_USER, clientKeyId: undefined }));
  });
});
