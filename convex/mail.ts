/**
 * Sends one plain-text email through Resend (actions only). Same key and sender as the
 * password reset code (convex/authPasswordReset.ts): AUTH_RESEND_KEY, AUTH_RESEND_FROM.
 */
export async function sendMail(input: { to: string; subject: string; text: string; from?: string; replyTo?: string; headers?: Record<string, string> }): Promise<boolean> {
  const apiKey = process.env.AUTH_RESEND_KEY;
  if (!apiKey) { console.error("[Mail] AUTH_RESEND_KEY is not set"); return false; }
  const from = input.from || process.env.AUTH_RESEND_FROM || "JobKompass <noreply@myjobkompass.com>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.text, ...(input.replyTo ? { reply_to: input.replyTo } : {}), ...(input.headers ? { headers: input.headers } : {}) }),
    });
    if (!res.ok) console.error(`[Mail] Resend answered ${res.status}`);
    return res.ok;
  } catch (error) {
    console.error("[Mail] Send failed", error instanceof Error ? error.name : "");
    return false;
  }
}
