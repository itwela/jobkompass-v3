/**
 * What the Upgrade modal (D15 / M17) says for a given locked feature: the headline that
 * names the feature, what Premium adds over the current plan ("180 AI documents a month,
 * up from 2"), and whether to offer Lifetime beside it. Pure so it can be tested; limits
 * come from convex/plans.ts, prices from app/jk-components/jkPricing.tsx.
 *
 * Pricing v2: Premium is the plan the modal sells. Lifetime ($99 once) is offered as the
 * "or pay once" line whenever it would unlock the feature too (everything but the jk CLI).
 */
import { normalizePlanId, PLAN_SPECS, RANK_LIFETIME, RANK_PREMIUM } from "@/convex/plans";

export type JkPaidTarget = "premium";

export interface JkUpgradeOffer {
  /** Plan to offer, or null when the person already has the most there is. */
  target: JkPaidTarget | null;
  headline: string;
  /** Plan name for "You are on {current}." */
  currentName: string;
  adds: string[];
  /** Offer "Or pay once for Lifetime" too: Lifetime unlocks this and the person doesn't have it. */
  lifetime: boolean;
}

const PREMIUM = PLAN_SPECS.premium;

/** "plus-annual" stays "plus"; unknown ids are "free". Kept for callers that show plan names. */
export function basePlanId(planId?: string | null): string {
  return normalizePlanId(planId);
}

export function planName(planId?: string | null): string {
  return PLAN_SPECS[normalizePlanId(planId)].name;
}

function addsOverCurrent(current: (typeof PLAN_SPECS)[keyof typeof PLAN_SPECS], cliFirst: boolean): string[] {
  const docs = current.documentsPerMonth < PREMIUM.documentsPerMonth
    ? `${PREMIUM.documentsPerMonth} AI documents a month, up from ${current.documentsPerMonth}`
    : null;
  const jobs = current.jobsLimit === null ? null : `Unlimited tracked jobs, up from ${current.jobsLimit}`;
  if (current.rank >= RANK_LIFETIME) {
    // Lifetime (or the old Plus): Premium adds the CLI, more documents, priority support.
    return ["jk CLI and agent access", docs, jobs, "Priority support"].filter(Boolean) as string[];
  }
  return [
    cliFirst ? "jk CLI and agent access" : null,
    docs,
    jobs,
    "Access to all templates",
    "Chrome extension",
    "Search across your jobs, documents and chats",
  ].filter(Boolean) as string[];
}

/**
 * @param feature   the feature that was blocked, as the callers name it ("Job tracking",
 *                  "AI-generated documents", "Search functionality", "jk CLI", "Mar resume template" …)
 * @param currentPlanId the plan the person is on now (useSubscription().planId)
 */
export function upgradeOffer(feature: string, currentPlanId: string | null | undefined): JkUpgradeOffer {
  const currentId = normalizePlanId(currentPlanId);
  const current = PLAN_SPECS[currentId];
  const currentName = current.name;
  const onPremium = current.rank >= RANK_PREMIUM;
  const f = feature.toLowerCase();
  const isCli = f.includes("cli") || f.includes("agent");
  // Lifetime unlocks everything except the CLI; offer it to anyone below it.
  const lifetime = !isCli && current.rank < RANK_LIFETIME;

  if (onPremium) {
    const headline = f.includes("document")
      ? `You've used this month's ${current.documentsPerMonth} AI documents`
      : f.includes("job") && current.jobsLimit !== null
        ? "You've reached your job limit"
        : `You're on ${currentName}`;
    return { target: null, headline, currentName, adds: [], lifetime: false };
  }

  let headline: string;
  if (f === "" || f === "plans") headline = "Upgrade to Premium";
  else if (isCli) headline = "The jk CLI is part of Premium";
  else if (f.includes("extension")) headline = "The Chrome extension is part of Premium";
  else if (f.includes("search")) headline = "Search is part of Premium";
  else if (f.includes("template")) {
    const name = feature.replace(/^the\s+/i, "").replace(/\s*resume template/i, "").replace(/\s*template/i, "").trim();
    headline = `The ${name} template is part of Premium`;
  } else if (f.includes("document")) headline = `${PREMIUM.documentsPerMonth} AI documents a month with Premium`;
  else if (f.includes("job")) headline = "Track every job with Premium";
  else headline = `${feature} is part of Premium`;

  return { target: "premium", headline, currentName, adds: addsOverCurrent(current, isCli), lifetime };
}

/** "Nov 19" — the day a trial that starts now ends. */
export function trialEndLabel(days: number, now: Date = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "$179.99" -> 179.99 */
export function priceNumber(price: string): number {
  return Number(price.replace(/[^0-9.]/g, ""));
}

export function formatUsd(n: number): string {
  return `$${n.toFixed(2)}`;
}
