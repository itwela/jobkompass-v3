/**
 * Every kind of email JobKompass sends: its name on /admin and what makes it go out.
 * Pure code, shared by the senders, the log (convex/emailLog.ts) and the Emails view.
 */
export type EmailGroup = "customer" | "account" | "you";

export const EMAIL_KINDS = {
  welcome: { name: "Welcome", group: "customer", when: "Right after someone makes an account" },
  returning: { name: "JobKompass has been rebuilt", group: "customer", when: "An older account has been away for 7 days. Sent once" },
  no_resume: { name: "Try an example first", group: "customer", when: "Two days after joining, if they never added a resume" },
  no_job: { name: "Try it on one job", group: "customer", when: "Three days after joining, if they added a resume but never had one written for a job" },
  quiet: { name: "How is the search going", group: "customer", when: "Someone who had a resume written has been away for 30 days" },
  reset_code: { name: "Password reset code", group: "account", when: "Someone asks to reset their password" },
  email_code: { name: "Email confirmation code", group: "account", when: "Someone verifies or changes their email in Settings" },
  email_changed: { name: "Your email was changed", group: "account", when: "After a change, to the old address" },
  account_deleted: { name: "Your account was deleted", group: "account", when: "After someone deletes their account" },
  alert_joined: { name: "New account", group: "you", when: "Someone joins. At most 20 an hour" },
  alert_step: { name: "Something broke for a person", group: "you", when: "JobKompass fails at a step. At most one an hour for each step" },
  alert_ai: { name: "AI is down", group: "you", when: "OpenRouter refuses the key, or several calls fail in half an hour" },
  alert_credit: { name: "AI credit is low", group: "you", when: "Less than $5 is left. At most once a day" },
} as const satisfies Record<string, { name: string; group: EmailGroup; when: string }>;

export type EmailKind = keyof typeof EMAIL_KINDS;
export const isEmailKind = (k: unknown): k is EmailKind => typeof k === "string" && Object.prototype.hasOwnProperty.call(EMAIL_KINDS, k);

/** What a sender says about an email so the log can answer "who and why". */
export interface EmailAbout {
  kind: EmailKind;
  /** One sentence: what made this one go out. Never what a person typed. */
  why: string;
  /** The account it went to. Looked up from the address when left out. */
  userId?: string;
  /** For an alert to us: the account it is about, so the row goes when that account does. */
  aboutId?: string;
}

/** Codes and "stop these emails" links work for whoever holds them, so they are never stored. */
export function maskSecrets(text: string): string {
  return text.replace(/\b\d{8}\b/g, "••••••••").replace(/([?&]t=)[0-9a-f]{16,}/gi, "$1••••");
}

/** What Resend reports after it takes an email, worst last. A later, lesser report never hides a worse one. */
export const DELIVERY = ["delayed", "delivered", "failed", "suppressed", "bounced", "complained"] as const;
export type Delivery = (typeof DELIVERY)[number];
const EVENT: Record<string, Delivery> = {
  "email.delivery_delayed": "delayed", "email.delivered": "delivered", "email.failed": "failed",
  "email.suppressed": "suppressed", "email.bounced": "bounced", "email.complained": "complained",
};
export const deliveryOf = (event: unknown): Delivery | null => (typeof event === "string" ? EVENT[event] ?? null : null);
export const isWorse = (next: Delivery, now: string | undefined) => DELIVERY.indexOf(next) > DELIVERY.indexOf(now as Delivery);

/** The one word shown for an email. `bad` means it did not reach them, or they reported it. */
export function emailOutcome(e: { ok: boolean; delivery?: string }): { text: string; bad: boolean } {
  if (!e.ok) return { text: "Did not send", bad: true };
  switch (e.delivery) {
    case "delivered": return { text: "Arrived", bad: false };
    case "delayed": return { text: "Delayed", bad: false };
    case "bounced": return { text: "Bounced", bad: true };
    case "complained": return { text: "Marked as spam", bad: true };
    case "suppressed": return { text: "Blocked, bounced before", bad: true };
    case "failed": return { text: "Did not arrive", bad: true };
    default: return { text: "Sent", bad: false };
  }
}

const enc = new TextEncoder();
/** Checks that a report came from Resend (Svix signing: HMAC-SHA256 over id.time.body). */
export async function isFromResend(secret: string, headers: { id: string | null; time: string | null; signature: string | null }, body: string, now: number): Promise<boolean> {
  const { id, time, signature } = headers;
  if (!id || !time || !signature || !/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300) return false;
  let raw: Uint8Array<ArrayBuffer>;
  try { raw = Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) => c.charCodeAt(0)); } catch { return false; }
  if (!raw.length) return false;
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const part of signature.split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    try {
      if (await crypto.subtle.verify("HMAC", key, Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)), enc.encode(`${id}.${time}.${body}`))) return true;
    } catch { /* not base64 */ }
  }
  return false;
}
