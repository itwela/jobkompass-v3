/**
 * Who a sign-in belongs to, decided before Convex Auth creates an account.
 *
 * Convex Auth's default only links accounts that share a VERIFIED email, and a
 * password account's email is never verified, so without this a password user
 * who clicks "Continue with Google" would land in a brand-new empty account.
 *
 * The rule:
 *  - A known account signs in as itself.
 *  - Google, with an email Google has verified, joins the existing user that has
 *    that email (Google has proven the person owns the inbox).
 *  - Anything else that collides with an existing email is refused. Without this a
 *    stranger could sign up with a password for someone's Google-only email and
 *    get into their account.
 *  - Otherwise a new user is created.
 */
export type LinkDecision =
  | { kind: "existing"; userId: string }
  | { kind: "link"; userId: string }
  | { kind: "refuse" }
  | { kind: "create" };

export function decideLink(args: {
  existingUserId: string | null;
  type: string;
  emailVerified: boolean;
  userWithSameEmail: string | null;
}): LinkDecision {
  if (args.existingUserId) return { kind: "existing", userId: args.existingUserId };
  if (args.userWithSameEmail) {
    if (args.type === "oauth" && args.emailVerified) return { kind: "link", userId: args.userWithSameEmail };
    // Email/phone verification and reset flows always arrive with existingUserId.
    return { kind: "refuse" };
  }
  return { kind: "create" };
}

export const EMAIL_TAKEN_MESSAGE = "An account with this email already exists. Sign in instead.";

/**
 * What to strip from an existing account when Google links into it (decideLink "link").
 *
 * The pre-hijack this closes: someone signs up with a password using an address they do
 * not own, then waits. When the real owner later signs in with Google, the account is
 * linked to them, and without this the stranger's password and open sessions would still
 * get in. Google has just proven inbox ownership; nobody had before.
 *
 * - An account whose email was already verified (emailVerificationTime) is left alone:
 *   whoever holds it proved the inbox.
 * - Otherwise every password sign-in whose address was never proven is removed. One that
 *   was proven (a password reset code sent to the inbox sets the account's emailVerified,
 *   and the reset itself signed every other session out) is kept, so the owner can still
 *   use their password.
 * - Every session is signed out and every extension / CLI key is revoked: anything the
 *   stranger opened or minted before the owner arrived must stop working.
 */
export interface LinkCleanup {
  removeAccountIds: string[];
  signOutEverywhere: boolean;
  revokeKeys: boolean;
}

export function takeoverCleanup(input: {
  /** users.emailVerificationTime is a number. */
  userEmailVerified: boolean;
  /** The address Google verified (the one the account is under). */
  email: string;
  accounts: Array<{ id: string; provider: string; emailVerified?: string | null }>;
}): LinkCleanup {
  if (input.userEmailVerified) return { removeAccountIds: [], signOutEverywhere: false, revokeKeys: false };
  const email = input.email.trim().toLowerCase();
  const removeAccountIds = input.accounts
    .filter((a) => a.provider === "password")
    .filter((a) => !email || typeof a.emailVerified !== "string" || a.emailVerified.trim().toLowerCase() !== email)
    .map((a) => a.id);
  return { removeAccountIds, signOutEverywhere: true, revokeKeys: true };
}
