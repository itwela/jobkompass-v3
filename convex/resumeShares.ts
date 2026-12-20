import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { isServerSecret } from "./serverSecret";

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Bytes as unpadded base64url. */
export function base64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let k = 0; k < chars; k++) out += BASE64URL[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}

/**
 * A new public share id: 16 random bytes (128 bits), base64url, 22 characters. Ids made
 * before this (12 characters) keep working: lookups match the stored string.
 */
export function newShareId(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(16)));
}

/** Longest share id a lookup accepts (new ids are 22 characters, old ones 12). */
const MAX_SHARE_ID = 64;

/** Turn sharing on (reusing any existing id) or off. Returns the public URL when on. */
export async function setResumeShared(ctx: MutationCtx, resume: Doc<"resumes">, off?: boolean) {
  if (off) {
    await ctx.db.patch(resume._id, { shareId: undefined });
    return { shared: false as const };
  }
  if (!resume.fileId) throw new Error("Resume has no PDF to share");
  let shareId = resume.shareId;
  if (!shareId) {
    shareId = newShareId();
    await ctx.db.patch(resume._id, { shareId });
  }
  const base = (process.env.APP_BASE_URL || "https://www.myjobkompass.com").replace(/\/$/, "");
  return { shared: true as const, shareId, url: `${base}/r/${shareId}` };
}

export const shareResume = mutation({
  args: { resumeId: v.id("resumes"), off: v.optional(v.boolean()) },
  handler: async (ctx, { resumeId, off }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const resume = await ctx.db.get(resumeId);
    if (!resume || resume.userId !== userId) throw new Error("Resume not found or access denied");
    return await setResumeShared(ctx, resume, off);
  },
});

/**
 * Lookup for /r/<shareId>, which streams the PDF itself. Server-only (`serverSecret`): the
 * storage URL returned here never expires, so a browser that could call this directly would
 * keep the file after sharing is turned off. Only resumes with a shareId are reachable.
 */
export const getShared = query({
  args: { shareId: v.string(), serverSecret: v.optional(v.string()) },
  handler: async (ctx, { shareId, serverSecret }) => {
    if (!isServerSecret(serverSecret)) return null;
    if (!shareId || shareId.length > MAX_SHARE_ID) return null;
    const resume = await ctx.db
      .query("resumes")
      .withIndex("by_shareId", (q) => q.eq("shareId", shareId))
      .first();
    if (!resume?.fileId) return null;
    const url = await ctx.storage.getUrl(resume.fileId);
    if (!url) return null;
    return { url, fileName: resume.fileName ?? `${resume.name}.pdf` };
  },
});
