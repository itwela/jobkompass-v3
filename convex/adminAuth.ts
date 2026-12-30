/**
 * Who may see /admin. The list is the Convex environment variable ADMIN_USER_IDS (user ids,
 * comma separated), so it is not in this public repo and nobody can add themselves from the
 * app. Unset means nobody. Every function in convex/admin.ts calls requireAdmin first; hiding
 * the page is not the protection.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { hasLiveSession } from "./authSessions";

export function parseAdminIds(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(/[\s,]+/).filter(Boolean));
}

/** The admin's user row, or null. The id compared is the account's own `_id`, never a copy a row carries. */
export async function adminUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId || !parseAdminIds(process.env.ADMIN_USER_IDS).has(userId)) return null;
  if (!(await hasLiveSession(ctx))) return null;
  return await ctx.db.get(userId);
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await adminUser(ctx);
  if (!user) throw new ConvexError("Not allowed");
  return user;
}
