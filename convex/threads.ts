import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";

/** Longest chat message stored (characters). A pasted resume is far below this. */
export const MAX_MESSAGE_CHARS = 200_000;
/** Longest thread title stored; longer titles are cut. */
export const MAX_TITLE_CHARS = 200;
/** Most tool calls stored on one message. */
export const MAX_TOOL_CALLS = 50;

/** The signed-in caller's owner ids: their user id and the `convex_user_id` copy threads are keyed by. */
async function caller(ctx: QueryCtx | MutationCtx): Promise<{ userId: Id<"users">; user: Doc<"users">; convexUserId: string; keys: string[] } | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  const convexUserId = (user as any).convex_user_id || userId;
  const keys = convexUserId === userId ? [userId] : [convexUserId, userId];
  return { userId, user, convexUserId, keys };
}

/**
 * True only when the thread is stored under one of the caller's ids. A legacy thread with
 * no userId belongs to nobody provable, so it is refused.
 */
export function ownsThread(thread: { userId?: string | null } | null | undefined, keys: string[]): boolean {
  return !!thread && typeof thread.userId === "string" && thread.userId.length > 0 && keys.includes(thread.userId);
}

export function clampTitle(title: string): string {
  return title.trim().slice(0, MAX_TITLE_CHARS);
}

async function ownedThread(ctx: QueryCtx | MutationCtx, threadId: Id<"threads">) {
  const me = await caller(ctx);
  if (!me) throw new Error("Not authenticated");
  const thread = await ctx.db.get(threadId);
  if (!ownsThread(thread, me.keys)) throw new Error("Not authorized");
  return { me, thread: thread! };
}

// List all threads for a user
export const list = query({
  args: {},
  handler: async (ctx) => {
    const me = await caller(ctx);
    if (!me) return [];

    // Threads by userId (convex_user_id), through the by_user index
    const threads: Doc<"threads">[] = [];
    for (const key of me.keys) {
      threads.push(...(await ctx.db.query("threads").withIndex("by_user", (q) => q.eq("userId", key)).collect()));
    }
    const unique = [...new Map(threads.map((t) => [t._id, t])).values()];
    return unique.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

// Get a specific thread with its messages
export const get = query({
  args: {
    threadId: v.id("threads"),
  },
  handler: async (ctx, args) => {
    const me = await caller(ctx);
    if (!me) return null;

    const thread = await ctx.db.get(args.threadId);
    // Verify ownership by userId (convex_user_id); a thread with no owner is nobody's
    if (!ownsThread(thread, me.keys)) {
      return null;
    }

    const messages = await ctx.db
      .query("messages")
      .withIndex("by_thread_and_created", (q) =>
        q.eq("threadId", args.threadId)
      )
      .order("asc")
      .collect();

    return {
      thread,
      messages,
    };
  },
});

// Create a new thread
export const create = mutation({
  args: {
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await caller(ctx);
    if (!me) throw new Error("Not authenticated");

    const username = (me.user as any).username || `user_${me.userId.slice(0, 8)}`; // Keep username for schema compatibility

    const now = Date.now();
    return await ctx.db.insert("threads", {
      userId: me.convexUserId, // Use convex_user_id as the sole identifier
      username, // Keep for schema compatibility
      title: clampTitle(args.title),
      createdAt: now,
      updatedAt: now,
      lastMessageAt: now,
      messageCount: 0,
    } as any);
  },
});

// Add a message to a thread
export const addMessage = mutation({
  args: {
    threadId: v.id("threads"),
    role: v.string(),
    content: v.string(),
    toolCalls: v.optional(v.array(v.object({
      name: v.string(),
      arguments: v.any(),
      result: v.any(),
    }))),
  },
  handler: async (ctx, args) => {
    if (args.content.length > MAX_MESSAGE_CHARS) throw new Error("Message is too long");
    if ((args.toolCalls?.length ?? 0) > MAX_TOOL_CALLS) throw new Error("Too many tool calls on one message");

    // Verify thread ownership by userId (convex_user_id)
    const { me, thread } = await ownedThread(ctx, args.threadId);

    const now = Date.now();

    // Add message
    const messageId = await ctx.db.insert("messages", {
      threadId: args.threadId,
      userId: me.convexUserId, // Use convex_user_id
      role: args.role,
      content: args.content,
      createdAt: now,
      toolCalls: args.toolCalls,
    } as any);

    // Update thread metadata
    await ctx.db.patch(args.threadId, {
      updatedAt: now,
      lastMessageAt: now,
      messageCount: thread.messageCount + 1,
    });

    return messageId;
  },
});

// Update thread title
export const updateTitle = mutation({
  args: {
    threadId: v.id("threads"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    await ownedThread(ctx, args.threadId);

    await ctx.db.patch(args.threadId, {
      title: clampTitle(args.title),
      updatedAt: Date.now(),
    });
  },
});

// Delete a thread and all its messages
export const remove = mutation({
  args: {
    threadId: v.id("threads"),
  },
  handler: async (ctx, args) => {
    await ownedThread(ctx, args.threadId);

    // Delete all messages in the thread
    const messages = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .collect();

    for (const message of messages) {
      await ctx.db.delete(message._id);
    }

    // Delete the thread
    await ctx.db.delete(args.threadId);
  },
});

// Mark a thread as having exceeded the context window
export const markContextWindowExceeded = mutation({
  args: {
    threadId: v.id("threads"),
    exceeded: v.boolean(),
  },
  handler: async (ctx, args) => {
    await ownedThread(ctx, args.threadId);

    await ctx.db.patch(args.threadId, {
      contextWindowExceeded: args.exceeded,
      updatedAt: Date.now(),
    });
  },
});
