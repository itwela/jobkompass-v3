'use client'

import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import JkPublicHeader from "../jkPublicHeader";
import JkArt from "../jkArt";
import JkFooter from "../jkFooter";
import JkEnter from "../jkEnter";
import { JkTick, type JkTone } from "../jkBars";
import JkPlanCards from "../jkPlanCards";
import { COMPARE, PRICING_SUBLINE } from "../jkPlanData";
import type { JkPlanActions } from "../jkPricing";

/**
 * The pricing page, built to the D18 (1440) and M19 (390) FigCraft frames, pricing v2:
 * Free, Premium (brand blue, quarterly inside it) and Lifetime, a compare table, three
 * short answers. Checkout logic lives in JkPricing and comes in through props, so this
 * file is layout only.
 */

const ANSWERS: { q: string; a: string; tone: JkTone }[] = [
  { q: "Can I cancel?", a: "Yes. You keep access until the period ends.", tone: 2 },
  { q: "What counts as an AI document?", a: "Each resume or cover letter JobKompass writes.", tone: 3 },
  { q: "Do my jobs disappear if I downgrade?", a: "No. They stay saved. Adding new ones pauses at the limit.", tone: 4 },
];

export interface JkPricingViewProps {
  actions: JkPlanActions;
}

function Cell({ v, premium }: { v: string | boolean; premium?: boolean }) {
  if (v === true) return <Check className={cn("mx-auto size-4", premium ? "text-premium" : "text-ok")} strokeWidth={2.25} />;
  if (v === false) return <Minus className="mx-auto size-3.5 text-border-strong" />;
  return <span className={cn("text-[13.5px]", premium ? "text-foreground" : "text-muted-foreground")}>{v}</span>;
}

// D18: label column fills, then three 220px columns (Free 650, Premium 870, Lifetime 1090) and a 10px gutter.
const COMPARE_GRID = "grid grid-cols-[1fr_repeat(3,minmax(150px,220px))_10px] items-center";

function Compare() {
  return (
    <section data-enter aria-labelledby="compare-heading" className="mt-11 hidden min-[900px]:block">
      <h2 id="compare-heading" className="text-[28px] font-medium tracking-[-0.5px] text-foreground">Compare plans</h2>
      <div role="table" className="relative mt-5">
        {/* Premium column highlight. */}
        <div aria-hidden className={cn(COMPARE_GRID, "pointer-events-none absolute inset-0")}>
          <div className="jk-premium-col col-start-3 h-full rounded-[18px]" />
        </div>
        <div role="row" className={cn(COMPARE_GRID, "relative h-14")}>
          <span />
          {["Free", "Premium", "Lifetime"].map((h) => (
            <span key={h} role="columnheader" className="text-center text-[15px] font-medium text-foreground">{h}</span>
          ))}
        </div>
        {COMPARE.map((r, i) => (
          <div key={r.label} role="row" style={{ "--i": i + 1 } as React.CSSProperties} className={cn(COMPARE_GRID, "jk-enter relative h-12")}>
            {/* Row rule under the label and Free, then Lifetime; it stops 10px short of the Premium column on both sides. */}
            <span aria-hidden className={cn(COMPARE_GRID, "pointer-events-none absolute inset-x-0 top-0")}>
              <span className="col-span-2 mr-2.5 border-t border-border" />
              <span />
              <span className="ml-2.5 border-t border-border" />
            </span>
            <span role="rowheader" className="text-[14.5px] text-foreground">{r.label}</span>
            <span role="cell" className="text-center"><Cell v={r.free} /></span>
            <span role="cell" className="text-center"><Cell v={r.premium} premium /></span>
            <span role="cell" className="text-center"><Cell v={r.lifetime} /></span>
          </div>
        ))}
        <div aria-hidden className="h-1" />
      </div>
    </section>
  );
}

export default function JkPricingView({ actions }: JkPricingViewProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <JkEnter />
      <JkPublicHeader showPricing showNav overlay />
      <main className="flex-1">
        {/* Painted sea band behind the header and title, fading into the page. */}
        <section data-enter className="relative isolate" aria-labelledby="pricing-heading">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[300px] overflow-hidden lg:h-[330px]">
            <JkArt name="waves" fade="bottom" live />
            {/* D18: page colour at 30% over the painting so the header and title read clearly. */}
            <div className="absolute inset-0 bg-background/30" />
            <div className="absolute inset-x-0 bottom-0 h-[214px] bg-gradient-to-b from-transparent to-background" />
          </div>
          <div className="mx-auto max-w-[1248px] px-5 pt-[141px] sm:px-6 min-[1100px]:text-center lg:pt-[150px]">
            <h1 id="pricing-heading" style={{ "--i": 0 } as React.CSSProperties} className="jk-enter text-[34px] font-medium leading-10 tracking-[-0.8px] text-hero-ink max-[359px]:text-[29px] max-[359px]:leading-[35px] sm:text-[44px] sm:leading-[50px] lg:text-[52px] lg:leading-[62px] lg:tracking-[-1.14px]">
              Start free. Pay when <br className="lg:hidden" />the search gets busy.
            </h1>
            <p style={{ "--i": 1 } as React.CSSProperties} className="jk-enter mt-[19px] max-w-[350px] text-[15px] leading-[22px] text-muted-foreground sm:max-w-none lg:mt-[35px] lg:text-[17px] lg:leading-[26px]">
              {PRICING_SUBLINE}
            </p>
          </div>
        </section>

        <div data-enter className="mx-auto max-w-[1248px] px-5 pt-[26px] sm:px-6 lg:pt-[43px]">
          <JkPlanCards actions={actions} enterFrom={2} />

          <Compare />

          <section data-enter aria-label="Common questions" className="mt-7 border-t border-border min-[900px]:mt-[52px] min-[900px]:grid min-[900px]:grid-cols-3 min-[900px]:gap-8 min-[900px]:pt-9">
            {ANSWERS.map((x) => (
              <div key={x.q} style={{ "--i": ANSWERS.indexOf(x) } as React.CSSProperties} className="jk-enter flex gap-[13px] border-b border-border py-[22px] min-[900px]:border-0 min-[900px]:py-0">
                <JkTick tone={x.tone} className="h-11 min-[900px]:h-3.5 min-[900px]:mt-1" />
                <div>
                  <p className="text-base font-medium text-foreground">{x.q}</p>
                  <p className="mt-1 text-sm leading-[21px] text-muted-foreground">{x.a}</p>
                </div>
              </div>
            ))}
          </section>

        </div>
        {/* A subtle rule at content width starts the footer off, at every width. */}
        <div className="mx-auto mt-6 max-w-[1248px] px-5 sm:px-6 min-[900px]:mt-16">
          <div aria-hidden className="h-px bg-gradient-to-r from-transparent via-border-strong/60 to-transparent" />
        </div>
        <div className="[&>footer]:border-t-0"><JkFooter /></div>
      </main>
    </div>
  );
}
