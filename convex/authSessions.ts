/**
 * Signing a user out of their Convex Auth sessions from inside a mutation.
 *
 * Mirrors what @convex-dev/auth does itself (sessions.js deleteSession +
 * refreshTokens.js deleteAllRefreshTokens): a session row plus every refresh token issued
 * for it. With the refresh tokens gone the client cannot get a new access token; an
 * access token already issued stays valid until it expires (Convex Auth's JWTs last 1 hour).
 */
import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import type { Id } from "./_generated/dataModel";
import { internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";

type Db = MutationCtx["db"];

/** Deletes every session of `userId` except `except`. Returns how many were deleted. */
export async function signOutSessions(
  db: Db,
  userId: Id<"users">,
  except: string | null = null,
): Promise<number> {
  const sessions = await db
    .query("authSessions")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .collect();
  let deleted = 0;
  for (const session of sessions) {
    if (except && session._id === except) continue;
    const tokens = await db
      .query("authRefreshTokens")
      .withIndex("sessionId", (q) => q.eq("sessionId", session._id))
      .collect();
    for (const token of tokens) await db.delete(token._id);
    await db.delete(session._id);
    deleted++;
  }
  return deleted;
}

/** Deletes one auth account and any verification codes still waiting for it. */
export async function deleteAuthAccount(db: Db, accountId: Id<"authAccounts">): Promise<void> {
  const codes = await db
    .query("authVerificationCodes")
    .withIndex("accountId", (q) => q.eq("accountId", accountId))
    .collect();
  for (const code of codes) await db.delete(code._id);
  await db.delete(accountId);
}

/**
 * Makes a password sign-in unusable without deleting it: the stored secret is replaced by a
 * value no password verifies against (Lucia's Scrypt.verify returns false for a secret
 * without exactly one ":"), and its pending codes are dropped. The row is kept so the
 * address's owner can still choose "Forgot password" (Convex Auth's reset needs the row) and
 * set a password of their own; a stranger cannot, because the code goes to the inbox.
 */
export async function lockPasswordAccount(db: Db, accountId: Id<"authAccounts">): Promise<void> {
  const codes = await db
    .query("authVerificationCodes")
    .withIndex("accountId", (q) => q.eq("accountId", accountId))
    .collect();
  for (const code of codes) await db.delete(code._id);
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const random = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  await db.patch(accountId, { secret: `locked-by-google-link.${random}` });
}

/**
 * True when the caller's token belongs to a session that still exists and has not expired.
 * A signed-out session's access token keeps verifying until it expires (up to an hour), so
 * anything that mints lasting access (API keys, an email change) checks this as well.
 */
export async function hasLiveSession(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const [sessionId, userId] = await Promise.all([getAuthSessionId(ctx), getAuthUserId(ctx)]);
  if (!sessionId || !userId) return false;
  const session = await ctx.db.get(sessionId);
  return !!session && session.userId === userId && typeof session.expirationTime === "number" && session.expirationTime > Date.now();
}

/** For actions: auth carries over to ctx.runQuery. */
export const callerHasLiveSession = internalQuery({
  args: {},
  handler: async (ctx) => hasLiveSession(ctx),
});
