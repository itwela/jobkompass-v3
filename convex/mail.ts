/**
 * Sends one plain-text email through Resend (actions only) and writes it in the log /admin
 * shows (convex/emailLog.ts). Every email goes through here, so none can go out unseen.
 * AUTH_RESEND_KEY, AUTH_RESEND_FROM.
 */
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { maskSecrets, type EmailAbout } from "./emailLogModel";

export interface MailInput { to: string; subject: string; text: string; from?: string; replyTo?: string; headers?: Record<string, string> }

async function post(input: MailInput, apiKey: string | undefined): Promise<{ ok: boolean; httpStatus?: number; providerId?: string }> {
  if (!apiKey) { console.error("[Mail] AUTH_RESEND_KEY is not set"); return { ok: false }; }
  const from = input.from || process.env.AUTH_RESEND_FROM || "JobKompass <noreply@myjobkompass.com>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.text, ...(input.replyTo ? { reply_to: input.replyTo } : {}), ...(input.headers ? { headers: input.headers } : {}) }),
    });
    if (!res.ok) { console.error(`[Mail] Resend answered ${res.status}`); return { ok: false, httpStatus: res.status }; }
    // Taken. A reply that cannot be read must not turn this into "not sent" and a second email.
    let id: unknown;
    try { id = ((await res.json()) as { id?: unknown } | null)?.id; } catch { /* no id: delivery reports cannot be matched */ }
    return { ok: true, httpStatus: res.status, providerId: typeof id === "string" ? id : undefined };
  } catch (error) {
    console.error("[Mail] Send failed", error instanceof Error ? error.name : "");
    return { ok: false };
  }
}

/** True when Resend took it. A log that fails to write never stops or repeats an email. */
export async function sendMail(ctx: Pick<ActionCtx, "runMutation"> | null, input: MailInput, about: EmailAbout, apiKey = process.env.AUTH_RESEND_KEY): Promise<boolean> {
  const sent = await post(input, apiKey);
  try {
    if (ctx) await ctx.runMutation(internal.emailLog.record, { ...about, to: input.to, subject: maskSecrets(input.subject), text: maskSecrets(input.text), ...sent });
    else console.error(`[Mail] Not logged: ${about.kind}`);
  } catch (error) {
    console.error("[Mail] Log failed", error instanceof Error ? error.name : "");
  }
  return sent.ok;
}
