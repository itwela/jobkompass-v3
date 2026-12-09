'use client'

import { useEffect, useState } from "react";
import { BILLING_COPY } from "@/lib/legal/copy";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { JkTick } from "./jkBars";
import JkArt from "./jkArt";
import { PLANS, PREMIUM_MONTHLY, PREMIUM_QUARTERLY, PRICING_NOTE, type Plan } from "./jkPlanData";
import type { JkPlanActions } from "./jkPricing";

/**
 * Pricing v2 plan cards (D18 / M19 pricing page, M00 / desktop landing): Free, Premium on
 * solid brand blue with the quarterly option inside it, Lifetime. One card component for
 * every place plans are sold.
 */

function PlanButton({ plan, actions, onBlue }: { plan: Plan; actions: JkPlanActions; onBlue: boolean }) {
  const loading = actions.loading === plan.action;
  return (
    <Button
      type="button"
      size="lg"
      variant="secondary"
      onClick={() => actions.onSelect(plan.action)}
      disabled={actions.disabled(plan.action)}
      aria-busy={loading || undefined}
      className={cn(
        "relative mt-[18px] h-[46px] w-full text-[14.5px]",
        onBlue
          ? "border-0 bg-premium-cta font-semibold text-premium-cta-foreground hover:bg-premium-cta/90"
          : "jk-fx jk-fx-navy bg-transparent",
      )}
    >
      <span className="relative z-[2]">{actions.label(plan.action, plan.cta)}</span>
    </Button>
  );
}

/** Quarterly billing, inside the Premium card: $13/month, billed $39 every 3 months. */
/** The trial's renewal terms, with the real date of the first charge once the page is in the browser. */
function TrialTerms() {
  const [date, setDate] = useState("the day your trial ends");
  useEffect(() => {
    const end = new Date(Date.now() + PREMIUM_MONTHLY.trialDays * 24 * 60 * 60 * 1000);
    setDate(end.toLocaleDateString("en-US", { month: "long", day: "numeric" }));
  }, []);
  return <>{BILLING_COPY.trial.replace("{date}", date)}</>;
}

function QuarterlyPanel({ actions }: { actions: JkPlanActions }) {
  const loading = actions.loading === "premium-quarterly";
  return (
    <div className="-mx-2 -mb-1.5 mt-auto pt-9">
      <div className="flex min-h-[76px] flex-wrap items-center gap-3 rounded-2xl border border-premium-foreground/35 bg-premium-pill/22 py-3 pl-[18px] pr-[18px]">
        {/* The button drops under the text when the card is too narrow for both (phones under ~380px). */}
        <div className="min-w-[170px] flex-1">
          <p className="flex items-center gap-3">
            <span className="font-mono text-[10px] font-bold uppercase tracking-[1.2px]">Quarterly</span>
            <span className="flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-premium-cta px-2.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.8px] text-premium-cta-foreground">
              Save {PREMIUM_QUARTERLY.save}
            </span>
          </p>
          <p className="mt-[9px] text-[13px] font-medium leading-[17px]">
            <span className="@min-[336px]:hidden">{PREMIUM_QUARTERLY.perMonth}/mo, {PREMIUM_QUARTERLY.price} every 3 months</span>
            <span className="hidden @min-[336px]:inline">{PREMIUM_QUARTERLY.perMonth}/month, billed {PREMIUM_QUARTERLY.price} every 3 months</span>
          </p>
          <p className="mt-1.5 text-[12px] leading-[17px] text-premium-foreground/90">{BILLING_COPY.quarterly}</p>
        </div>
        <button
          type="button"
          onClick={() => actions.onSelect("premium-quarterly")}
          disabled={actions.disabled("premium-quarterly")}
          aria-busy={loading || undefined}
          className="flex h-[34px] shrink-0 items-center justify-center rounded-full border-[1.2px] border-premium-foreground px-[18px] text-[13px] font-semibold transition-colors hover:bg-premium-foreground/10 disabled:opacity-60"
        >
          {loading ? "Opening…" : actions.label("premium-quarterly", `Buy ${PREMIUM_QUARTERLY.price}`)}
        </button>
      </div>
    </div>
  );
}

export function JkPlanCard({ plan, actions }: { plan: Plan; actions: JkPlanActions }) {
  const premium = plan.id === "premium";
  return (
    <div
      data-plan-card
      className={cn(
        "@container relative flex h-full flex-col rounded-[24px] px-6 pb-[22px] pt-4",
        premium ? "jk-premium-card" : "border border-input bg-card transition-colors hover:border-border-strong",
      )}
    >
      {premium && actions.trialEligible && (
        <span className="absolute left-1/2 top-0 flex h-[22px] -translate-x-1/2 -translate-y-1/2 items-center whitespace-nowrap rounded-full bg-premium-pill px-[15px] font-mono text-[9.5px] font-bold uppercase tracking-[0.8px] text-premium-foreground">
          3-day free trial
        </span>
      )}
      {/* The whole ship, top right, faded on every side. Not on the blue card. */}
      {plan.ship && (
        <div className="absolute right-5 top-3 size-[104px] max-[359px]:size-[84px] lg:size-[122px] lg:@max-[335px]:size-[92px]">
          <JkArt name={plan.ship} variant="spot" live hoverHost="[data-plan-card]" />
        </div>
      )}

      <p className={cn("relative flex items-center gap-[11px] text-[15px] text-foreground", premium ? "font-semibold text-premium-foreground" : "font-medium")}>
        <JkTick tone={plan.tone} className={cn("h-3.5", premium && "bg-premium-foreground")} />
        {plan.name}
      </p>
      <p className="relative mt-2 flex items-baseline gap-2.5">
        <span className={cn("text-[44px] font-medium leading-[52px] tracking-[-1.2px]", premium ? "text-premium-foreground" : "text-foreground")}>{plan.price}</span>
        {plan.unit && <span className={cn("font-mono text-xs", premium ? "text-premium-foreground/85" : "text-subtle-foreground")}>{plan.unit}</span>}
      </p>
      <p className={cn("relative mt-0.5 text-[13.5px]", premium ? "font-medium text-premium-foreground/90" : "text-muted-foreground")}>
        {plan.description}
      </p>

      <PlanButton plan={plan} actions={actions} onBlue={premium} />
      {plan.id !== "free" && (
        <p className={cn("relative mt-3 text-[12.5px] leading-[18px]", premium ? "text-premium-foreground/90" : "text-muted-foreground")}>
          {plan.id === "lifetime" ? BILLING_COPY.lifetime : actions.trialEligible ? <TrialTerms /> : BILLING_COPY.monthly}
        </p>
      )}

      <div className={cn("relative mt-6 border-t pt-[18px]", premium ? "border-premium-foreground/30" : "border-border")}>
        <p className={cn("font-mono text-[10px] uppercase tracking-[1.2px]", premium ? "font-semibold text-premium-foreground" : "font-medium text-subtle-foreground")}>{plan.eyebrow}</p>
        <ul className="mt-[9px] space-y-[9px]">
          {plan.features.map((f) => (
            <li key={f} className={cn("flex items-center gap-[10px] text-[13.5px] leading-[19px]", premium ? "font-medium text-premium-foreground" : "text-foreground")}>
              <Check className={cn("size-[13px] shrink-0", premium ? "text-premium-foreground" : "text-ok")} strokeWidth={2.5} />
              {f}
            </li>
          ))}
        </ul>
        {plan.missing.length > 0 && (
          <>
            <p className="mt-6 font-mono text-[10px] font-medium uppercase tracking-[1.2px] text-subtle-foreground">Not included:</p>
            <ul className="mt-1.5 space-y-[9px]">
              {plan.missing.map((f) => (
                <li key={f} className="flex items-center gap-[10px] text-[13.5px] leading-[19px] text-subtle-foreground">
                  <Minus className="size-[13px] shrink-0 text-border-strong" strokeWidth={2} />
                  {f}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {premium && <QuarterlyPanel actions={actions} />}
    </div>
  );
}

/** Phones and narrow screens stack the pick first (M19 / M00): Premium, Lifetime, Free. */
const STACK_ORDER = ["premium", "lifetime", "free"] as const;

interface JkPlanCardsProps {
  actions: JkPlanActions;
  /** "center": the pricing page note is centred on wide screens. "start": the landing keeps it left. */
  align?: "center" | "start";
  /** Index offset for the jk-enter stagger, when the page uses it. */
  enterFrom?: number;
  className?: string;
}

/** The three cards and the note under them. Three columns from 1100px, stacked below that. */
export default function JkPlanCards({ actions, align = "center", enterFrom, className }: JkPlanCardsProps) {
  const enter = (i: number) => (enterFrom === undefined ? {} : { className: "jk-enter", style: { "--i": enterFrom + i } as React.CSSProperties });
  const byId = (id: string) => PLANS.find((p) => p.id === id)!;
  return (
    <div className={className}>
      <div className="grid gap-4 min-[1100px]:hidden">
        {STACK_ORDER.map((id, i) => (
          <div key={id} {...enter(i)} className={cn("w-full max-w-[600px]", enter(i).className)}>
            <JkPlanCard plan={byId(id)} actions={actions} />
          </div>
        ))}
      </div>
      <div className="hidden grid-cols-3 gap-4 min-[1100px]:grid">
        {PLANS.map((plan, i) => (
          <div key={plan.id} {...enter(i)}>
            <JkPlanCard plan={plan} actions={actions} />
          </div>
        ))}
      </div>
      <p
        className={cn(
          "mt-[18px] font-mono text-[9px] uppercase leading-4 tracking-[1.2px] text-subtle-foreground lg:mt-[30px] lg:text-[10px]",
          align === "center" ? "min-[1100px]:text-center" : "lg:text-[11px] lg:tracking-[1.5px]",
        )}
      >
        {PRICING_NOTE}
      </p>
    </div>
  );
}
