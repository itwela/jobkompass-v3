import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import Google from "@auth/core/providers/google";
import { query, internalQuery, mutation, type MutationCtx } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { mayEmailResetCode, ResendOTPPasswordReset } from "./authPasswordReset";
import { decideLink, takeoverCleanup, EMAIL_TAKEN_MESSAGE } from "./authLinking";
import { hasLiveSession, lockPasswordAccount, signOutSessions } from "./authSessions";
import { planRankForUser } from "./usage";
import { canUseResumeTemplate, isValidResumeTemplateId, resolveResumeTemplateId } from "../lib/templates";
import type { PlanRank } from "./plans";
import { internal } from "./_generated/api";

/** Where OAuth may send people back to: the live site, or a local dev server. */
function allowedRedirect(redirectTo: string): string {
  const site = (process.env.SITE_URL || "").replace(/\/$/, "");
  if (redirectTo.startsWith("/") || redirectTo.startsWith("?")) return `${site}${redirectTo}`;
  const allowed = [site, "http://localhost:3000"].filter(Boolean);
  if (allowed.some((origin) => redirectTo === origin || redirectTo.startsWith(`${origin}/`) || redirectTo.startsWith(`${origin}?`))) {
    return redirectTo;
  }
  throw new Error(`Invalid redirectTo ${redirectTo}`);
}

/**
 * Google is linking into `user`, an account whose email nobody may have proven. Removes
 * what a stranger who signed up with that address could still use (see takeoverCleanup in
 * convex/authLinking.ts): unproven password sign-ins, every session, every extension and CLI
 * key. Runs inside the sign-in mutation, before Convex Auth adds the Google account and
 * opens the new session, so the person signing in now is not affected.
 */
async function stripUnprovenAccess(db: MutationCtx["db"], user: any, email: string): Promise<void> {
  const userId = user._id as Id<"users">;
  const accounts = await db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", userId))
    .collect();
  const plan = takeoverCleanup({
    userEmailVerified: typeof user.emailVerificationTime === "number",
    email,
    accounts: accounts.map((a) => ({ id: a._id, provider: a.provider, emailVerified: a.emailVerified ?? null })),
  });
  // Password sign-ins are locked, not deleted, so a real owner can reset back into theirs.
  for (const id of plan.removeAccountIds) await lockPasswordAccount(db, id as Id<"authAccounts">);
  if (plan.signOutEverywhere) {
    await signOutSessions(db, userId);
    // An email change the stranger started must not complete after the owner arrives.
    const pendingChanges = await db.query("emailChanges").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
    for (const row of pendingChanges) await db.delete(row._id);
  }
  if (plan.revokeKeys) {
    const now = Date.now();
    const keyOwners = [...new Set([String(user.convex_user_id || userId), String(userId)])];
    for (const owner of keyOwners) {
      const extensionKeys = await db.query("extensionApiKeys").withIndex("by_user", (q) => q.eq("userId", owner)).collect();
      for (const key of extensionKeys) if (key.isActive) await db.patch(key._id, { isActive: false });
      const agentKeys = await db.query("agentApiKeys").withIndex("by_user", (q) => q.eq("userId", owner)).collect();
      for (const key of agentKeys) if (key.revokedAt === undefined) await db.patch(key._id, { revokedAt: now });
    }
  }
  if (plan.removeAccountIds.length || plan.signOutEverywhere) {
    console.log(`[Auth] Google linked into unverified account ${userId}: locked ${plan.removeAccountIds.length} password sign-in(s), signed out all sessions, revoked keys`);
  }
}

/**
 * The Password provider, with one change: asking for a reset code for an address that has
 * no account looks exactly like asking for one that has (Convex Auth would otherwise throw
 * "InvalidAccountId" there, which tells anyone which addresses have accounts). No email
 * is sent in that case.
 */
function passwordProvider() {
  const provider = Password({
    profile(params) {
      const email = params.email as string;
      const name = (params.name as string) || email.split('@')[0];
      const username = (params.username as string) || email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '_');

      return {
        email,
        name,
        username,
      };
    },
    reset: ResendOTPPasswordReset,
  });
  // ConvexCredentials keeps the real authorize in `options` (merged over the provider later).
  const options = (provider as unknown as { options?: { authorize?: (params: any, ctx: any) => Promise<any> } }).options;
  const inner = options?.authorize;
  if (options && typeof inner === "function") {
    options.authorize = async (params, ctx) => {
      // Throttle reset requests before Convex Auth deletes the current code and makes a new
      // one. Past the limit nothing changes, and the caller sees the same answer as a send.
      if (params?.flow === "reset" && typeof params?.email === "string") {
        if (!(await mayEmailResetCode(ctx, params.email))) {
          console.warn("[Auth] Password reset not started: hourly limit for this address reached");
          return null;
        }
      }
      try {
        return await inner(params, ctx);
      } catch (error) {
        if (params?.flow === "reset" && error instanceof Error && error.message === "InvalidAccountId") return null;
        throw error;
      }
    };
  }
  return provider;
}

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    passwordProvider(),
    // Needs AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET on the deployment, and
    // <CONVEX_SITE_URL>/api/auth/callback/google as an authorised redirect URI.
    Google({
      profile(p) {
        return { id: p.sub, name: p.name, email: p.email, image: p.picture, emailVerified: p.email_verified === true };
      },
    }),
  ],
  callbacks: {
    redirect: async ({ redirectTo }) => allowedRedirect(redirectTo),
    // See convex/authLinking.ts for why this exists.
    async createOrUpdateUser(ctx, args) {
      const db = ctx.db as unknown as MutationCtx["db"];
      const profile = args.profile as Record<string, unknown>;
      const rawEmail = typeof profile.email === "string" ? profile.email.trim() : "";
      let sameEmail: any = null;
      if (rawEmail) {
        for (const candidate of new Set([rawEmail, rawEmail.toLowerCase()])) {
          sameEmail = await db.query("users").withIndex("email", (q) => q.eq("email", candidate)).first();
          if (sameEmail) break;
        }
      }
      const decision = decideLink({
        existingUserId: args.existingUserId,
        type: args.type,
        emailVerified: profile.emailVerified === true,
        userWithSameEmail: sameEmail?._id ?? null,
      });
      if (decision.kind === "existing") return decision.userId as Id<"users">;
      if (decision.kind === "refuse") throw new ConvexError(EMAIL_TAKEN_MESSAGE);
      const name = typeof profile.name === "string" ? profile.name : undefined;
      const image = typeof profile.image === "string" ? profile.image : undefined;
      if (decision.kind === "link") {
        await stripUnprovenAccess(db, sameEmail, rawEmail);
        const patch: Record<string, unknown> = {};
        if (!sameEmail.name && name) patch.name = name;
        if (!sameEmail.image && image) patch.image = image;
        // Google has proven this person owns the address the account is under.
        if (!sameEmail.emailVerificationTime) patch.emailVerificationTime = Date.now();
        if (Object.keys(patch).length) await db.patch(sameEmail._id, patch);
        return decision.userId as Id<"users">;
      }
      const username = typeof profile.username === "string"
        ? profile.username
        : rawEmail ? rawEmail.split("@")[0].toLowerCase().replace(/[^a-z0-9]/g, "_") : undefined;
      const newId = await db.insert("users", {
        email: rawEmail || undefined,
        name: name ?? (rawEmail ? rawEmail.split("@")[0] : undefined),
        username,
        image,
        ...(args.type === "oauth" && profile.emailVerified === true ? { emailVerificationTime: Date.now() } : {}),
      });
      // Scheduled, so nothing about the log or the emails can stop someone getting an account.
      await (ctx as unknown as MutationCtx).scheduler.runAfter(0, internal.accountEvents.joined, {
        userId: newId, method: args.type === "oauth" ? "google" : "password",
      });
      return newId;
    },
  },
});

export const EMAIL_LOCKED_MESSAGE = "You can't change your sign-in email here. Email support to update it.";

export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    // A token outlives sign-out by up to an hour: no user row, or no live session row,
    // means signed out. Server routes use this query as their "is this a real session" check.
    if (!user || !(await hasLiveSession(ctx))) return null;

    // Ensure convex_user_id is set
    const convexUserId = (user as any)?.convex_user_id || userId;

    return {
      _id: identity.subject,
      subject: identity.subject,
      name: (user as any)?.name ?? identity.name,
      email: (user as any)?.email ?? identity.email,
      username: (user as any)?.username ?? null,
      tokenIdentifier: identity.tokenIdentifier,
      lastSignInAt: (user as any)?.lastSignInAt ?? null,
      convex_user_id: convexUserId, // Include convex_user_id for checkout
    };
  },
});

// Internal only: this returns personal data, so it must never be callable from the public API.
export const getPublicProfileById = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId as Id<"users">);
    if (!user) {
      return null;
    }

    return {
      _id: args.userId,
      username: (user as any)?.username ?? null,
      name: (user as any)?.name ?? null,
      email: (user as any)?.email ?? null,
    };
  },
});

export const updateUserProfile = mutation({
  args: {
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    username: v.optional(v.string()),
    resumePreferences: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      throw new Error("User not found");
    }

    // Validate username if provided
    if (args.username !== undefined) {
      // Sanitize username
      const sanitizedUsername = args.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (sanitizedUsername.length < 3) {
        throw new Error("Username must be at least 3 characters");
      }
      if (sanitizedUsername.length > 30) {
        throw new Error("Username must be less than 30 characters");
      }
      
      // Check if username is already taken by another user
      const existingUser = await ctx.db
        .query("users")
        .withIndex("by_username", (q) => q.eq("username", sanitizedUsername))
        .first();
      
      if (existingUser && existingUser._id !== userId) {
        throw new Error("Username is already taken");
      }
    }

    // The email is the sign-in address and what Google sign-in matches accounts on. Letting a
    // browser set it to any address, unproven, would let someone put another person's email on
    // their own account and have that person's Google sign-in land in it. It is not editable.
    if (args.email !== undefined && args.email.trim().toLowerCase() !== String((user as any).email ?? "").trim().toLowerCase()) {
      throw new ConvexError(EMAIL_LOCKED_MESSAGE);
    }

    const updateData: any = {};
    if (args.name !== undefined) updateData.name = args.name;
    if (args.username !== undefined) updateData.username = args.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (args.resumePreferences !== undefined) updateData.resumePreferences = args.resumePreferences;

    await ctx.db.patch(userId, updateData);
    return { success: true };
  },
});

export const getResumePreferences = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return null;
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      return null;
    }

    return (user as any)?.resumePreferences ?? [];
  },
});

export const updateResumePreferences = mutation({
  args: {
    preferences: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      throw new Error("User not found");
    }

    await ctx.db.patch(userId, {
      resumePreferences: args.preferences,
    });

    return { success: true };
  },
});

/**
 * The resume template used whenever none is chosen (chat tool, onboarding tailor, new
 * resumes in the editor). Returns null when unset. A stored template above the user's
 * current plan is ignored (returns null) so a lapsed plan falls back to the app default.
 */
export const getDefaultTemplate = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    const stored = (user as any)?.defaultTemplate as string | undefined;
    if (!stored || !isValidResumeTemplateId(stored)) return null;
    const rank = (await planRankForUser(ctx, userId)) as PlanRank;
    return canUseResumeTemplate(stored, rank) ? resolveResumeTemplateId(stored) : null;
  },
});

export const setDefaultTemplate = mutation({
  args: { templateId: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    if (!isValidResumeTemplateId(args.templateId)) throw new ConvexError("Unknown template");
    const rank = (await planRankForUser(ctx, userId)) as PlanRank;
    if (!canUseResumeTemplate(args.templateId, rank)) throw new ConvexError("That template is not on your plan");
    await ctx.db.patch(userId, { defaultTemplate: resolveResumeTemplateId(args.templateId) } as any);
    return { success: true };
  },
});

export const updateLastSignIn = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    // Ensure convex_user_id is set
    const user = await ctx.db.get(userId);
    if (user && !(user as any).convex_user_id) {
      await ctx.db.patch(userId, {
        convex_user_id: userId,
        lastSignInAt: Date.now(),
      });
    } else {
      await ctx.db.patch(userId, {
        lastSignInAt: Date.now(),
      });
    }

    return { success: true };
  },
});

// Ensure convex_user_id is set for the current user
export const ensureConvexUserId = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    const user = await ctx.db.get(userId);
    if (user && !(user as any).convex_user_id) {
      await ctx.db.patch(userId, {
        convex_user_id: userId,
      });
      return { updated: true };
    }

    return { updated: false };
  },
});

// Get convex_user_id for the current user (for checkout)
export const getConvexUserId = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return null;
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      return null;
    }

    // Ensure convex_user_id is set
    if (!(user as any).convex_user_id) {
      // Return userId as fallback, but it should be set by ensureConvexUserId
      return userId;
    }

    return (user as any).convex_user_id;
  },
});

export const shouldRedirectToPricing = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return false;
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      return false;
    }

    const lastSignInAt = (user as any)?.lastSignInAt;
    
    // If never signed in before, don't redirect (first time user)
    if (!lastSignInAt) {
      return false;
    }

    // Import time periods - we'll need to check this on the client side
    // since we can't import client constants in server code
    // Return the timestamp and let client decide
    return {
      lastSignInAt,
      currentTime: Date.now(),
    };
  },
});
