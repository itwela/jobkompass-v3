import { describe, expect, it } from "vitest";
import { monthlyPrice, planByPayment, toMoneyRows, toSubRows } from "./money";

const planFor = (id: string) => (({ price_m: "premium", price_q: "premium-quarterly" }) as Record<string, string>)[id] ?? "free";
const tx = (id: string, created: number, type: string, amount: number, fee: number, source: object | null, currency = "usd") => ({ id, created, type, amount, fee, currency, source }) as never;
const plans = planByPayment([
  { lines: { data: [{ pricing: { price_details: { price: "price_m" } } }] }, payments: { data: [{ payment: { payment_intent: "pi_1" } }] } },
  { lines: { data: [{ pricing: { price_details: { price: "price_someone_else" } } }] }, payments: { data: [{ payment: { payment_intent: "pi_x" } }] } },
] as never, planFor);
const charge = (id: string, pi: string, metadata = {}) => ({ id, object: "charge", payment_intent: pi, customer: "cus_1", metadata });

describe("Stripe to profit rows", () => {
  it("keeps JobKompass payments with their real fee, and Lifetime by its label", () => {
    const { rows, otherPayments } = toMoneyRows([
      tx("t1", 1, "charge", 1999, 88, charge("ch_1", "pi_1")),
      tx("t2", 2, "charge", 9900, 317, charge("ch_2", "pi_2", { plan: "lifetime" })),
      tx("t3", 3, "payout", -5000, 0, null),
    ], plans);
    expect(rows.map((r) => [r.plan, r.gross, r.fee, r.kind])).toEqual([["premium", 19.99, 0.88, "payment"], ["lifetime", 99, 3.17, "payment"]]);
    expect(otherPayments).toBe(0);
  });
  it("leaves out another product's payment, its refund, and the shared account fees", () => {
    const { rows, otherPayments } = toMoneyRows([
      tx("t1", 1, "charge", 50000, 1480, charge("ch_x", "pi_x")),
      tx("t2", 2, "refund", -50000, 0, { id: "re_x", object: "refund", charge: "ch_x" }),
      tx("t3", 3, "stripe_fee", -500, 0, null),
    ], plans);
    expect(rows).toEqual([]);
    expect(otherPayments).toBe(1);
  });
  it("ties refunds and chargebacks to their payment whatever order they arrive in", () => {
    const { rows } = toMoneyRows([
      tx("t3", 3, "adjustment", -1999, 1500, { id: "dp_1", object: "dispute", charge: "ch_1" }),
      tx("t2", 2, "refund", -1999, 0, { id: "re_1", object: "refund", charge: "ch_1" }),
      tx("t1", 1, "charge", 1999, 88, charge("ch_1", "pi_1")),
      tx("t4", 4, "stripe_fee", -14, 0, null),
    ], plans);
    expect(rows.map((r) => [r.kind, r.gross, r.fee])).toEqual([["payment", 19.99, 0.88], ["refund", -19.99, 0], ["dispute", -19.99, 15], ["fee", 0, 0.14]]);
  });
  it("counts other currencies instead of mixing them in", () => {
    const { rows, otherCurrency } = toMoneyRows([tx("t1", 1, "charge", 1999, 88, charge("ch_1", "pi_1"), "eur")], plans);
    expect(rows).toEqual([]);
    expect(otherCurrency).toBe(1);
  });
});

describe("subscriptions", () => {
  it("turns quarters and years into a monthly price", () => {
    expect(monthlyPrice({ unit_amount: 3900, recurring: { interval: "month", interval_count: 3 } } as never)).toBe(13);
    expect(monthlyPrice({ unit_amount: 8999, recurring: { interval: "year", interval_count: 1 } } as never)).toBeCloseTo(7.499);
    expect(monthlyPrice({ unit_amount: 9900, recurring: null } as never)).toBe(0);
  });
  it("skips subscriptions to anything that is not JobKompass", () => {
    const sub = (id: string, price: string) => ({ id, customer: "cus_1", status: "active", start_date: 10, items: { data: [{ price: { id: price, unit_amount: 1999, recurring: { interval: "month", interval_count: 1 } }, quantity: 1 }] } });
    const rows = toSubRows([sub("s1", "price_m"), sub("s2", "price_other")] as never, planFor);
    expect(rows.map((r) => [r.id, r.plan, r.monthly, r.startedAt])).toEqual([["s1", "premium", 19.99, 10000]]);
  });
});
