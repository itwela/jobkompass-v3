/**
 * Signing a user out of their Convex Auth sessions from inside a mutation.
 *
 * Mirrors what @convex-dev/auth does itself (sessions.js deleteSession +
 * refreshTokens.js deleteAllRefreshTokens): a session row plus every refresh token issued
 * for it. With the refresh tokens gone the client cannot get a new access token; an
 * access token already issued stays valid until it expires (Convex Auth's JWTs last 1 hour).
 */
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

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
