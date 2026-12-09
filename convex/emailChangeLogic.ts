/**
 * The rules for "change my email" and "verify my email" codes. Pure: no database, no network.
 * convex/emailChange.ts applies them.
 */
export const CODE_DIGITS = 8;
export const CODE_TTL_MS = 20 * 60 * 1000;
export const MAX_ATTEMPTS = 5;
export const RESEND_WAIT_MS = 60 * 1000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Digits only, so "1234 5678" pasted from an email still works. */
export function cleanCode(code: string): string {
  return code.replace(/\D/g, "");
}

/** An 8-digit code from a random 32-bit number (0 to 4,294,967,295). */
export function codeFrom(random: number): string {
  return String(random % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, "0");
}

/** What is stored in place of the code. Bound to the user so a hash is useless on another account. */
export async function hashCode(code: string, userId: string): Promise<string> {
  const bytes = new TextEncoder().encode(`jk-email-code:${userId}:${cleanCode(code)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type CodeCheck =
  | { status: "ok" }
  | { status: "none" }
  | { status: "expired" }
  | { status: "locked" }
  | { status: "wrong"; left: number };

/** Judges one attempt. "wrong" carries the tries left after this one; "locked" means none are. */
export function checkCode(
  pending: { codeHash: string; expiresAt: number; attempts: number } | null,
  givenHash: string,
  now: number,
): CodeCheck {
  if (!pending) return { status: "none" };
  if (now > pending.expiresAt) return { status: "expired" };
  if (pending.attempts >= MAX_ATTEMPTS) return { status: "locked" };
  if (pending.codeHash === givenHash) return { status: "ok" };
  const left = MAX_ATTEMPTS - (pending.attempts + 1);
  return left <= 0 ? { status: "locked" } : { status: "wrong", left };
}
