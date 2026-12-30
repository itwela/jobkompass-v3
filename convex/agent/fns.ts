import { v } from "convex/values";
import { jobSourceKind } from "../jobSourceValidator";
import { buildJobSource } from "../../lib/jkJobSource";
import { chargeDocument, checkDocumentQuota, linkUsage, releaseReservation, reserveDocumentSlot } from "../documentUsage";
import { deleteFileIfUnreferenced } from "../documentFiles";
import { checkedLink, checkedOptionalLink } from "../linkSafety";
import { internalMutation, internalQuery, internalAction } from "../_generated/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { AgentError } from "./auth";
import { shouldSeedBaseResume } from "../baseResume";
import { nextStatusHistory } from "../jobStatusHistory";
import { FollowUpInputError, MAX_FOLLOW_UPS_PER_JOB, parseFollowUp, type FollowUpFields } from "../jobFollowUpLog";
import { deleteFollowUpsOf, followUpOut, followUpsOf } from "../jobFollowUps";
import { planRank } from "../plans";
import { setResumeShared } from "../resumeShares";
import { foldersWithCounts } from "../documentFolders";
import { executeCoverLetterMove, executeResumeMove } from "./resumeMove";
import { INVALID_ACTIVITY, SUMMARY_SCAN_CAP, UNKNOWN, parseTime, sanitizeExternal, summarize, withoutUndefined } from "./activityLog";
import { isScoped, keyIdentityOf } from "./keyIdentity";
import { tailoringValidator } from "../tailoring";
import { exportResumePdf } from "./resumePdf";
import { canUseResumeTemplate, isValidResumeTemplateId, resolveResumeTemplateId } from "../../lib/templates";
import type { PlanRank } from "../plans";
import {
  flashcardValidator,
  storyValidator,
  requirementMatchValidator,
  questionToAskValidator,
  trapValidator,
  checklistItemValidator,
} from "../interviewPreps";
import { reindexAnswers, type BulletQuestion } from "../../lib/resume/bulletQuestions";
import { answersToMustHaveQuestions, isMustHaveAnchor } from "../../lib/resume/mustHaveConfirm";
import type { ResumeScorecard } from "../../lib/resume/scorecard";
import {
  QUESTIONS_RULE,
  isAnswered,
  resolveAnswers,
  scorecardFor,
  storedToAnswers,
  templatedQuestions,
} from "./resumeQuestions";

/**
 * The caller's plan rank, resolved from their subscription row. Used by the
 * agent API's auth chokepoint and by every server-to-server export call.
 */
export const agentPlanRank = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    return planRank(subscription);
  },
});

/**
 * What the in-app tailor reads from the account before writing: saved resume
 * preferences (auth.getResumePreferences) and the Settings default template, dropped
 * when it is above the plan (auth.getDefaultTemplate).
 */
export const tailorSettings = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }): Promise<{ resumePreferences: string[]; defaultTemplate: string | null; rank: number }> => {
    const subscription = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    const rank = planRank(subscription);
    const id = ctx.db.normalizeId("users", userId);
    const user: any = id ? await ctx.db.get(id) : null;
    const resumePreferences: string[] = Array.isArray(user?.resumePreferences) ? user.resumePreferences : [];
    const stored = user?.defaultTemplate as string | undefined;
    const defaultTemplate =
      stored && isValidResumeTemplateId(stored) && canUseResumeTemplate(stored, rank as PlanRank)
        ? resolveResumeTemplateId(stored)
        : null;
    return { resumePreferences, defaultTemplate, rank };
  },
});

const jobFields = {
  company: v.string(),
  title: v.string(),
  link: v.string(),
  status: v.string(),
  compensation: v.optional(v.string()),
  keywords: v.optional(v.array(v.string())),
  skills: v.optional(v.array(v.string())),
  description: v.optional(v.string()),
  dateApplied: v.optional(v.string()),
  interviewed: v.optional(v.boolean()),
  easyApply: v.optional(v.string()),
  resumeUsed: v.optional(v.string()),
  coverLetterUsed: v.optional(v.string()),
  notes: v.optional(v.string()),
};

const emailTemplateContent = v.object({
  template: v.string(),
  variables: v.array(v.string()),
  defaultValues: v.optional(v.record(v.string(), v.string())),
});

async function owned<T extends { userId?: string }>(
  ctx: QueryCtx | MutationCtx,
  id: Id<any>,
  userId: string,
  label: string
): Promise<T> {
  const doc = (await ctx.db.get(id)) as T | null;
  if (!doc || doc.userId !== userId) throw new Error(`${label} not found`);
  return doc;
}

function definedOnly(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, val]) => val !== undefined));
}

// ---- jobs ----
export const jobsList = internalQuery({
  args: { userId: v.string(), status: v.optional(v.string()) },
  handler: async (ctx, { userId, status }) => {
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const filtered = status ? jobs.filter((j) => j.status.toLowerCase() === status.toLowerCase()) : jobs;
    return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const jobsGet = internalQuery({
  args: { userId: v.string(), id: v.id("jobs") },
  handler: async (ctx, { userId, id }) => owned(ctx, id, userId, "Job"),
});

/** GET /agent/jobs/get: the job plus its follow-up log. jobsGet stays lean for the tailoring paths. */
export const jobsGetWithFollowUps = internalQuery({
  args: { userId: v.string(), id: v.id("jobs") },
  handler: async (ctx, { userId, id }) => {
    const job = await owned<Doc<"jobs">>(ctx, id, userId, "Job");
    return { ...job, followUps: await followUpsOf(ctx, id, userId) };
  },
});

export const jobsAdd = internalMutation({
  args: {
    userId: v.string(),
    ...jobFields,
    // Where the job came from, flat so the HTTP route and jk CLI can pass them as plain params.
    sourceKind: v.optional(jobSourceKind),
    sourceInbox: v.optional(v.string()),
    sourceSender: v.optional(v.string()),
    sourceReceived: v.optional(v.string()),
  },
  handler: async (ctx, { sourceKind, sourceInbox, sourceSender, sourceReceived, ...input }) => {
    const now = Date.now();
    // Only http(s) links: the app opens job links in a new window.
    const args = { ...input, link: checkedLink(input.link) };
    const source = buildJobSource(args, { kind: sourceKind, inbox: sourceInbox, sender: sourceSender, received: sourceReceived });
    return await ctx.db.insert("jobs", { ...args, source, statusHistory: nextStatusHistory(undefined, undefined, args.status, now) ?? undefined, createdAt: now, updatedAt: now });
  },
});

export const jobsUpdate = internalMutation({
  args: {
    userId: v.string(),
    id: v.id("jobs"),
    company: v.optional(v.string()),
    title: v.optional(v.string()),
    link: v.optional(v.string()),
    status: v.optional(v.string()),
    compensation: v.optional(v.string()),
    keywords: v.optional(v.array(v.string())),
    skills: v.optional(v.array(v.string())),
    description: v.optional(v.string()),
    dateApplied: v.optional(v.string()),
    interviewed: v.optional(v.boolean()),
    easyApply: v.optional(v.string()),
    resumeUsed: v.optional(v.string()),
    coverLetterUsed: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { userId, id, ...input }) => {
    const job = await owned<Doc<"jobs">>(ctx, id, userId, "Job");
    const fields = { ...input, link: checkedOptionalLink(input.link) };
    const now = Date.now();
    const statusHistory = nextStatusHistory(job.statusHistory, job.status, fields.status, now);
    await ctx.db.patch(id, { ...definedOnly(fields), ...(statusHistory ? { statusHistory } : {}), updatedAt: now });
  },
});

/** Stores the job's extracted must-have list so later tailor runs reuse it. */
export const jobsSetMustHaves = internalMutation({
  args: { userId: v.string(), id: v.id("jobs"), mustHaves: v.array(v.string()), mustHavesKey: v.string() },
  handler: async (ctx, { userId, id, mustHaves, mustHavesKey }) => {
    await owned(ctx, id, userId, "Job");
    await ctx.db.patch(id, { mustHaves: mustHaves.slice(0, 20), mustHavesKey });
  },
});

export const jobsRemove = internalMutation({
  args: { userId: v.string(), id: v.id("jobs") },
  handler: async (ctx, { userId, id }) => {
    await owned(ctx, id, userId, "Job");
    await deleteFollowUpsOf(ctx, id, userId);
    await ctx.db.delete(id);
  },
});

// ---- resumes ----
export const resumesList = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("resumes")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ content: _content, ...meta }) => meta);
  },
});

export const resumesGet = internalQuery({
  args: { userId: v.string(), id: v.id("resumes") },
  handler: async (ctx, { userId, id }) => owned(ctx, id, userId, "Resume"),
});

export const resumesDelete = internalMutation({
  args: { userId: v.string(), id: v.id("resumes") },
  handler: async (ctx, { userId, id }) => {
    const resume = await owned<any>(ctx, id, userId, "Resume");
    if (resume.fileId) await deleteFileIfUnreferenced(ctx, resume.fileId, resume._id);
    await ctx.db.delete(id);
  },
});

export const resumesDuplicate = internalMutation({
  args: { userId: v.string(), id: v.id("resumes") },
  handler: async (ctx, { userId, id }) => {
    const resume = await owned<any>(ctx, id, userId, "Resume");
    const now = Date.now();
    return await ctx.db.insert("resumes", {
      userId,
      name: `${resume.name} (Copy)`,
      // A copy of the base must not become a second base — see convex/baseResume.ts
      createdAt: now,
      updatedAt: now,
      isActive: await shouldSeedBaseResume(ctx, userId),
      content: resume.content,
      label: resume.label,
      tags: resume.tags,
      template: resume.template,
      // A copy of the user's own resume is still theirs, not an AI document.
      ...(resume.uploaded ? { uploaded: true } : {}),
      // A copy must not get another free answers update.
      ...(resume.freeUpdateUsedAt !== undefined ? { freeUpdateUsedAt: resume.freeUpdateUsedAt } : {}),
    });
  },
});

export const resumesRename = internalMutation({
  args: { userId: v.string(), id: v.id("resumes"), name: v.string() },
  handler: async (ctx, { userId, id, name }) => {
    await owned(ctx, id, userId, "Resume");
    await ctx.db.patch(id, { name, updatedAt: Date.now() });
  },
});

// ---- folders ----
export const foldersList = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) =>
    (await foldersWithCounts(ctx, userId)).map((f) => ({
      id: f._id,
      name: f.name,
      resumeCount: f.resumeCount,
      coverLetterCount: f.coverLetterCount,
    })),
});

/**
 * Files one or many resumes into one of the caller's folders. Only folderId is
 * written (same as documentFolders.moveDocuments: no updatedAt bump, nothing
 * deleted). Bulk (allExceptFavorites) is a dry run unless confirm is true.
 */
export const resumesMove = internalMutation({
  args: {
    userId: v.string(),
    folder: v.string(),
    resumeIds: v.optional(v.array(v.string())),
    allExceptFavorites: v.optional(v.boolean()),
    dryRun: v.optional(v.boolean()),
    confirm: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, ...req }) => {
    const [folders, resumes] = await Promise.all([
      ctx.db.query("documentFolders").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("resumes").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
    ]);
    const ownResumes = new Map(resumes.map((r) => [r._id as string, r]));
    const ownFolders = new Map(folders.map((f) => [f._id as string, f]));
    return await executeResumeMove(
      resumes.map((r) => ({ _id: r._id, name: r.name, folderId: r.folderId, isFavorite: r.isFavorite })),
      folders.map((f) => ({ _id: f._id, name: f.name })),
      req,
      async (resumeId, folderId) => {
        // Both rows came from by_user queries; re-checked at the write anyway.
        const resume = ownResumes.get(resumeId);
        const folder = ownFolders.get(folderId);
        if (!resume || resume.userId !== userId || !folder || folder.userId !== userId) {
          throw new Error("Resume or folder not found");
        }
        await ctx.db.patch(resume._id, { folderId: folder._id });
      }
    );
  },
});

/**
 * Files one or many cover letters into one of the caller's folders. Same
 * storage and rules as resumesMove / documentFolders.moveDocuments: only
 * folderId is written (no content, no updatedAt, nothing deleted). Bulk
 * (all, optionally unfiledOnly) is a dry run unless confirm is true.
 */
export const coverLettersMove = internalMutation({
  args: {
    userId: v.string(),
    folder: v.string(),
    coverLetterIds: v.optional(v.array(v.string())),
    all: v.optional(v.boolean()),
    unfiledOnly: v.optional(v.boolean()),
    dryRun: v.optional(v.boolean()),
    confirm: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, ...req }) => {
    const [folders, coverLetters] = await Promise.all([
      ctx.db.query("documentFolders").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("coverLetters").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
    ]);
    const ownLetters = new Map(coverLetters.map((c) => [c._id as string, c]));
    const ownFolders = new Map(folders.map((f) => [f._id as string, f]));
    return await executeCoverLetterMove(
      coverLetters.map((c) => ({ _id: c._id, name: c.name, folderId: c.folderId })),
      folders.map((f) => ({ _id: f._id, name: f.name })),
      req,
      async (coverLetterId, folderId) => {
        // Both rows came from by_user queries; re-checked at the write anyway.
        const letter = ownLetters.get(coverLetterId);
        const folder = ownFolders.get(folderId);
        if (!letter || letter.userId !== userId || !folder || folder.userId !== userId) {
          throw new Error("Cover letter or folder not found");
        }
        await ctx.db.patch(letter._id, { folderId: folder._id });
      }
    );
  },
});

export const resumesShare = internalMutation({
  args: { userId: v.string(), id: v.id("resumes"), off: v.optional(v.boolean()) },
  handler: async (ctx, { userId, id, off }) => {
    const resume = await owned<any>(ctx, id, userId, "Resume");
    return await setResumeShared(ctx, resume, off);
  },
});

/**
 * Read-only quota check (fast fail). The plan's monthly AI documents (convex/plans.ts):
 * Free 2, Lifetime 60, Premium 180, counted from the usage ledger (convex/documentUsage.ts).
 * Enforcement is the reservation below and the charge in the insert mutations.
 */
export const resumesCanGenerate = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const { allowed, limit, used } = await checkDocumentQuota(ctx, userId);
    return { allowed, limit, used };
  },
});

/** Holds one document slot before an agent generation runs (check and hold in one transaction). */
export const reserveDocumentInternal = internalMutation({
  args: { userId: v.string(), kind: v.union(v.literal("resume"), v.literal("coverLetter")) },
  handler: async (ctx, { userId, kind }) => reserveDocumentSlot(ctx, userId, kind),
});

/** Gives back a slot whose generation failed. */
export const releaseDocumentInternal = internalMutation({
  args: { userId: v.string(), reservationId: v.id("documentUsage") },
  handler: async (ctx, { userId, reservationId }) => {
    await releaseReservation(ctx, userId, reservationId);
    return null;
  },
});

function limitReached(limit: number | undefined): AgentError {
  return new AgentError(
    403,
    "limit_reached",
    `You've reached your limit of ${limit} documents this month.`,
    "Upgrade your plan to continue generating documents."
  );
}

export const resumesInsertGenerated = internalMutation({
  args: {
    userId: v.string(),
    name: v.string(),
    fileId: v.id("_storage"),
    fileName: v.string(),
    fileSize: v.number(),
    content: v.any(),
    template: v.string(),
    /** Set by server-side tailoring so the Documents UI can mark what changed. */
    tailoring: v.optional(tailoringValidator),
    /** From reserveDocumentInternal, taken before the work started. */
    reservationId: v.optional(v.id("documentUsage")),
  },
  handler: async (ctx, { reservationId, ...args }) => {
    const now = Date.now();
    if (args.tailoring?.baseResumeId) await owned(ctx, args.tailoring.baseResumeId, args.userId, "Resume");
    if (args.tailoring?.jobId) await owned(ctx, args.tailoring.jobId, args.userId, "Job");
    // Written to the usage ledger with the save; refused at the limit unless reserved.
    const usageId = await chargeDocument(ctx, { userId: args.userId, kind: "resume", reservationId, enforce: true });
    const resumeId = await ctx.db.insert("resumes", {
      userId: args.userId,
      name: args.name,
      fileId: args.fileId,
      fileName: args.fileName,
      fileSize: args.fileSize,
      fileType: "application/pdf",
      content: args.content,
      template: args.template,
      ...(args.tailoring ? { tailoring: args.tailoring } : {}),
      // Seed if empty, never steal — see convex/baseResume.ts
      isActive: await shouldSeedBaseResume(ctx, args.userId),
      createdAt: now,
      updatedAt: now,
    });
    await linkUsage(ctx, usageId, resumeId);
    return resumeId;
  },
});

// ---- bullet questions (agent path) ----

/** The user's base resume (isActive), or null. Its bulletAnswers are the saved facts. */
export const baseResumeForUser = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("resumes")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const base = rows.find((r) => r.isActive === true);
    if (!base) return null;
    return { _id: base._id, name: base.name, bulletAnswers: base.bulletAnswers ?? [] };
  },
});

type QuestionsBlock = {
  questions: BulletQuestion[];
  questionSource: "template" | "ai" | "none";
  questionsError?: string;
  scorecard: ResumeScorecard;
  rule: string;
};

/**
 * Questions + scorecard for content the calling agent wrote. Deterministic by
 * default; `ai` asks the model (rewrite discarded) and falls back to the
 * templated questions if the model is unavailable. Never changes `content`.
 */
async function questionsFor(
  ctx: any,
  args: { userId: string; content: any; jobId?: Id<"jobs">; ai?: boolean; answers?: unknown; meterKeyId?: string }
): Promise<QuestionsBlock> {
  const job: any = args.jobId
    ? await ctx.runQuery(internal.agent.fns.jobsGet, { userId: args.userId, id: args.jobId })
    : null;
  let answers = args.answers;
  if (answers === undefined) {
    const base: any = await ctx.runQuery(internal.agent.fns.baseResumeForUser, { userId: args.userId });
    answers = base?.bulletAnswers ?? [];
  }
  const clean = storedToAnswers(answers);
  const scorecard = scorecardFor(args.content, job);
  let questions: BulletQuestion[] = [];
  let questionSource: QuestionsBlock["questionSource"] = "template";
  let questionsError: string | undefined;
  if (args.ai) {
    try {
      questions = await ctx.runAction(internal.agent.tailor.modelQuestions, {
        userId: args.userId,
        content: args.content,
        company: job?.company,
        role: job?.title,
        jobDescription: job?.description,
        answers: clean,
        meterKeyId: args.meterKeyId,
      });
      questionSource = "ai";
    } catch (err) {
      questionsError = err instanceof Error ? err.message : String(err);
    }
  }
  if (questionSource !== "ai" || questions.length === 0) {
    questions = templatedQuestions(args.content, clean);
    questionSource = "template";
  }
  if (questions.length === 0) questionSource = "none";
  return { questions, questionSource, ...(questionsError ? { questionsError } : {}), scorecard, rule: QUESTIONS_RULE };
}

/** Saves open questions on the resume so the app can show them too. Best effort. */
async function savePending(ctx: any, userId: string, resumeId: Id<"resumes">, questions: BulletQuestion[]): Promise<void> {
  try {
    await ctx.runMutation(internal.documents.setResumeTailorMetaInternal, {
      userId,
      resumeId,
      pendingQuestions: questions,
    });
  } catch (err) {
    console.warn(`savePending ${resumeId}: ${err instanceof Error ? err.message : err}`);
  }
}

/**
 * Questions for an existing resume, BEFORE generating anything, so an agent can
 * ask its human first. Answers already saved (on this resume, or on the base it
 * was tailored from) suppress their questions.
 */
export const resumesQuestions = internalAction({
  args: {
    userId: v.string(),
    id: v.id("resumes"),
    jobId: v.optional(v.id("jobs")),
    ai: v.optional(v.boolean()),
    meterKeyId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<QuestionsBlock & { resumeId: Id<"resumes">; answersOn: Id<"resumes">; answers: unknown[] }> => {
    const resume: any = await ctx.runQuery(internal.agent.fns.resumesGet, { userId: args.userId, id: args.id });
    const answersOn: Id<"resumes"> = resume.tailoredFrom?.baseResumeId ?? resume._id;
    const holder: any =
      answersOn === resume._id
        ? resume
        : await ctx.runQuery(internal.agent.fns.resumesGet, { userId: args.userId, id: answersOn }).catch(() => resume);
    const answers = [...(holder.bulletAnswers ?? []), ...(holder === resume ? [] : resume.bulletAnswers ?? [])];
    const block = await questionsFor(ctx, {
      userId: args.userId,
      content: resume.content ?? {},
      jobId: args.jobId ?? resume.tailoredFrom?.jobId,
      ai: args.ai,
      meterKeyId: args.meterKeyId,
      answers,
    });
    return { resumeId: resume._id, answersOn: holder._id, answers, ...block };
  },
});

/**
 * Saves the human's answers as facts on the BASE resume. Passing a tailored
 * resume's id saves onto the base it came from. A tailored resume can leave out some
 * of the base's jobs and projects, so its item indexes are moved to the base's
 * (matched by company/name and title) before saving. Each answer is {id, answer}
 * using a question id from this API, {mustHave, answer} for a must-have the resume
 * does not show, or {section, index, bullet, answer}.
 *
 * An answer to a must-have question ("The posting requires Kubernetes. Have you used
 * it, and where?") that says yes is saved as a "#" confirmation, filed under the job or
 * project the human named. One that names no place ("I have used Kubernetes") is saved as
 * a skill (index -1, not under any job): every later tailor puts it in the skills section
 * and never in a bullet. One that says no saves nothing and closes the question.
 */
export const resumesAnswer = internalAction({
  args: { userId: v.string(), id: v.id("resumes"), answers: v.any() },
  handler: async (
    ctx,
    args
  ): Promise<{
    savedTo: Id<"resumes">;
    saved: number;
    unresolved: string[];
    bulletAnswers: unknown[];
    confirmed: Array<{ term: string; section: string; index: number; item: string }>;
    declined: string[];
  }> => {
    const resume: any = await ctx.runQuery(internal.agent.fns.resumesGet, { userId: args.userId, id: args.id });
    if (!Array.isArray(args.answers) || args.answers.length === 0) {
      throw new AgentError(400, "invalid_param", "answers must be a non-empty JSON array", 'Example: [{"id":"experience-0-abc12","answer":"about 40 tickets a day"}]');
    }
    const content = resume.content ?? {};
    const resolved = resolveAnswers(content, args.answers, resume.pendingQuestions ?? []);
    const { unresolved } = resolved;
    // Must-have answers become "#" confirmations; a "no" is dropped and reported.
    const job: any = resume.tailoredFrom?.jobId
      ? await ctx.runQuery(internal.agent.fns.jobsGet, { userId: args.userId, id: resume.tailoredFrom.jobId }).catch(() => null)
      : null;
    const { answers, declined, confirmed: yes } = answersToMustHaveQuestions(resolved.answers, resolved.mustHaveQuestions, content, Array.isArray(job?.mustHaves) ? job.mustHaves : []);
    if (answers.length === 0 && declined.length === 0) {
      throw new AgentError(
        400,
        "invalid_param",
        `No usable answers${unresolved.length ? ` (unknown question ids: ${unresolved.join(", ")})` : ""}`,
        "Use ids from 'jk resumes questions --id <same resume>', or pass {section,index,bullet,answer}."
      );
    }
    const target: Id<"resumes"> = resume.tailoredFrom?.baseResumeId ?? resume._id;
    const base: any = target === resume._id ? resume : await ctx.runQuery(internal.agent.fns.resumesGet, { userId: args.userId, id: target });
    const onBase = target === resume._id ? answers : reindexAnswers(content, base.content ?? {}, answers);
    const result: { bulletAnswers: unknown[] } = onBase.length
      ? await ctx.runMutation(internal.documents.saveBulletAnswersInternal, { userId: args.userId, resumeId: target, answers: onBase })
      : { bulletAnswers: base.bulletAnswers ?? [] };
    // Answered questions are no longer pending on the resume they were asked about. A
    // must-have question is answered by its anchor, wherever the human said they used it.
    const anchors = new Set([...answers.filter((a) => isMustHaveAnchor(a.bullet)).map((a) => a.bullet.toLowerCase()), ...declined.map((d) => d.anchor)]);
    if (Array.isArray(resume.pendingQuestions) && resume.pendingQuestions.length) {
      const remaining = resume.pendingQuestions.filter((q: any) =>
        isMustHaveAnchor(q.bullet) ? !anchors.has(String(q.bullet).toLowerCase()) : !isAnswered(answers, q.section, q.index, String(q.bullet ?? ""))
      );
      if (remaining.length !== resume.pendingQuestions.length) await savePending(ctx, args.userId, resume._id, remaining);
    }
    // Placeless confirmations are skills, not tied to any job: reported as "skills".
    const itemName = (a: { section: string; index: number }) => {
      if (a.index < 0) return "skills";
      const it = (content as any)?.[a.section]?.[a.index];
      return String(it?.company ?? it?.name ?? "");
    };
    const confirmed = yes.map((c) => ({ term: c.term, section: c.answer.section, index: c.answer.index, item: itemName(c.answer) }));
    return { savedTo: target, saved: onBase.length, unresolved, bulletAnswers: result.bulletAnswers, confirmed, declined: declined.map((d) => d.term) };
  },
});

function formattedTimestamp(): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const d = new Date();
  const hours24 = d.getHours();
  const hours12 = hours24 % 12 || 12;
  const ampm = hours24 < 12 ? "AM" : "PM";
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${hours12}:${minutes} ${ampm}`;
}

export const resumesGenerate = internalAction({
  args: {
    userId: v.string(),
    personalInfo: v.any(),
    education: v.optional(v.any()),
    experience: v.optional(v.any()),
    projects: v.optional(v.any()),
    skills: v.optional(v.any()),
    certifications: v.optional(v.any()),
    internships: v.optional(v.any()),
    coreCompetencies: v.optional(v.any()),
    earlyCareer: v.optional(v.any()),
    additionalInfo: v.optional(v.any()),
    targetCompany: v.optional(v.string()),
    template: v.optional(v.string()),
    jobId: v.optional(v.id("jobs")),
    aiQuestions: v.optional(v.boolean()),
    /** Internal: the tailor action computes its own questions. */
    skipQuestions: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ id: Id<"resumes">; name: string; fileUrl: string | null } & Partial<QuestionsBlock>> => {
    // Ownership of the job is checked before anything is spent.
    if (args.jobId) await ctx.runQuery(internal.agent.fns.jobsGet, { userId: args.userId, id: args.jobId });
    const reservation = await ctx.runMutation(internal.agent.fns.reserveDocumentInternal, { userId: args.userId, kind: "resume" });
    if (!reservation.allowed || !reservation.reservationId) throw limitReached(reservation.limit);
    const reservationId = reservation.reservationId;
    let saved = false;
    try {
      const content = {
        personalInfo: args.personalInfo,
        education: args.education ?? [],
        experience: args.experience ?? [],
        projects: args.projects ?? [],
        skills: args.skills ?? null,
        certifications: args.certifications ?? [],
        internships: args.internships ?? null,
        coreCompetencies: args.coreCompetencies ?? null,
        earlyCareer: args.earlyCareer ?? null,
        additionalInfo: args.additionalInfo ?? null,
      };

      const template = args.template || "jake";
      const rank = await ctx.runQuery(internal.agent.fns.agentPlanRank, { userId: args.userId });
      const pdfArrayBuffer = await exportResumePdf(content, template, rank);
      const pdfBlob = new Blob([pdfArrayBuffer], { type: "application/pdf" });

      const fileId = await ctx.storage.store(pdfBlob);
      const fileUrl = await ctx.storage.getUrl(fileId);

      const firstName = args.personalInfo?.firstName || "";
      const lastName = args.personalInfo?.lastName || "";
      const formattedTime = formattedTimestamp();
      const companySuffix = args.targetCompany ? ` - ${args.targetCompany}` : "";
      const name = `${firstName} ${lastName} Resume${companySuffix} (${formattedTime})`;
      const fileName = `resume-${firstName}-${lastName}-${formattedTime}.pdf`;

      const id: Id<"resumes"> = await ctx.runMutation(internal.agent.fns.resumesInsertGenerated, {
        userId: args.userId,
        name,
        fileId,
        fileName,
        fileSize: pdfBlob.size,
        content,
        template,
        reservationId,
      });
      saved = true;

      if (args.skipQuestions) return { id, name, fileUrl };
      const block = await questionsFor(ctx, { userId: args.userId, content, jobId: args.jobId, ai: args.aiQuestions });
      await savePending(ctx, args.userId, id, block.questions);
      return { id, name, fileUrl, ...block };
    } finally {
      if (!saved) await ctx.runMutation(internal.agent.fns.releaseDocumentInternal, { userId: args.userId, reservationId }).catch(() => undefined);
    }
  },
});

export const resumesReplaceGenerated = internalMutation({
  args: {
    userId: v.string(),
    id: v.id("resumes"),
    fileId: v.id("_storage"),
    fileName: v.string(),
    fileSize: v.number(),
    content: v.any(),
    template: v.string(),
  },
  handler: async (ctx, { userId, id, ...rest }) => {
    const resume = await owned<any>(ctx, id, userId, "Resume");
    // Swap the stored PDF, dropping the old blob so storage doesn't accumulate
    // orphans on every regeneration.
    if (resume.fileId && resume.fileId !== rest.fileId) await deleteFileIfUnreferenced(ctx, resume.fileId, resume._id);
    await ctx.db.patch(id, {
      fileId: rest.fileId,
      fileName: rest.fileName,
      fileSize: rest.fileSize,
      fileType: "application/pdf",
      content: rest.content,
      template: rest.template,
      updatedAt: Date.now(),
    });
    return { id, name: resume.name };
  },
});

/**
 * Update an existing resume's content IN PLACE and regenerate its PDF.
 *
 * Only the sections passed are changed; everything else is carried over from the
 * stored content, so an agent can add one project without restating the resume.
 * The record keeps its id, name, label, favorite flag and created date — that is
 * the whole point of this endpoint versus `resumesGenerate`, which always makes a
 * new document.
 */
export const resumesUpdateContent = internalAction({
  args: {
    userId: v.string(),
    id: v.id("resumes"),
    personalInfo: v.optional(v.any()),
    education: v.optional(v.any()),
    experience: v.optional(v.any()),
    projects: v.optional(v.any()),
    skills: v.optional(v.any()),
    certifications: v.optional(v.any()),
    internships: v.optional(v.any()),
    coreCompetencies: v.optional(v.any()),
    earlyCareer: v.optional(v.any()),
    additionalInfo: v.optional(v.any()),
    template: v.optional(v.string()),
    jobId: v.optional(v.id("jobs")),
    aiQuestions: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ id: Id<"resumes">; name: string; fileUrl: string | null } & QuestionsBlock> => {
    const existing: any = await ctx.runQuery(internal.agent.fns.resumesGet, {
      userId: args.userId,
      id: args.id,
    });
    if (!existing) throw new AgentError(404, "not_found", "Resume not found");
    if (args.jobId) await ctx.runQuery(internal.agent.fns.jobsGet, { userId: args.userId, id: args.jobId });

    const prev = existing.content ?? {};
    const pick = <T,>(next: T | undefined, fallback: T): T => (next === undefined ? fallback : next);
    const content = {
      personalInfo: pick(args.personalInfo, prev.personalInfo ?? {}),
      education: pick(args.education, prev.education ?? []),
      experience: pick(args.experience, prev.experience ?? []),
      projects: pick(args.projects, prev.projects ?? []),
      skills: pick(args.skills, prev.skills ?? null),
      certifications: pick(args.certifications, prev.certifications ?? []),
      internships: pick(args.internships, prev.internships ?? null),
      coreCompetencies: pick(args.coreCompetencies, prev.coreCompetencies ?? null),
      earlyCareer: pick(args.earlyCareer, prev.earlyCareer ?? null),
      additionalInfo: pick(args.additionalInfo, prev.additionalInfo ?? null),
    };

    const template = args.template || existing.template || "jake";
    const rank = await ctx.runQuery(internal.agent.fns.agentPlanRank, { userId: args.userId });
    const pdfArrayBuffer = await exportResumePdf(content, template, rank);
    const pdfBlob = new Blob([pdfArrayBuffer], { type: "application/pdf" });

    const fileId = await ctx.storage.store(pdfBlob);
    const fileUrl = await ctx.storage.getUrl(fileId);

    const result: { id: Id<"resumes">; name: string } = await ctx.runMutation(
      internal.agent.fns.resumesReplaceGenerated,
      {
        userId: args.userId,
        id: args.id,
        fileId,
        fileName: existing.fileName || "resume.pdf",
        fileSize: pdfBlob.size,
        content,
        template,
      }
    );

    const block = await questionsFor(ctx, {
      userId: args.userId,
      content,
      jobId: args.jobId ?? existing.tailoredFrom?.jobId,
      ai: args.aiQuestions,
    });
    await savePending(ctx, args.userId, result.id, block.questions);
    return { id: result.id, name: result.name, fileUrl, ...block };
  },
});

export const coverLettersInsertGenerated = internalMutation({
  args: {
    userId: v.string(),
    name: v.string(),
    fileId: v.id("_storage"),
    fileName: v.string(),
    fileSize: v.number(),
    content: v.any(),
    template: v.string(),
    /** From reserveDocumentInternal, taken before the work started. */
    reservationId: v.optional(v.id("documentUsage")),
  },
  handler: async (ctx, { reservationId, ...args }) => {
    const now = Date.now();
    // Written to the usage ledger with the save; refused at the limit unless reserved.
    const usageId = await chargeDocument(ctx, { userId: args.userId, kind: "coverLetter", reservationId, enforce: true });
    const coverLetterId = await ctx.db.insert("coverLetters", {
      userId: args.userId,
      name: args.name,
      fileId: args.fileId,
      fileName: args.fileName,
      fileSize: args.fileSize,
      fileType: "application/pdf",
      content: args.content,
      template: args.template,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    await linkUsage(ctx, usageId, coverLetterId);
    return coverLetterId;
  },
});

export const coverLettersGenerate = internalAction({
  args: {
    userId: v.string(),
    personalInfo: v.any(),
    jobInfo: v.any(),
    letterContent: v.any(),
  },
  handler: async (ctx, args): Promise<{ id: Id<"coverLetters">; name: string; fileUrl: string | null }> => {
    const reservation = await ctx.runMutation(internal.agent.fns.reserveDocumentInternal, { userId: args.userId, kind: "coverLetter" });
    if (!reservation.allowed || !reservation.reservationId) throw limitReached(reservation.limit);
    const reservationId = reservation.reservationId;
    let saved = false;
    try {
      const content = {
        personalInfo: args.personalInfo,
        jobInfo: args.jobInfo,
        letterContent: args.letterContent,
      };

      const appBaseUrl = process.env.APP_BASE_URL || "https://www.myjobkompass.com";
      const exportResponse = await fetch(`${appBaseUrl}/api/coverletter/export/jake`, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "x-jk-export-secret": process.env.RESUME_EXPORT_SECRET ?? "",
        },
        body: JSON.stringify({ content }),
      });
      if (!exportResponse.ok) {
        const errorBody = await exportResponse.json().catch(() => ({}));
        throw new AgentError(
          502,
          "generation_failed",
          `Cover letter PDF generation failed: ${errorBody.error || exportResponse.statusText}`,
          errorBody.details
        );
      }
      const pdfArrayBuffer = await exportResponse.arrayBuffer();
      const pdfBlob = new Blob([pdfArrayBuffer], { type: "application/pdf" });

      const fileId = await ctx.storage.store(pdfBlob);
      const fileUrl = await ctx.storage.getUrl(fileId);

      const firstName = args.personalInfo?.firstName || "";
      const lastName = args.personalInfo?.lastName || "";
      const formattedTime = formattedTimestamp();
      const companySuffix = args.jobInfo?.company ? ` - ${args.jobInfo.company}` : "";
      const name = `${firstName} ${lastName} Cover Letter${companySuffix} (${formattedTime})`;
      const fileName = `coverletter-${firstName}-${lastName}-${formattedTime}.pdf`;

      const id: Id<"coverLetters"> = await ctx.runMutation(internal.agent.fns.coverLettersInsertGenerated, {
        userId: args.userId,
        name,
        fileId,
        fileName,
        fileSize: pdfBlob.size,
        content,
        template: "jake",
        reservationId,
      });
      saved = true;

      return { id, name, fileUrl };
    } finally {
      if (!saved) await ctx.runMutation(internal.agent.fns.releaseDocumentInternal, { userId: args.userId, reservationId }).catch(() => undefined);
    }
  },
});

// ---- cover letters ----
export const coverLettersList = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("coverLetters")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ content: _content, ...meta }) => meta);
  },
});

export const coverLettersGet = internalQuery({
  args: { userId: v.string(), id: v.id("coverLetters") },
  handler: async (ctx, { userId, id }) => owned(ctx, id, userId, "Cover letter"),
});

export const coverLettersDelete = internalMutation({
  args: { userId: v.string(), id: v.id("coverLetters") },
  handler: async (ctx, { userId, id }) => {
    const letter = await owned<any>(ctx, id, userId, "Cover letter");
    if (letter.fileId) await deleteFileIfUnreferenced(ctx, letter.fileId, letter._id);
    await ctx.db.delete(id);
  },
});

export const coverLettersDuplicate = internalMutation({
  args: { userId: v.string(), id: v.id("coverLetters") },
  handler: async (ctx, { userId, id }) => {
    const letter = await owned<any>(ctx, id, userId, "Cover letter");
    const now = Date.now();
    return await ctx.db.insert("coverLetters", {
      userId,
      name: `${letter.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
      content: letter.content,
      label: letter.label,
      tags: letter.tags,
      template: letter.template,
    });
  },
});

// ---- email templates ----
export const emailTemplatesList = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("emailTemplates")
      .withIndex("by_user_and_type", (q) => q.eq("userId", userId))
      .collect();
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const emailTemplatesSave = internalMutation({
  args: { userId: v.string(), name: v.string(), type: v.string(), content: emailTemplateContent },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("emailTemplates", { ...args, createdAt: now, updatedAt: now });
  },
});

export const emailTemplatesUpdate = internalMutation({
  args: {
    userId: v.string(),
    id: v.id("emailTemplates"),
    name: v.optional(v.string()),
    type: v.optional(v.string()),
    content: v.optional(emailTemplateContent),
  },
  handler: async (ctx, { userId, id, ...fields }) => {
    await owned(ctx, id, userId, "Email template");
    await ctx.db.patch(id, { ...definedOnly(fields), updatedAt: Date.now() });
  },
});

export const emailTemplatesDelete = internalMutation({
  args: { userId: v.string(), id: v.id("emailTemplates") },
  handler: async (ctx, { userId, id }) => {
    await owned(ctx, id, userId, "Email template");
    await ctx.db.delete(id);
  },
});

// ---- resources ----
export const resourcesList = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("resources")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const resourcesAdd = internalMutation({
  args: {
    userId: v.string(),
    type: v.string(),
    title: v.string(),
    url: v.string(),
    description: v.optional(v.string()),
    notes: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("resources", { ...args, url: checkedLink(args.url), createdAt: now, updatedAt: now });
  },
});

export const resourcesUpdate = internalMutation({
  args: {
    userId: v.string(),
    id: v.id("resources"),
    type: v.optional(v.string()),
    title: v.optional(v.string()),
    url: v.optional(v.string()),
    description: v.optional(v.string()),
    notes: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    category: v.optional(v.string()),
  },
  handler: async (ctx, { userId, id, ...input }) => {
    await owned(ctx, id, userId, "Resource");
    const fields = { ...input, url: checkedOptionalLink(input.url) };
    await ctx.db.patch(id, { ...definedOnly(fields), updatedAt: Date.now() });
  },
});

export const resourcesRemove = internalMutation({
  args: { userId: v.string(), id: v.id("resources") },
  handler: async (ctx, { userId, id }) => {
    await owned(ctx, id, userId, "Resource");
    await ctx.db.delete(id);
  },
});

// ---- threads (read-only) ----
export const threadsList = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    // Only this user's threads, read through the by_user index (never a full table scan).
    const rows = await ctx.db
      .query("threads")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((t) => ({ _id: t._id, title: t.title, createdAt: t.createdAt, updatedAt: t.updatedAt }));
  },
});

export const threadsGet = internalQuery({
  args: { userId: v.string(), id: v.id("threads") },
  handler: async (ctx, { userId, id }) => {
    const thread = await owned<any>(ctx, id, userId, "Thread");
    const messages = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("threadId", id))
      .collect();
    return { thread, messages };
  },
});

// ---- interview preps ----
const prepFields = {
  jobId: v.optional(v.id("jobs")),
  interviewerName: v.optional(v.string()),
  interviewerRole: v.optional(v.string()),
  interviewerEmail: v.optional(v.string()),
  interviewDate: v.optional(v.string()),
  meetingLink: v.optional(v.string()),
  phoneBackup: v.optional(v.string()),
  compensationTarget: v.optional(v.string()),
  resumeUsed: v.optional(v.string()),
  status: v.optional(v.string()),
  elevatorPitch: v.optional(v.string()),
  roleSummary: v.optional(v.string()),
  flashcards: v.optional(v.array(flashcardValidator)),
  stories: v.optional(v.array(storyValidator)),
  requirementMatches: v.optional(v.array(requirementMatchValidator)),
  questionsToAsk: v.optional(v.array(questionToAskValidator)),
  trapsAndGuardrails: v.optional(v.array(trapValidator)),
  checklist: v.optional(v.array(checklistItemValidator)),
  callNotes: v.optional(v.string()),
};

export const interviewPrepsList = internalQuery({
  args: { userId: v.string(), jobId: v.optional(v.id("jobs")) },
  handler: async (ctx, { userId, jobId }) => {
    const rows = await ctx.db
      .query("interviewPreps")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows
      .filter((r) => !jobId || r.jobId === jobId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => ({
        _id: r._id, company: r.company, role: r.role, status: r.status, jobId: r.jobId,
        interviewDate: r.interviewDate, interviewerName: r.interviewerName,
        flashcards: r.flashcards.length, stories: r.stories.length, updatedAt: r.updatedAt,
      }));
  },
});

export const interviewPrepsGet = internalQuery({
  args: { userId: v.string(), id: v.id("interviewPreps") },
  handler: async (ctx, { userId, id }) => owned(ctx, id, userId, "Interview prep"),
});

export const interviewPrepsAdd = internalMutation({
  args: { userId: v.string(), company: v.string(), role: v.string(), ...prepFields },
  handler: async (ctx, args) => {
    if (args.jobId) await owned(ctx, args.jobId, args.userId, "Job");
    const now = Date.now();
    return await ctx.db.insert("interviewPreps", {
      ...args,
      status: args.status ?? "upcoming",
      flashcards: args.flashcards ?? [],
      stories: args.stories ?? [],
      questionsToAsk: args.questionsToAsk ?? [],
      checklist: args.checklist ?? [],
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const interviewPrepsUpdate = internalMutation({
  args: {
    userId: v.string(),
    id: v.id("interviewPreps"),
    company: v.optional(v.string()),
    role: v.optional(v.string()),
    ...prepFields,
  },
  handler: async (ctx, { userId, id, ...fields }) => {
    await owned(ctx, id, userId, "Interview prep");
    if (fields.jobId) await owned(ctx, fields.jobId, userId, "Job");
    await ctx.db.patch(id, { ...definedOnly(fields), updatedAt: Date.now() });
  },
});

export const interviewPrepsRemove = internalMutation({
  args: { userId: v.string(), id: v.id("interviewPreps") },
  handler: async (ctx, { userId, id }) => {
    await owned(ctx, id, userId, "Interview prep");
    await ctx.db.delete(id);
  },
});

// ---- agent activity log ----

const identityArg = v.object({ agentName: v.string(), agentId: v.string(), model: v.string(), provider: v.string() });

const rowMetaFields = {
  keyId: v.optional(v.id("agentApiKeys")),
  identitySource: v.optional(v.union(v.literal("key"), v.literal("header"), v.literal("profile"), v.literal("none"))),
  modelSource: v.optional(v.union(v.literal("key"), v.literal("header"), v.literal("body"), v.literal("none"))),
  client: v.optional(v.string()),
};

const activityRowArg = v.object({
  agentName: v.string(),
  agentId: v.string(),
  model: v.string(),
  provider: v.string(),
  actionType: v.string(),
  source: v.union(v.literal("api"), v.literal("external")),
  route: v.optional(v.string()),
  target: v.optional(v.string()),
  summary: v.string(),
  status: v.union(v.literal("success"), v.literal("error")),
  errorMessage: v.optional(v.string()),
  latencyMs: v.optional(v.number()),
  inputTokens: v.optional(v.number()),
  outputTokens: v.optional(v.number()),
  costUsd: v.optional(v.number()),
  bodyHash: v.optional(v.string()),
  ...rowMetaFields,
});

// ---- job follow-ups (down here because they use identityArg) ----

/** Records one follow-up on the caller's job. Only inserts: the job (status, updatedAt) is left as it is. */
export const jobsFollowUpsAdd = internalMutation({
  args: {
    userId: v.string(),
    identity: v.optional(identityArg),
    identityMeta: v.optional(v.object(rowMetaFields)),
    jobId: v.id("jobs"),
    channel: v.string(),
    recipient: v.string(),
    followUpNumber: v.number(),
    totalFollowUps: v.optional(v.number()),
    sentAt: v.optional(v.union(v.number(), v.string())),
    subject: v.optional(v.string()),
    summary: v.string(),
    body: v.optional(v.string()),
  },
  handler: async (ctx, { userId, identity, identityMeta: _meta, jobId, ...input }) => {
    await owned(ctx, jobId, userId, "Job");
    let fields: FollowUpFields;
    try {
      fields = parseFollowUp(input, Date.now());
    } catch (err) {
      if (err instanceof FollowUpInputError) throw new AgentError(400, "invalid_param", err.message, "GET /agent/schema describes every route's params.");
      throw err;
    }
    if ((await followUpsOf(ctx, jobId, userId)).length >= MAX_FOLLOW_UPS_PER_JOB) {
      throw new AgentError(409, "limit_reached", `This job already has ${MAX_FOLLOW_UPS_PER_JOB} follow-ups logged, the most a job can hold.`);
    }
    const loggedBy = identity && identity.agentName !== UNKNOWN ? identity.agentName : undefined;
    const id = await ctx.db.insert("jobFollowUps", { ...fields, userId, jobId, ...(loggedBy ? { loggedBy } : {}) });
    return followUpOut((await ctx.db.get(id))!);
  },
});

export const jobsFollowUpsList = internalQuery({
  args: { userId: v.string(), jobId: v.id("jobs") },
  handler: async (ctx, { userId, jobId }) => {
    await owned(ctx, jobId, userId, "Job");
    return await followUpsOf(ctx, jobId, userId);
  },
});

/** Automatic log row written by dispatch.ts after a write route (sanitized there by automaticRow). */
export const activityRecord = internalMutation({
  args: { userId: v.string(), row: activityRowArg },
  handler: async (ctx, { userId, row }) => {
    await ctx.db.insert("agentActivityLog", { ...row, userId, timestamp: Date.now() });
  },
});

/** POST /agent/activity: an action the agent took outside JobKompass (email sent, Slack message...). */
export const activityLog = internalMutation({
  args: {
    userId: v.string(),
    identity: identityArg,
    identityMeta: v.optional(v.object(rowMetaFields)),
    actionType: v.string(),
    summary: v.string(),
    target: v.optional(v.string()),
    status: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    latencyMs: v.optional(v.number()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    costUsd: v.optional(v.number()),
    bodyHash: v.optional(v.string()),
    model: v.optional(v.string()),
  },
  handler: async (ctx, { userId, identity, identityMeta, ...input }) => {
    const row = sanitizeExternal(identity, input, identityMeta ?? {});
    const timestamp = Date.now();
    const { keyId: _keyId, ...rest } = withoutUndefined(row);
    const id = await ctx.db.insert("agentActivityLog", {
      ...rest,
      ...(identityMeta?.keyId ? { keyId: identityMeta.keyId } : {}),
      userId,
      timestamp,
    });
    return {
      id,
      timestamp,
      agentName: row.agentName,
      agentId: row.agentId,
      model: row.model,
      provider: row.provider,
      identitySource: row.identitySource ?? "none",
      modelSource: row.modelSource ?? "none",
      actionType: row.actionType,
      status: row.status,
    };
  },
});

const activityFilterArgs = {
  userId: v.string(),
  agent: v.optional(v.string()),
  agentId: v.optional(v.string()),
  model: v.optional(v.string()),
  actionType: v.optional(v.string()),
  status: v.optional(v.string()),
  from: v.optional(v.string()),
  to: v.optional(v.string()),
};

export type ActivityFilters = {
  userId: string;
  agent?: string;
  agentId?: string;
  model?: string;
  actionType?: string;
  status?: string;
  from?: string;
  to?: string;
};

/** The caller's rows, newest first, on the most selective index; remaining filters applied after. */
export function activityQuery(ctx: QueryCtx, f: ActivityFilters) {
  if (f.status !== undefined && f.status !== "success" && f.status !== "error") {
    throw new Error(`${INVALID_ACTIVITY}status must be success or error`);
  }
  const from = parseTime("from", f.from);
  const to = parseTime("to", f.to);
  const range = (q: any) => {
    let r = q;
    if (from !== undefined) r = r.gte("timestamp", from);
    if (to !== undefined) r = r.lte("timestamp", to);
    return r;
  };
  const table = ctx.db.query("agentActivityLog");
  const base = f.agent
    ? table.withIndex("by_user_agent", (q) => range(q.eq("userId", f.userId).eq("agentName", f.agent!)))
    : f.model
    ? table.withIndex("by_user_model", (q) => range(q.eq("userId", f.userId).eq("model", f.model!)))
    : f.actionType
    ? table.withIndex("by_user_action", (q) => range(q.eq("userId", f.userId).eq("actionType", f.actionType!)))
    : table.withIndex("by_user_time", (q) => range(q.eq("userId", f.userId)));
  return base.order("desc").filter((q) => {
    const conds = [];
    if (f.model) conds.push(q.eq(q.field("model"), f.model));
    if (f.actionType) conds.push(q.eq(q.field("actionType"), f.actionType));
    if (f.agentId) conds.push(q.eq(q.field("agentId"), f.agentId));
    if (f.status) conds.push(q.eq(q.field("status"), f.status));
    return conds.length ? q.and(...conds) : true;
  });
}

export function activityOut(r: Doc<"agentActivityLog">) {
  const { _id, _creationTime: _c, userId: _u, ...rest } = r;
  return { id: _id, ...rest };
}

/**
 * Per row, the current name of the key it was made with and whether that key carries an identity
 * now (read at display time; rows store only the key id). Only the user's own keys are named.
 */
export async function keyInfoFor(ctx: QueryCtx, userId: string, rows: { keyId?: Id<"agentApiKeys"> }[]) {
  const cache = new Map<string, { keyName: string; keyScoped: boolean } | null>();
  for (const r of rows) {
    if (!r.keyId || cache.has(r.keyId)) continue;
    const key = await ctx.db.get(r.keyId);
    cache.set(r.keyId, key && key.userId === userId ? { keyName: key.name, keyScoped: isScoped(keyIdentityOf(key)) } : null);
  }
  return (r: { keyId?: Id<"agentApiKeys"> }) => (r.keyId ? cache.get(r.keyId) ?? null : null);
}

export const activityList = internalQuery({
  args: { ...activityFilterArgs, limit: v.optional(v.number()), cursor: v.optional(v.string()) },
  handler: async (ctx, { limit, cursor, ...f }) => {
    const numItems = Math.min(200, Math.max(1, Math.floor(limit ?? 50)));
    const page = await activityQuery(ctx, f).paginate({ numItems, cursor: cursor ?? null });
    const keyOf = await keyInfoFor(ctx, f.userId, page.page);
    const items = page.page.map((r) => ({ ...activityOut(r), keyName: keyOf(r)?.keyName }));
    return { items, cursor: page.isDone ? null : page.continueCursor, isDone: page.isDone };
  },
});

export const activitySummary = internalQuery({
  args: activityFilterArgs,
  handler: async (ctx, f) => {
    const rows = await activityQuery(ctx, f).take(SUMMARY_SCAN_CAP + 1);
    const truncated = rows.length > SUMMARY_SCAN_CAP;
    return summarize(truncated ? rows.slice(0, SUMMARY_SCAN_CAP) : rows, truncated);
  },
});
