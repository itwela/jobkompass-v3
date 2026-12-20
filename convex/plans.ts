/**
 * Plans: what each plan id unlocks and how much it allows. Every paywall and
 * every usage limit in the app reads this module.
 *
 * Deliberately free of Convex imports: this is loaded by Convex functions, by
 * Next.js route handlers, by the browser, and by vitest, so it must stay plain
 * TypeScript.
 *
 * Sold since pricing v2 (Dec 2026): Free, Premium (monthly or quarterly) and
 * Lifetime (one payment). The older ids stay so existing subscription rows keep
 * resolving: starter (the 7-day pass), plus / plus-annual, pro / pro-annual.
 * Pro was renamed Premium: same price, same limits, same rank.
 */

export type PlanRank = 0 | 1 | 2 | 3;

export const RANK_FREE = 0 as const;
/** The old 7-Day Starter pass. No longer sold. */
export const RANK_STARTER = 1 as const;
/** Lifetime (and the old Plus): Chrome extension, search, every template, performance insights. */
export const RANK_LIFETIME = 2 as const;
/** Premium (and the old Pro): everything Lifetime has, plus the jk CLI and priority support. */
export const RANK_PREMIUM = 3 as const;

export interface PlanSpec {
  rank: PlanRank;
  /** What the person sees as their plan name. */
  name: string;
  documentsPerMonth: number;
  /** null = unlimited. */
  jobsLimit: number | null;
}

export const PLAN_SPECS = {
  free: { rank: RANK_FREE, name: "Free", documentsPerMonth: 2, jobsLimit: 10 },
  premium: { rank: RANK_PREMIUM, name: "Premium", documentsPerMonth: 180, jobsLimit: null },
  "premium-quarterly": { rank: RANK_PREMIUM, name: "Premium", documentsPerMonth: 180, jobsLimit: null },
  lifetime: { rank: RANK_LIFETIME, name: "Lifetime", documentsPerMonth: 60, jobsLimit: null },
  // No longer sold. Kept so people already on them keep what they pay for.
  starter: { rank: RANK_STARTER, name: "Starter", documentsPerMonth: 10, jobsLimit: 100 },
  plus: { rank: RANK_LIFETIME, name: "Plus", documentsPerMonth: 60, jobsLimit: 100 },
  "plus-annual": { rank: RANK_LIFETIME, name: "Plus", documentsPerMonth: 60, jobsLimit: 100 },
  pro: { rank: RANK_PREMIUM, name: "Premium", documentsPerMonth: 180, jobsLimit: null },
  "pro-annual": { rank: RANK_PREMIUM, name: "Premium", documentsPerMonth: 180, jobsLimit: null },
} as const satisfies Record<string, PlanSpec>;

export type PlanId = keyof typeof PLAN_SPECS;

export const LIFETIME_PLAN_ID = "lifetime" satisfies PlanId;

/** The shape read off a `subscriptions` row. Loose on purpose so callers can pass raw docs. */
export interface PlanSubscriptionLike {
  planId?: string | null;
  status?: string | null;
  /** Set when the person bought Lifetime. Survives a Premium subscription written over the same row. */
  lifetimePurchasedAt?: number | null;
  /** End of the paid (or trial) period, in ms. Kept current by the Stripe webhook. */
  currentPeriodEnd?: number | null;
}

/** "Pro-Annual" -> "pro-annual"; anything unknown -> "free". */
export function normalizePlanId(planId?: string | null): PlanId {
  const id = (planId ?? "free").toLowerCase();
  return Object.prototype.hasOwnProperty.call(PLAN_SPECS, id) ? (id as PlanId) : "free";
}

const ACTIVE_STATUSES = new Set(["active", "trialing"]);

/**
 * How long past the end of its period a subscription row is still honored.
 *
 * - `past_due` counts as live for this long after `currentPeriodEnd`: a failed card retry
 *   should not kill someone's access for the days Stripe spends retrying, but it must not
 *   stay paid forever either.
 * - A `trialing` row whose period ended longer ago than this is not live: the trial either
 *   converted (a webhook would have said so) or lapsed.
 * - An `active` row is trusted whatever its period says. A missed renewal webhook must not
 *   demote a paying customer; cancellation arrives as its own status change.
 */
export const SUBSCRIPTION_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/** The row's period end, when it has a usable one. Old rows without it are not time-bound. */
function periodEndOf(sub: PlanSubscriptionLike | null | undefined): number | null {
  const end = sub?.currentPeriodEnd;
  return typeof end === "number" && Number.isFinite(end) && end > 0 ? end : null;
}

/**
 * True when the row's subscription (not Lifetime) is live at `now`. Lifetime is never
 * time-bound: see hasLifetime.
 */
export function hasLiveSubscription(sub: PlanSubscriptionLike | null | undefined, now: number = Date.now()): boolean {
  const id = normalizePlanId(sub?.planId);
  if (id === "free" || id === LIFETIME_PLAN_ID) return false;
  const status = (sub?.status ?? "").toLowerCase();
  const end = periodEndOf(sub);
  const graceOver = end !== null && now > end + SUBSCRIPTION_GRACE_MS;
  // An empty status on a paid plan is honored: older subscription rows were
  // written without one.
  if (status === "" || status === "active") return true;
  if (graceOver) return false;
  if (ACTIVE_STATUSES.has(status)) return true;
  // past_due: only within the grace. A row with no period end gets none.
  return status === "past_due" && end !== null;
}

export function hasLifetime(sub: PlanSubscriptionLike | null | undefined): boolean {
  return normalizePlanId(sub?.planId) === LIFETIME_PLAN_ID || typeof sub?.lifetimePurchasedAt === "number";
}

function jobsRoom(limit: number | null): number {
  return limit === null ? Number.POSITIVE_INFINITY : limit;
}

/** The plan that gives more: higher rank, then more documents, then more jobs. Ties keep `a`. */
function better(a: PlanId, b: PlanId): PlanId {
  const x = PLAN_SPECS[a];
  const y = PLAN_SPECS[b];
  if (x.rank !== y.rank) return x.rank > y.rank ? a : b;
  if (x.documentsPerMonth !== y.documentsPerMonth) return x.documentsPerMonth > y.documentsPerMonth ? a : b;
  return jobsRoom(y.jobsLimit) > jobsRoom(x.jobsLimit) ? b : a;
}

/**
 * The plan someone is entitled to right now: their live subscription, their
 * Lifetime purchase, whichever gives more, or Free.
 */
export function effectivePlanId(sub: PlanSubscriptionLike | null | undefined): PlanId {
  const lifetime = hasLifetime(sub);
  if (hasLiveSubscription(sub)) {
    const id = normalizePlanId(sub?.planId);
    return lifetime ? better(id, LIFETIME_PLAN_ID) : id;
  }
  return lifetime ? LIFETIME_PLAN_ID : "free";
}

export function planRank(sub: PlanSubscriptionLike | null | undefined): PlanRank {
  return PLAN_SPECS[effectivePlanId(sub)].rank;
}

export function meetsTier(
  sub: PlanSubscriptionLike | null | undefined,
  minRank: PlanRank
): boolean {
  return planRank(sub) >= minRank;
}

/** Monthly AI documents and tracked jobs for the plan someone is on right now. */
export function planLimits(sub: PlanSubscriptionLike | null | undefined): PlanSpec {
  return PLAN_SPECS[effectivePlanId(sub)];
}

/** The name of the plan someone is on right now ("Free", "Premium", "Lifetime", …). */
export function planName(sub: PlanSubscriptionLike | null | undefined): string {
  return PLAN_SPECS[effectivePlanId(sub)].name;
}

/** The old Pro ids: the only plans whose job limit never drops back (see hasProPlanEver). */
const NEVER_DEMOTES_JOBS = new Set<PlanId>(["pro", "pro-annual"]);

/**
 * The pre-existing "Pro never demotes" rule, kept for people who paid for the old Pro:
 * they keep unlimited jobs even after the subscription lapses.
 *
 * Not extended to Premium: Premium has a 3-day free trial, so a lapsed Premium row may
 * never have paid, and a cancelled trial must not keep unlimited jobs. Lapsed Premium
 * follows the pricing page: jobs stay saved, adding new ones pauses at the Free limit.
 *
 * This intentionally ignores `status` and therefore disagrees with `planRank`.
 * That divergence is the point: job limits forgive a lapsed Pro, paywalls do not.
 * Do not "reconcile" these two functions.
 */
export function hasProPlanEver(sub: PlanSubscriptionLike | null | undefined): boolean {
  return NEVER_DEMOTES_JOBS.has(normalizePlanId(sub?.planId));
}

/** The job limit to enforce, and the plan it comes from. */
export function jobLimitFor(sub: PlanSubscriptionLike | null | undefined): { planId: PlanId; limit: number | null } {
  if (hasProPlanEver(sub)) return { planId: normalizePlanId(sub?.planId), limit: null };
  const planId = effectivePlanId(sub);
  return { planId, limit: PLAN_SPECS[planId].jobsLimit };
}

/**
 * The plan to name when something needs a rank, for "needs …" and "requires …"
 * copy. Lifetime unlocks everything below the jk CLI, so it is named alongside
 * Premium there.
 */
export function requiredPlanLabel(minRank: PlanRank): string {
  if (minRank === RANK_FREE) return "Free";
  return minRank >= RANK_PREMIUM ? "Premium" : "Premium or Lifetime";
}

/** Short form of requiredPlanLabel for badges: "Free" or "Premium". */
export function requiredPlanBadge(minRank: PlanRank): string {
  return minRank === RANK_FREE ? "Free" : "Premium";
}
