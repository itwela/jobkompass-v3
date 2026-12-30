/**
 * Stripe, reduced to what profit needs. Built from balance transactions, because those carry
 * the real fee Stripe took and the real refund, not a formula. Pure except for loadMoney.
 */
import type Stripe from "stripe";
import { planIdForPrice } from "../billing/catalog";

export type MoneyKind = "payment" | "refund" | "dispute" | "fee";

export interface MoneyRow {
  id: string;
  at: number;
  kind: MoneyKind;
  /** USD that moved before fees: positive for a payment, negative for a refund or chargeback. */
  gross: number;
  /** USD Stripe kept (negative when it gave a fee back). */
  fee: number;
  plan: string;
  customerId: string | null;
}

export interface SubRow {
  id: string;
  customerId: string;
  plan: string;
  status: string;
  /** List price per month in USD (a quarter divided by 3, a year by 12). */
  monthly: number;
  startedAt: number;
  trialEndsAt: number | null;
  endedAt: number | null;
  cancelsAt: number | null;
}

export interface Money {
  rows: MoneyRow[];
  subs: SubRow[];
  /** Payments in this Stripe account that are not JobKompass plans. Left out of every total. */
  otherPayments: number;
  /** Movements in another currency. Left out, never converted by guesswork. */
  otherCurrency: number;
  truncated: boolean;
}

const usd = (cents: number) => cents / 100;
const idOf = (x: string | { id: string } | null | undefined) => (!x ? null : typeof x === "string" ? x : x.id);

/** Which JobKompass plan each invoice payment was for, by payment intent and by charge. */
export function planByPayment(invoices: Stripe.Invoice[], planFor: (priceId: string) => string = planIdForPrice): Map<string, string> {
  const out = new Map<string, string>();
  for (const invoice of invoices) {
    const plans = invoice.lines.data.map((l) => planFor(idOf(l.pricing?.price_details?.price as string | { id: string }) ?? "")).filter((p) => p !== "free");
    if (!plans.length) continue;
    for (const p of invoice.payments?.data ?? []) {
      for (const id of [idOf(p.payment.payment_intent), idOf(p.payment.charge)]) if (id) out.set(id, plans[0]);
    }
  }
  return out;
}

interface Source { id: string; object: string; customer?: any; payment_intent?: any; charge?: any; metadata?: Record<string, string> | null }

export function toMoneyRows(transactions: Stripe.BalanceTransaction[], plans: Map<string, string>): Pick<Money, "rows" | "otherPayments" | "otherCurrency"> {
  const rows: MoneyRow[] = [];
  const ours = new Map<string, { plan: string; customerId: string | null }>();
  let otherPayments = 0;
  let otherCurrency = 0;
  const accountFees: MoneyRow[] = [];

  // Oldest first, so a refund always finds the payment it belongs to.
  for (const t of [...transactions].sort((a, b) => a.created - b.created)) {
    const source = (t.source && typeof t.source === "object" ? t.source : null) as Source | null;
    const base = { id: t.id, at: t.created * 1000 };
    const isPayment = t.type === "charge" || t.type === "payment";
    const isRefund = ["refund", "payment_refund", "refund_failure", "payment_failure_refund"].includes(t.type);
    const isDispute = t.type === "adjustment" && source?.object === "dispute";
    const isFee = t.type === "stripe_fee" || t.type === "tax_fee";
    if (!isPayment && !isRefund && !isDispute && !isFee) continue; // payouts and holds are not income
    if (t.currency !== "usd") { otherCurrency++; continue; }

    if (isFee) {
      accountFees.push({ ...base, kind: "fee", gross: 0, fee: usd(t.fee - t.amount), plan: "", customerId: null });
      continue;
    }
    const pi = idOf(source?.payment_intent);
    if (isPayment) {
      const plan = source?.metadata?.plan === "lifetime" ? "lifetime" : plans.get(pi ?? "") ?? plans.get(source?.id ?? "");
      if (!plan) { otherPayments++; continue; }
      const mine = { plan, customerId: idOf(source?.customer) };
      for (const id of [source?.id, pi]) if (id) ours.set(id, mine);
      rows.push({ ...base, kind: "payment", gross: usd(t.amount), fee: usd(t.fee), ...mine });
      continue;
    }
    const mine = ours.get(idOf(source?.charge) ?? "") ?? ours.get(pi ?? "");
    if (!mine) continue; // a refund of a payment that was not ours
    rows.push({ ...base, kind: isRefund ? "refund" : "dispute", gross: usd(t.amount), fee: usd(t.fee), ...mine });
  }
  // Stripe's own monthly fees name no product. They are only ours when nothing else sells here.
  if (otherPayments === 0) rows.push(...accountFees);
  return { rows: rows.sort((a, b) => a.at - b.at), otherPayments, otherCurrency };
}

export function monthlyPrice(price: Pick<Stripe.Price, "unit_amount" | "recurring"> | null | undefined): number {
  const every = price?.recurring;
  if (!every || !price?.unit_amount) return 0;
  const months = { day: 12 / 365, week: 12 / 52, month: 1, year: 12 }[every.interval] * every.interval_count;
  return usd(price.unit_amount) / months;
}

export function toSubRows(subs: Stripe.Subscription[], planFor: (priceId: string) => string = planIdForPrice): SubRow[] {
  return subs.flatMap((s) => {
    const item = s.items.data[0];
    const plan = planFor(item?.price.id ?? "");
    if (plan === "free") return [];
    return [{
      id: s.id, customerId: idOf(s.customer) ?? "", plan, status: s.status,
      monthly: monthlyPrice(item.price) * (item.quantity ?? 1),
      startedAt: s.start_date * 1000,
      trialEndsAt: s.trial_end ? s.trial_end * 1000 : null,
      endedAt: s.ended_at ? s.ended_at * 1000 : null,
      cancelsAt: s.cancel_at ? s.cancel_at * 1000 : s.cancel_at_period_end ? ((item as { current_period_end?: number }).current_period_end ?? 0) * 1000 || null : null,
    }];
  });
}

const MAX_ROWS = 10000;

/** Reads the whole payment history. Read-only calls. */
export async function loadMoney(stripe: Stripe): Promise<Money> {
  const [transactions, invoices, subs] = await Promise.all([
    stripe.balanceTransactions.list({ limit: 100, expand: ["data.source"] }).autoPagingToArray({ limit: MAX_ROWS }),
    stripe.invoices.list({ limit: 100, status: "paid", expand: ["data.payments"] }).autoPagingToArray({ limit: MAX_ROWS }),
    stripe.subscriptions.list({ limit: 100, status: "all" }).autoPagingToArray({ limit: MAX_ROWS }),
  ]);
  return {
    ...toMoneyRows(transactions, planByPayment(invoices)),
    subs: toSubRows(subs),
    truncated: [transactions, invoices, subs].some((x) => x.length >= MAX_ROWS),
  };
}
