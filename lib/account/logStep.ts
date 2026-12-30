/**
 * Browser side of the account activity log (convex/accountEventsModel.ts).
 *
 * Setup steps are the account's own record and are always kept: the privacy policy says so.
 * Presses are analytics tied to an account, so they are sent only after the person accepts it.
 */
import { EVENTS, type AccountEventName, type SignupProblem } from "@/convex/accountEventsModel";
import { analyticsModeInBrowser } from "@/lib/analytics/privacy";

function post(body: Record<string, string | undefined>): void {
  try {
    // keepalive: still sent when the press leads to another page or closes the tab.
    void fetch("/api/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => undefined);
  } catch {
    // Never in the way of what the person was doing.
  }
}

export function logStep(event: AccountEventName, detail?: string): void {
  if (typeof window === "undefined") return;
  if (EVENTS[event].kind === "press" && analyticsModeInBrowser() !== "full") return;
  post({ event, detail });
}

/** The sign-up form failed. A count per day with no one attached, so it is sent before the card is answered too, but not after a decline. */
export function logSignupProblem(reason: SignupProblem): void {
  if (typeof window === "undefined" || analyticsModeInBrowser() === "off") return;
  post({ signupProblem: reason });
}
