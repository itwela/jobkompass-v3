/**
 * The follow-up log of a job: one row per message sent after applying (table jobFollowUps).
 * Agents write it through POST /agent/jobs/followups (convex/agent/fns.ts); the app reads it here.
 * The job itself is never touched. Deleting a job deletes its log.
 */
import { v } from "convex/values";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { currentConvexUserId } from "./agent/keys";
import { MAX_FOLLOW_UPS_PER_JOB, sortFollowUps } from "./jobFollowUpLog";

/** A row as the app and the agent API see it (no owner id). */
export function followUpOut(row: Doc<"jobFollowUps">) {
  const { _id, _creationTime, userId: _userId, ...rest } = row;
  return { id: _id, ...rest, createdAt: _creationTime };
}
export type FollowUpOut = ReturnType<typeof followUpOut>;

/** A job's log, oldest first. The caller must already have checked that `userId` owns the job. */
export async function followUpsOf(ctx: QueryCtx | MutationCtx, jobId: Id<"jobs">, userId: string): Promise<FollowUpOut[]> {
  const rows = await ctx.db
    .query("jobFollowUps")
    .withIndex("by_job", (q) => q.eq("jobId", jobId))
    .take(MAX_FOLLOW_UPS_PER_JOB);
  return sortFollowUps(rows.filter((r) => r.userId === userId).map(followUpOut));
}

/** Called when a job is deleted, in the same transaction: removes that job's log and nothing else. */
export async function deleteFollowUpsOf(ctx: MutationCtx, jobId: Id<"jobs">, userId: string): Promise<void> {
  const rows = await ctx.db
    .query("jobFollowUps")
    .withIndex("by_job", (q) => q.eq("jobId", jobId))
    .take(MAX_FOLLOW_UPS_PER_JOB);
  for (const row of rows) if (row.userId === userId) await ctx.db.delete(row._id);
}

/** The signed-in person's log for one of their jobs. Empty for a job that is not theirs. */
export const listForJob = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }): Promise<FollowUpOut[]> => {
    const userId = await currentConvexUserId(ctx);
    if (!userId) return [];
    const job = await ctx.db.get(jobId);
    if (!job || job.userId !== userId) return [];
    return await followUpsOf(ctx, jobId, userId);
  },
});
