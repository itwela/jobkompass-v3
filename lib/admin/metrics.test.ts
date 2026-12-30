import { describe, expect, it } from "vitest";
import {
  addDays, applyFilters, billedPerDay, brokeEvenOn, bucketOf, bucketPnl, bucketsBetween, cardFee, change, costOn, customersToBreakEven, eachDay, emptyTotals,
  flow, groupBy, heat, keptPerMonth, monthsOf, mrrAt, OTHER, paidByCustomer, pnl, previousRange, rangeOf, stackBy, subsThatPaid, subTrialing, sum, sumPnl, type DailyRow,
} from "./metrics";
import type { MoneyRow } from "./money";

const row = (day: string, costUsd: number, over: Partial<DailyRow> = {}): DailyRow => {
  const hourCost = Array(24).fill(0); hourCost[9] = costUsd;
  const hourCalls = Array(24).fill(0); hourCalls[9] = 1;
  return { ...emptyTotals(), day, plan: "free", surface: "web", trigger: "chat", step: "chat-reply", model: "m1", userId: "u1", calls: 1, runs: 1, costUsd, hourCost, hourCalls, ...over };
};
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
const pay = (day: string, gross: number, fee: number, kind: MoneyRow["kind"] = "payment"): MoneyRow => ({ id: day + kind, at: Date.parse(`${day}T12:00:00Z`), kind, gross, fee, plan: "premium", customerId: "c" });

describe("days and ranges", () => {
  it("walks across months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(eachDay("2028-02-28", "2028-03-01")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });
  it("compares with the same number of days just before", () => {
    const r = rangeOf("30d", "2026-12-30", "2026-01-01");
    expect(r).toEqual({ from: "2026-12-01", to: "2026-12-30" });
    expect(previousRange(r)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("puts custom dates the right way round", () => {
    expect(rangeOf("custom", "2026-12-30", "2026-01-01", { from: "2026-12-20", to: "2026-12-10" })).toEqual({ from: "2026-12-10", to: "2026-12-20" });
  });
  it("starts weeks on Monday", () => {
    expect(bucketOf("2027-01-03", "week")).toBe("2026-12-28"); // a Sunday
    expect(bucketsBetween("2026-12-27", "2027-01-05", "week")).toEqual(["2026-12-21", "2026-12-28", "2027-01-04"]);
  });
});

describe("AI spend", () => {
  const rows = [row("2026-12-01", 1), row("2026-12-01", 2, { model: "m2", userId: undefined }), row("2026-12-02", 4, { model: "m2", surface: "cli" })];
  it("sums, groups and filters without losing money", () => {
    expect(sum(rows).costUsd).toBe(7);
    expect(groupBy(rows, "model").map((g) => [g.key, g.totals.costUsd])).toEqual([["m2", 6], ["m1", 1]]);
    expect(sum(applyFilters(rows, { surface: ["cli"], model: ["m2"] })).costUsd).toBe(4);
    expect(sum(applyFilters(rows, { userId: [""] })).costUsd).toBe(2);
    expect(applyFilters(rows, { model: [] })).toHaveLength(3);
  });
  it("folds the tail into Other and still adds up to the total", () => {
    const many = Array.from({ length: 9 }, (_, i) => row("2026-12-01", i + 1, { model: `m${i}` }));
    const s = stackBy(many, "model", ["2026-12-01"], "day", 5);
    expect(s.keys).toEqual(["m8", "m7", "m6", "m5", "m4", OTHER]);
    expect(s.values.flat().reduce((a, b) => a + b, 0)).toBe(45);
  });
  it("puts a call on its weekday and hour", () => {
    expect(heat([row("2026-12-30", 3)], "cost")[3][9]).toBe(3); // a Wednesday
  });
  it("keeps every column of the flow equal to the total", () => {
    const f = flow(rows, ["surface", "trigger", "model"]);
    for (const col of [0, 1, 2]) expect(f.nodes.filter((n) => n.col === col).reduce((a, n) => a + n.value, 0)).toBe(f.total);
  });
});

describe("profit", () => {
  const month = { name: "Hosting", amountUsd: 31, cadence: "month" as const, startDay: "2026-12-01" };
  it("spreads a monthly bill over its own month and a yearly one over its year", () => {
    expect(costOn(month, "2026-12-05")).toBe(1);
    expect(eachDay("2026-02-01", "2026-02-28").reduce((a, d) => a + costOn({ ...month, startDay: "2026-01-01" }, d), 0)).toBeCloseTo(31);
    expect(costOn({ ...month, cadence: "year", amountUsd: 365 }, "2026-12-05")).toBe(1);
    expect(costOn(month, "2026-11-30")).toBe(0);
    expect(costOn({ ...month, endDay: "2026-12-04" }, "2026-12-05")).toBe(0);
    expect(costOn({ ...month, cadence: "once" }, "2026-12-01")).toBe(31);
    expect(costOn({ ...month, cadence: "once" }, "2026-12-02")).toBe(0);
  });
  it("takes refunds, fees, AI and running costs off revenue", () => {
    const days = eachDay("2026-12-01", "2026-12-02");
    const p = pnl(days, [pay("2026-12-01", 19.99, 0.88), pay("2026-12-02", -19.99, 0, "refund"), pay("2026-11-01", 99, 3)], [row("2026-12-01", 0.5)], [month], dayOf);
    expect(p[0]).toMatchObject({ revenue: 19.99, fees: 0.88, ai: 0.5, running: 1 });
    expect(p[0].net).toBeCloseTo(17.61);
    expect(p[1].refunds).toBeCloseTo(19.99);
    expect(p[1].net).toBeCloseTo(-20.99);
    expect(sumPnl(bucketPnl(p, "month")).net).toBeCloseTo(p[0].net + p[1].net);
  });
  const nets = (list: number[]) => list.map((net, i) => ({ day: addDays("2026-12-01", i), revenue: 0, refunds: 0, fees: 0, ai: 0, running: 0, net }));
  it("dates break-even by the last crossing that held", () => {
    expect(brokeEvenOn(nets([-5, 10, -10, 3, 8]))).toBe("2026-12-05");
    expect(brokeEvenOn(nets([-5, 1, 1]))).toBeNull();
    expect(brokeEvenOn(nets([5, 1]))).toBeNull();
    expect(brokeEvenOn([])).toBeNull();
  });
  it("counts customers needed to cover the bills", () => {
    expect(cardFee(19.99)).toBeCloseTo(0.87971);
    const kept = keptPerMonth({ price: 19.99, months: 1, aiPerMonth: 1 });
    expect(kept).toBeCloseTo(18.11, 2);
    expect(customersToBreakEven(kept * 3, kept)).toBe(3);
    expect(customersToBreakEven(100, -1)).toBeNull();
    expect(customersToBreakEven(0, -1)).toBe(0);
  });
  it("has no percentage against nothing", () => {
    expect(change(5, 0)).toBeNull();
    expect(change(5, -10)).toBe(1.5);
  });
});

describe("subscriptions, people and keys", () => {
  it("leaves out a subscription whose first charge never went through", () => {
    const s = (id: string, status: string) => ({ id, customerId: id, plan: "premium", status, monthly: 20, startedAt: 100, trialEndsAt: 200, endedAt: null, cancelsAt: null });
    const paid = { id: "p", at: 300, kind: "payment" as const, gross: 20, fee: 1, plan: "premium", customerId: "b" };
    expect(subsThatPaid([s("a", "past_due"), s("b", "past_due"), s("c", "active")], [paid]).map((x) => x.id)).toEqual(["b", "c"]);
    expect(mrrAt([s("a", "unpaid"), s("b", "paused")], 900)).toBe(0);
  });
  it("never asks for a half-typed year or a future day", () => {
    expect(rangeOf("custom", "2026-12-30", "2026-12-01", { from: "0002-12-01", to: "2027-05-01" })).toEqual({ from: "2020-01-01", to: "2026-12-30" });
    expect(monthsOf("2026-11-29", "2027-01-02")).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
  const sub = (o: Partial<Parameters<typeof mrrAt>[0][number]> = {}) => ({ status: "active", monthly: 20, startedAt: 100, trialEndsAt: 200 as number | null, endedAt: null as number | null, ...o });
  it("counts a subscription only once it pays, and until it ends", () => {
    expect([150, 200, 300].map((t) => mrrAt([sub()], t))).toEqual([0, 20, 20]);
    expect(mrrAt([sub({ endedAt: 300, status: "canceled" })], 250)).toBe(20);
    expect(mrrAt([sub({ endedAt: 300, status: "canceled" })], 300)).toBe(0);
    expect(mrrAt([sub({ status: "incomplete" }), sub({ status: "trialing", trialEndsAt: 900 })], 500)).toBe(0);
    expect(subTrialing(sub(), 150)).toBe(true);
  });
  it("never counts a trial cancelled before it paid", () => {
    expect(mrrAt([sub({ status: "canceled", endedAt: 180 })], 190)).toBe(0);
  });
  it("nets refunds per customer", () => {
    const m = [{ kind: "payment", gross: 20, fee: 1 }, { kind: "refund", gross: -20, fee: 0 }].map((x, i) => ({ id: String(i), at: i, plan: "premium", customerId: "c", ...x })) as Parameters<typeof paidByCustomer>[0];
    expect(paidByCustomer(m).get("c")).toEqual({ paid: 0, fees: 1, payments: 1 });
  });
  it("turns a key's lifetime counter into days", () => {
    const s = (day: string, firstUsageUsd: number, usageUsd: number) => ({ keyFp: "k", day, firstUsageUsd, usageUsd });
    expect([...billedPerDay([s("2026-12-02", 13, 15), s("2026-12-01", 10, 12)]).values()]).toEqual([2, 3]);
  });
});
