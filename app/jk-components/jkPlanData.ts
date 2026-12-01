/**
 * The plans as the pricing page, landing, upgrade modal and Settings show them (pricing v2,
 * Dec 2026: Free / Premium monthly or quarterly / Lifetime). Plain data: no React, so any
 * component can import it without an import cycle.
 *
 * Limits come from convex/plans.ts (what the server enforces). Prices must match the
 * Stripe prices in lib/billing/catalog.ts.
 */
import { PLAN_SPECS, type PlanId } from "@/convex/plans";
import type { CheckoutPlan } from "@/lib/billing/catalog";
import type { JkArtName } from "./jkArt";
import type { JkTone } from "./jkBars";

/** What a plan button does: "free" goes to the app, the rest open checkout. */
export type PlanAction = "free" | CheckoutPlan;

export interface Plan {
  id: "free" | "premium" | "lifetime";
  name: string;
  price: string;
  /** Next to the price: "/month", "one-time". */
  unit: string;
  description: string;
  /** The card's button. */
  action: PlanAction;
  cta: string;
  eyebrow: string;
  features: string[];
  /** Listed under "Not included:". */
  missing: string[];
  tone: JkTone;
  /** Ship painting in the card's corner (none on the blue Premium card). */
  ship?: JkArtName;
}

export const PREMIUM_MONTHLY = { price: "$19.99", trialDays: 3 } as const;
export const PREMIUM_QUARTERLY = { price: "$39", perMonth: "$13", save: "35%" } as const;
export const LIFETIME_PRICE = "$99";

const free = PLAN_SPECS.free;
const premium = PLAN_SPECS.premium;
const lifetime = PLAN_SPECS.lifetime;

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    unit: "",
    description: "For trying it out",
    action: "free",
    cta: "Get started",
    eyebrow: "Free includes:",
    features: [`${free.documentsPerMonth} AI documents a month`, `Track up to ${free.jobsLimit} jobs`, "Interview Prep", "Jake template", "Unlimited edits"],
    missing: ["Chrome extension"],
    tone: 1,
    ship: "ship1",
  },
  {
    id: "premium",
    name: "Premium",
    price: PREMIUM_MONTHLY.price,
    unit: "/month",
    description: "For an active job search",
    action: "premium-monthly",
    cta: `Start ${PREMIUM_MONTHLY.trialDays}-day free trial`,
    eyebrow: "Everything in Free, plus:",
    features: [
      `${premium.documentsPerMonth} AI documents a month`,
      "Our strongest resume writer",
      "Unlimited tracked jobs",
      "Chrome extension",
      "Access to all templates",
      "Performance insights",
      "jk CLI and agent access",
      "Priority support",
    ],
    missing: [],
    tone: 4,
  },
  {
    id: "lifetime",
    name: "Lifetime",
    price: LIFETIME_PRICE,
    unit: "one-time",
    description: "Pay once, keep it for every search",
    action: "lifetime",
    cta: `Buy once for ${LIFETIME_PRICE}`,
    eyebrow: "Everything in Free, plus:",
    features: [
      `${lifetime.documentsPerMonth} AI documents a month`,
      "Our strongest resume writer",
      "Unlimited tracked jobs",
      "Chrome extension",
      "Access to all templates",
      "Performance insights",
    ],
    missing: ["jk CLI and agent access", "Priority support"],
    tone: 3,
    ship: "ship3",
  },
];

export const PRICING_SUBLINE = "Free to start. Premium by the month or the quarter, or pay once for Lifetime.";
export const PRICING_NOTE = "Every plan includes unlimited edits · Cancel Premium anytime · Lifetime never renews";

type Cell = string | boolean;
/** The compare table (D18), Free / Premium / Lifetime. */
export const COMPARE: { label: string; free: Cell; premium: Cell; lifetime: Cell }[] = [
  { label: "Price", free: "$0", premium: `${PREMIUM_MONTHLY.price} a month`, lifetime: `${LIFETIME_PRICE} once` },
  { label: "Or by the quarter", free: false, premium: `${PREMIUM_QUARTERLY.price} every 3 months`, lifetime: false },
  { label: "Free trial", free: false, premium: `${PREMIUM_MONTHLY.trialDays} days`, lifetime: false },
  { label: "AI documents", free: `${free.documentsPerMonth} a month`, premium: `${premium.documentsPerMonth} a month`, lifetime: `${lifetime.documentsPerMonth} a month` },
  { label: "Resume writer", free: "Standard", premium: "Strongest", lifetime: "Strongest" },
  { label: "Tracked jobs", free: String(free.jobsLimit), premium: "Unlimited", lifetime: "Unlimited" },
  { label: "Resume templates", free: "Jake", premium: "All templates", lifetime: "All templates" },
  { label: "Unlimited edits", free: true, premium: true, lifetime: true },
  { label: "Interview Prep", free: true, premium: true, lifetime: true },
  { label: "Chrome extension", free: false, premium: true, lifetime: true },
  { label: "Performance insights", free: false, premium: true, lifetime: true },
  { label: "jk CLI and agent access", free: false, premium: true, lifetime: false },
  { label: "Priority support", free: false, premium: true, lifetime: false },
];

/** What Settings shows as the price of the plan someone is on, for the plans on sale and the old ones. */
export const BILLING_PRICE: Record<PlanId, string> = {
  free: "",
  premium: `${PREMIUM_MONTHLY.price} a month`,
  "premium-quarterly": `${PREMIUM_QUARTERLY.price} every 3 months`,
  lifetime: `${LIFETIME_PRICE} once`,
  starter: "$2.99 for 7 days",
  plus: "$9.99 a month",
  "plus-annual": "$89.99 a year",
  pro: "$19.99 a month",
  "pro-annual": "$179.99 a year",
};
