/**
 * One row for every email JobKompass tried to send (convex/mail.ts writes them all), and what
 * Resend says happened next. Read by /admin (convex/admin.ts).
 */
import { v } from "convex/values";
import { httpAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { ownerKeysFor } from "./documentUsage";
import { deliveryOf, isFromResend, isWorse, type Delivery } from "./emailLogModel";

export const record = internalMutation({
  args: {
    kind: v.string(), why: v.string(), to: v.string(), subject: v.string(), text: v.string(), ok: v.boolean(),
    httpStatus: v.optional(v.number()), providerId: v.optional(v.string()), userId: v.optional(v.string()), aboutId: v.optional(v.string()),
  },
  handler: async (ctx, { to, userId, ...row }): Promise<null> => {
    // The account is gone, so its address must not stay behind here.
    if (row.kind === "account_deleted") {
      await ctx.db.insert("emailLog", { ...row, at: Date.now(), to: "" });
      return null;
    }
    const found = userId ? null : (await ctx.db.query("users").withIndex("email", (q) => q.eq("email", to)).first()) ?? (await ctx.db.query("users").withIndex("email", (q) => q.eq("email", to.trim().toLowerCase())).first());
    const id = userId ?? (found ? String(found._id) : undefined);
    const keys = id ? await ownerKeysFor(ctx, id) : [];
    await ctx.db.insert("emailLog", { ...row, at: Date.now(), to, userId: keys[keys.length - 1] });
    return null;
  },
});

export const reported = internalMutation({
  args: { providerId: v.string(), delivery: v.string(), at: v.number() },
  handler: async (ctx, { providerId, delivery, at }): Promise<boolean> => {
    const row = await ctx.db.query("emailLog").withIndex("by_provider", (q) => q.eq("providerId", providerId)).first();
    if (!row) return false;
    if (isWorse(delivery as Delivery, row.delivery)) await ctx.db.patch(row._id, { delivery, deliveryAt: at });
    return true;
  },
});

/** Resend calls this when an email arrives, bounces or is marked as spam. Off until RESEND_WEBHOOK_SECRET is set. */
export const webhook = httpAction(async (ctx, request) => {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new Response(null, { status: 404 });
  const body = await request.text(), h = request.headers, now = Date.now();
  if (!(await isFromResend(secret, { id: h.get("svix-id"), time: h.get("svix-timestamp"), signature: h.get("svix-signature") }, body, now))) return new Response(null, { status: 401 });
  let event: { type?: unknown; created_at?: unknown; data?: { email_id?: unknown } };
  try { event = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
  const delivery = deliveryOf(event.type), providerId = event.data?.email_id;
  if (!delivery || typeof providerId !== "string") return new Response(null, { status: 200 });
  const at = Date.parse(String(event.created_at)) || now;
  const known = await ctx.runMutation(internal.emailLog.reported, { providerId, delivery, at });
  // A report can beat our own row by a moment: ask for it again. An old one is another app's email.
  return new Response(null, { status: known || now - at > 300_000 ? 200 : 503 });
});
