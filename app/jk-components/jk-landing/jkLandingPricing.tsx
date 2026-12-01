'use client'

import JkPlanCards from "../jkPlanCards";
import { PRICING_SUBLINE } from "../jkPlanData";
import { useJkPlanActions } from "../jkPricing";
import { LandingContainer, Reveal, SectionHeading } from "./jkLandingShell";

/** Landing pricing (desktop landing / M00), pricing v2: the same cards as /pricing, with real checkout. */
export default function JkLandingPricing() {
  const actions = useJkPlanActions("pricing", { signupCta: true });
  return (
    <section id="pricing" className="scroll-mt-24 lg:border-t lg:border-border lg:py-28" aria-labelledby="pricing-heading">
      <LandingContainer>
        <SectionHeading id="pricing-heading" title={<>Start free. Pay when <br className="lg:hidden" />the search gets busy.</>} className="mb-3.5 lg:mb-4" />
        <Reveal>
          <p className="max-w-[350px] text-[15px] leading-[22px] text-muted-foreground sm:max-w-none lg:text-[17px] lg:leading-[26px]">{PRICING_SUBLINE}</p>
          <JkPlanCards actions={actions} align="start" className="mt-[26px] lg:mt-[33px]" />
        </Reveal>
      </LandingContainer>
    </section>
  );
}
