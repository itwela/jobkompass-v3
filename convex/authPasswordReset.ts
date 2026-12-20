import Resend from "@auth/core/providers/resend";
import type { ActionCtx } from "./_generated/server";
import { consumeOrFailOpen } from "./rateLimit";

/**
 * Emails an 8-digit code for the Password provider's "reset" flow.
 *
 * Needs on the Convex deployment:
 *   AUTH_RESEND_KEY   Resend API key for a domain verified in Resend
 *   AUTH_RESEND_FROM  optional, defaults to JobKompass <noreply@myjobkompass.com>
 *
 * Calls the Resend REST API with fetch so the Convex bundle needs no extra dependency.
 *
 * Throttled per address (bucket "passwordReset" in convex/rateLimitConfig.ts, keyed by a
 * hash of the lowercased address): past the limit the request looks the same to the caller
 * but no email goes out, so nobody can flood an inbox or run up the Resend bill.
 */
export const ResendOTPPasswordReset = Resend({
  id: "resend-otp-password-reset",
  apiKey: process.env.AUTH_RESEND_KEY,
  maxAge: 60 * 20,
  async generateVerificationToken() {
    const bytes = new Uint32Array(1);
    crypto.getRandomValues(bytes);
    return String(bytes[0] % 100_000_000).padStart(8, "0");
  },
  // Convex Auth 0.0.100 passes its sign-in action ctx as a second argument (signIn.js
  // handleEmailAndPhoneProvider); @auth/core's type only declares the first.
  async sendVerificationRequest({ identifier: email, provider, token }, ctx?: unknown) {
    if (!provider.apiKey) throw new Error("Password reset email is not configured");
    if (!(await mayEmailResetCode(ctx, email))) {
      console.warn("[Auth] Password reset email not sent: hourly limit for this address reached");
      return;
    }
    const from = process.env.AUTH_RESEND_FROM || "JobKompass <noreply@myjobkompass.com>";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `${token} is your JobKompass reset code`,
        text: `Your JobKompass password reset code is ${token}.\n\nIt works for 20 minutes. If you did not ask for this, you can ignore this email.`,
      }),
    });
    if (!res.ok) throw new Error("Could not send the reset email");
  },
});

/** The limiter key for an address: a hash, so the raw address is never stored there. */
export async function passwordResetLimitKey(email: string): Promise<string> {
  const bytes = new TextEncoder().encode(`jk-password-reset:${email.trim().toLowerCase()}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "pwreset:" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** False when this address has had its reset emails for the hour. Fails open if the limiter is missing. */
async function mayEmailResetCode(ctx: unknown, email: string): Promise<boolean> {
  if (!ctx || typeof (ctx as { runMutation?: unknown }).runMutation !== "function") {
    console.warn("[Auth] No action ctx in sendVerificationRequest; password reset email not rate limited");
    return true;
  }
  const result = await consumeOrFailOpen(ctx as ActionCtx, "passwordReset", await passwordResetLimitKey(email));
  return result.ok;
}
