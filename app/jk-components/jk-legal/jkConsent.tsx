"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/next";
import { Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setAnalyticsConsent } from "@/lib/analytics/client";
import { CONSENT_EVENT, hasBrowserPrivacySignal, hasRefusedTracking, readBrowserTrackingSignals, type ConsentAnswer } from "@/lib/analytics/privacy";
import { CONSENT_COPY } from "@/lib/legal/copy";
import "./jkLegal.css";

type ConsentState = { ready: boolean; answer: ConsentAnswer; signal: boolean };

/** The visitor's current answer, kept in step across tabs and components. */
function useConsent(): ConsentState & { choose: (granted: boolean) => void } {
  const [state, setState] = useState<ConsentState>({ ready: false, answer: "unset", signal: false });

  useEffect(() => {
    const read = () => {
      const signals = readBrowserTrackingSignals();
      const answer: ConsentAnswer = signals.optOut === "1" ? "declined" : signals.consent ?? "unset";
      setState({ ready: true, answer, signal: hasBrowserPrivacySignal(signals) });
    };
    read();
    window.addEventListener(CONSENT_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(CONSENT_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);

  const choose = useCallback((granted: boolean) => setAnalyticsConsent(granted), []);
  return { ...state, choose };
}

/**
 * The card shown until a visitor answers. Analytics stays off until they accept.
 * Not shown when the browser already sent a privacy signal: that is a "no".
 * Both buttons look the same on purpose, so neither answer is pushed.
 */
export function JkConsentBanner() {
  const { ready, answer, signal, choose } = useConsent();
  if (!ready || signal || answer !== "unset") return null;

  return (
    <section role="region" aria-label={CONSENT_COPY.bannerTitle} className="jk-consent jk-step-glow">
      <p className="jk-eyebrow text-[color:var(--tone-ink)]">{CONSENT_COPY.bannerTitle}</p>
      <p className="mt-2.5 text-[14px] leading-[21px] text-muted-foreground">{CONSENT_COPY.bannerBody}</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Button type="button" variant="secondary" onClick={() => choose(false)} className="h-10 border-input bg-card text-[14px] hover:bg-accent">{CONSENT_COPY.bannerDecline}</Button>
        <Button type="button" variant="secondary" onClick={() => choose(true)} className="h-10 border-input bg-card text-[14px] hover:bg-accent">{CONSENT_COPY.bannerAccept}</Button>
      </div>
      <Link href="/privacy-choices" className="mt-3 inline-block text-[12.5px] leading-[18px] text-muted-foreground underline decoration-border-strong underline-offset-[3px] transition-colors hover:text-foreground">{CONSENT_COPY.bannerMore}</Link>
    </section>
  );
}

/** Vercel's cookie-free visit counter. It sends nothing once a visitor or their browser has said no. */
export function JkVercelAnalytics() {
  return <Analytics beforeSend={(event) => (hasRefusedTracking(readBrowserTrackingSignals()) ? null : event)} />;
}

function Switch({ on, locked, label, onChange }: { on: boolean; locked?: boolean; label: string; onChange?: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={locked} onClick={() => onChange?.(!on)} className={cn("jk-switch", on && "is-on")}>
      <span aria-hidden className="jk-switch-knob">{locked && <Lock className="size-2.5" strokeWidth={2.5} />}</span>
    </button>
  );
}

/** The controls on the privacy choices page. A change applies the moment the switch moves. */
export function JkPrivacyChoices() {
  const { ready, answer, signal, choose } = useConsent();
  const [saved, setSaved] = useState(false);
  const on = ready && !signal && answer === "granted";

  const change = (next: boolean) => {
    choose(next);
    setSaved(true);
  };

  return (
    <div className="choices">
      <div className="choice">
        <div>
          <h2>{CONSENT_COPY.choiceNeededTitle}</h2>
          <p>{CONSENT_COPY.choiceNeededBody}</p>
        </div>
        <Switch on locked label={CONSENT_COPY.choiceNeededTitle} />
      </div>
      <div className="choice">
        <div>
          <h2>{CONSENT_COPY.choiceAnalyticsTitle}</h2>
          <p>{CONSENT_COPY.choiceAnalyticsBody}</p>
          {ready && signal && <p className="signal">{CONSENT_COPY.choiceSignalOn}</p>}
        </div>
        <Switch on={on} locked={!ready || signal} label={CONSENT_COPY.choiceAnalyticsTitle} onChange={change} />
      </div>
      <p className="saved" role="status" aria-live="polite">
        {saved && (<><Check aria-hidden /> {CONSENT_COPY.choiceSaved}</>)}
      </p>
    </div>
  );
}
