/**
 * The tailor-and-save pipeline shared by every server path that writes a tailored resume:
 * the Next.js routes (via ./tailorServer, signed-in Convex client) and the agent API
 * (convex/agent/tailor.ts, internal functions with an explicit userId). Only storage and
 * PDF rendering differ between them, so those come in as a TailorStore.
 *
 * Relative imports only: this file is bundled into Convex node actions too.
 */
import type { Id } from "../../convex/_generated/dataModel";
import { describeResumeChanges, type ResumeChange, type ResumeMarks } from "../onboarding/resumeChanges";
import { tailoredResumeName } from "../emailAgent/draftMessage";
import { mustHavesForJob, scoreMustHaves, countPdfPages, type MustHaves } from "../chat/mustHaves";
import { canUseResumeTemplate, isValidResumeTemplateId } from "../templates";
import type { PlanRank } from "../../convex/plans";
import { sanitizeAnswers, sourceWithAnswers, type BulletAnswer, type BulletQuestion } from "./bulletQuestions";
import {
  accountForLength,
  droppedAtLevel,
  fillBetween,
  MAX_TRIM_LEVEL,
  ownerFactTerms,
  pageBudget,
  remapAnswers,
  remapQuestions,
  trimForBudget,
  writerBase,
  type ItemCount,
  type PageBudget,
  type TrimReport,
} from "./lengthBudget";
import { affirmativeAnswerText, ownerStatementLines } from "./ownerFacts";
import { scoreResume, type ResumeScorecard } from "./scorecard";
import { tailorResume } from "./tailorResume";
import type { ResumeContent } from "./types";

/** The base resume row (or an unsaved upload) that a tailored copy is written from. */
export interface TailorBase {
  _id?: Id<"resumes">;
  name?: string;
  content?: any;
  bulletAnswers?: Array<BulletAnswer & { answeredAt?: number }>;
}

export interface TailorJob {
  _id?: Id<"jobs">;
  title: string;
  company: string;
  description?: string;
  skills?: string[];
  keywords?: string[];
  /** Must-haves stored on the job by an earlier run, and the description fingerprint they belong to. */
  mustHaves?: string[];
  mustHavesKey?: string;
}

/** What resumes.tailoring stores; the Documents UI tints changed sections from it. */
export interface TailoringRecord {
  jobId?: Id<"jobs">;
  jobTitle?: string;
  jobCompany?: string;
  baseResumeId?: Id<"resumes">;
  baseResumeName?: string;
  pages?: number;
  changes: ResumeChange[];
  marks?: ResumeMarks;
  mustHaves?: MustHaves;
}

export interface PendingQuestion {
  id: string;
  section: BulletQuestion["section"];
  index: number;
  bullet: string;
  question: string;
  example?: string;
}

/** Where a tailored resume gets rendered and saved. */
export interface TailorStore {
  saveAnswers(baseResumeId: Id<"resumes">, answers: BulletAnswer[]): Promise<void>;
  renderPdf(content: ResumeContent, templateId: string): Promise<Uint8Array>;
  storePdf(pdf: Uint8Array): Promise<Id<"_storage">>;
  insertResume(row: {
    name: string;
    fileId: Id<"_storage">;
    fileName: string;
    fileSize: number;
    content: ResumeContent;
    template: string;
    tailoring: TailoringRecord;
  }): Promise<Id<"resumes">>;
  /** Only needed by callers that pass replaceResumeId. Also counts the re-run against the monthly limit. */
  replaceResume?(row: {
    resumeId: Id<"resumes">;
    fileId: Id<"_storage">;
    fileName: string;
    fileSize: number;
    content: ResumeContent;
  }): Promise<void>;
  setTailorMeta(meta: {
    resumeId: Id<"resumes">;
    tailoredFrom?: { baseResumeId: Id<"resumes">; jobId?: Id<"jobs"> };
    pendingQuestions: PendingQuestion[];
  }): Promise<void>;
  /** Stores the job's extracted must-have list so every later run scores the same list. */
  saveJobMustHaves?(jobId: Id<"jobs">, mustHaves: string[], mustHavesKey: string): Promise<void>;
}

export interface TailorCoreInput {
  baseResume: TailorBase;
  job: TailorJob;
  templateId: string;
  premium: boolean;
  /** Answers given in this request. Saved onto the base resume and used together with the stored ones. */
  extraAnswers?: BulletAnswer[];
  /**
   * The account owner's saved preferences and one-off instruction. Their affirmative
   * statements of fact ground the fact guard (see ownerFacts.ts); bans and wording
   * requests never do. Callers must only pass text the owner wrote.
   */
  instructions?: string[];
  /** Re-run for an existing tailored resume: replace its content and PDF in place. */
  replaceResumeId?: Id<"resumes">;
  /** Display name of a resume being replaced, so a re-run keeps its name. */
  replaceFileName?: string;
}

export interface TailorAndSaveResult {
  resumeId: Id<"resumes">;
  storageId: Id<"_storage">;
  fileName: string;
  displayName: string;
  content: ResumeContent;
  questions: BulletQuestion[];
  scorecard: ResumeScorecard;
  mustHaves: MustHaves;
  changes: ResumeChange[];
  marks: ResumeMarks;
  pages?: number;
  model: string;
  /**
   * The length budget and what meeting it took: the page cap and bullets-per-role target,
   * whether the rendered PDF fits, the ladder level used, each job and project kept with
   * its bullet count, and what was trimmed for length. `lost` lists anything missing that
   * the budget did not trim (should always be empty: the writer must keep every item).
   */
  budget: TailorBudget;
}

export interface TailorBudget extends PageBudget {
  /** Rendered page count of the saved PDF (undefined when it could not be read). */
  finalPages?: number;
  fits: boolean;
  trim: TrimReport;
  kept: ItemCount[];
  bulletsKept: number;
  trimmed: { items: Array<{ section: "experience" | "projects"; name: string }>; bullets: number };
  lost: { items: Array<{ section: "experience" | "projects"; name: string }>; bullets: Array<{ section: "experience" | "projects"; name: string; count: number }> };
}

/** Plan rank 1 (starter) and above gets the stronger writer. */
export function isPremiumRank(rank: unknown): boolean {
  return typeof rank === "number" && rank >= 1;
}

/** Stored answers plus new ones; a newer answer about the same bullet wins. */
export function mergeAnswers(stored: unknown, extra: unknown): BulletAnswer[] {
  const out = new Map<string, BulletAnswer>();
  const key = (a: BulletAnswer) => `${a.section}|${a.index}|${a.bullet.replace(/\s+/g, " ").trim().toLowerCase()}`;
  for (const a of [...sanitizeAnswers(stored), ...sanitizeAnswers(extra)]) out.set(key(a), a);
  return [...out.values()];
}

/** Saved resume preferences first, then this request's one-off instruction, as the app sends them. */
export function tailorInstructions(preferences: unknown, oneOff?: string | null): string[] {
  const prefs = Array.isArray(preferences) ? preferences.filter((p): p is string => typeof p === "string") : [];
  const extra = typeof oneOff === "string" ? oneOff.trim() : "";
  return [...prefs, ...(extra ? [extra] : [])];
}

/**
 * Template for a new tailored resume: an explicit choice, then the account default from
 * Settings (already dropped when above the plan), then the base resume's own template when
 * the plan allows it, then Jake.
 */
export function pickTailorTemplate(input: {
  explicit?: string | null;
  accountDefault?: string | null;
  baseTemplate?: string | null;
  rank: unknown;
}): string {
  if (input.explicit) return input.explicit;
  if (input.accountDefault) return input.accountDefault;
  const rank = (typeof input.rank === "number" ? input.rank : 0) as PlanRank;
  if (input.baseTemplate && canUseResumeTemplate(input.baseTemplate, rank)) return input.baseTemplate;
  return "jake";
}

/** Shown when an explicitly requested template is above the plan and Jake was used instead. */
export function templateFallbackNotice(requested: string): string {
  return `Your plan doesn't include ${requested}; used jake instead. Upgrade to use it.`;
}

/**
 * pickTailorTemplate for the agent API, where an explicit template above the plan falls
 * back to Jake with a notice instead of failing. Unknown ids pass through unchanged so they
 * still fail as invalid rather than reading as an upgrade prompt.
 */
export function pickTailorTemplateWithNotice(input: {
  explicit?: string | null;
  accountDefault?: string | null;
  baseTemplate?: string | null;
  rank: unknown;
}): { template: string; notice?: string } {
  const template = pickTailorTemplate(input);
  const rank = (typeof input.rank === "number" ? input.rank : 0) as PlanRank;
  if (input.explicit && isValidResumeTemplateId(input.explicit) && !canUseResumeTemplate(input.explicit, rank)) {
    return { template: "jake", notice: templateFallbackNotice(input.explicit) };
  }
  return { template };
}

/** The original base a resume was tailored from, or undefined when it is not a tailored copy. */
export function originalBaseId(row: {
  tailoredFrom?: { baseResumeId?: Id<"resumes"> } | null;
  tailoring?: { baseResumeId?: Id<"resumes"> } | null;
}): Id<"resumes"> | undefined {
  return row.tailoredFrom?.baseResumeId ?? row.tailoring?.baseResumeId ?? undefined;
}

export class TailorFailedError extends Error {
  constructor() {
    super("The resume could not be written this time. Try again.");
  }
}

/**
 * Tailors a base resume to one job with the shared writer, renders the PDF, saves it to
 * Documents (or replaces an existing tailored resume in place) and records where it came
 * from and which questions are still open.
 */
export async function tailorAndSaveWith(store: TailorStore, input: TailorCoreInput): Promise<TailorAndSaveResult> {
  const { baseResume, job, templateId, premium } = input;
  const baseContent = (baseResume.content ?? {}) as ResumeContent;
  const newAnswers = sanitizeAnswers(input.extraAnswers);
  const answers = mergeAnswers(baseResume.bulletAnswers ?? [], newAnswers);

  // Answers are the user's facts: keep them on the base even if this write fails.
  if (baseResume._id && newAnswers.length) await store.saveAnswers(baseResume._id, newAnswers);

  // The posting's must-haves come first: they decide which bullets the writer sees and
  // which survive the length budget.
  const mustHaveTerms = await mustHavesForJob(
    job,
    job._id && store.saveJobMustHaves ? (terms, key) => store.saveJobMustHaves!(job._id!, terms, key) : undefined
  ).catch(() => [] as string[]);
  const ownerStatements = ownerStatementLines(input.instructions);
  const relevance = {
    mustHaves: mustHaveTerms,
    text: `${job.title}\n${job.description ?? ""}`,
    ownerFacts: ownerFactTerms(ownerStatements, baseContent),
  };
  const budget = pageBudget(input.instructions);

  // The writer sees every job and project, each with its most relevant bullets (and every
  // bullet the owner answered a question about). The fact guard still reads the full base
  // plus the owner's answers; trimming never adds to it.
  const writerInput = writerBase(baseContent, relevance, budget.bulletsPerRole, answers.map((a) => a.bullet)) as ResumeContent;
  const factSource = sourceWithAnswers(
    baseContent,
    answers.map((a) => ({ ...a, answer: affirmativeAnswerText(a.answer) })).filter((a) => a.answer)
  );

  const tailored = await tailorResume({
    baseContent: writerInput,
    factSource,
    company: job.company,
    role: job.title,
    jobDescription: job.description,
    answers: remapAnswers(answers, baseContent, writerInput),
    premium,
    instructions: input.instructions,
    // Only the signed-in owner's saved preferences and one-off instruction reach here.
    instructionsFromOwner: true,
    length: { pages: budget.pages, bulletsPerRole: budget.bulletsPerRole },
  });
  if (!tailored) throw new TailorFailedError();

  // Must-haves count only when the candidate's own words show them: the base resume, their
  // answers and their own affirmative statements. Never the posting or the model's rewrite.
  const mustHaves = scoreMustHaves(mustHaveTerms, { base: baseContent, answers: answers.map((a) => a.answer), ownerStatements });

  // Enforce the budget on the RENDERED PDF: trim by relevance, render, count pages, and
  // step to a stricter level until it fits (or the ladder runs out). Trimming only removes
  // what the writer returned, after the fact guard, so it can never add a claim.
  const written = tailored.resume as ResumeContent;
  type Attempt = { content: ResumeContent; pdf: Uint8Array; pages: number | undefined; level: number };
  const render = async (candidate: ResumeContent, level: number): Promise<Attempt> => {
    const rendered = await store.renderPdf(candidate, templateId);
    return { content: candidate, pdf: rendered, pages: await countPdfPages(new Uint8Array(rendered)), level };
  };
  let best: Attempt | null = null;
  let loosest: Attempt | null = null;
  for (let level = 0; level <= MAX_TRIM_LEVEL; level++) {
    const attempt = await render(trimForBudget(written, relevance, level, budget.bulletsPerRole).resume as ResumeContent, level);
    // Unknown page count: nothing to compare against, keep the target shape.
    if (attempt.pages === undefined) {
      best = attempt;
      break;
    }
    if (!best || best.pages === undefined || attempt.pages < best.pages) best = attempt;
    if (attempt.pages <= budget.pages) {
      // The ladder steps in whole levels, so the level that fits can leave part of the
      // page empty. While the render still fits (binary search: a few renders each), put
      // back first the jobs and projects this level dropped, best match first, then the
      // most relevant bullets the target shape kept in the items now shown.
      if (loosest && level > 0) {
        const fits = (a: Attempt) => a.pages !== undefined && a.pages <= budget.pages;
        const dropped = droppedAtLevel(written, relevance, level, budget.bulletsPerRole);
        let lo = 0;
        let hi = dropped.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          const keys = dropped.slice(0, mid).map((d) => d.key);
          const filled = await render(trimForBudget(written, relevance, level, budget.bulletsPerRole, keys).resume as ResumeContent, level);
          if (fits(filled)) {
            lo = mid;
            best = filled;
          } else hi = mid - 1;
        }
        const fill = fillBetween(best.content, loosest.content, relevance);
        lo = 0;
        hi = fill.count;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          const filled = await render(fill.withBullets(mid) as ResumeContent, level);
          if (fits(filled)) {
            lo = mid;
            best = filled;
          } else hi = mid - 1;
        }
      }
      break;
    }
    loosest ??= attempt;
  }
  // Nothing fit: the gentlest trim with the fewest pages, never a harsher one for no gain.
  const { content, pdf, pages, level } = best!;
  const questions = remapQuestions(tailored.questions, written, content);
  const accounting = accountForLength({ base: baseContent, writerInput, written, final: content });
  if (accounting.lost.items.length || accounting.lost.bullets.length) {
    console.warn("[tailorAndSave] content missing that the length budget did not trim", JSON.stringify(accounting.lost).slice(0, 400));
  }
  const bulletsKept = accounting.kept.reduce((n, k) => n + k.bullets, 0);
  const writtenBullets = (["experience", "projects"] as const).reduce(
    (n, section) => n + (written[section] ?? []).reduce((m: number, item: any) => m + (Array.isArray(item?.details) ? item.details.length : 0), 0),
    0
  );
  const budgetResult: TailorBudget = {
    ...budget,
    finalPages: pages,
    fits: pages === undefined || pages <= budget.pages,
    trim: {
      level,
      droppedItems: accounting.trimmed.items,
      droppedBullets: Math.max(0, writtenBullets - bulletsKept),
      droppedSkillLines: trimForBudget(written, relevance, level, budget.bulletsPerRole).report.droppedSkillLines,
      bullets: bulletsKept,
    },
    kept: accounting.kept,
    bulletsKept,
    trimmed: accounting.trimmed,
    lost: accounting.lost,
  };
  const scorecard = scoreResume(content, { mustHaves });
  const { changes, marks } = describeResumeChanges(baseContent, content, {
    role: job.title,
    length: { pages: budget.pages, trimmed: accounting.trimmed, lost: accounting.lost },
  });
  const storageId = await store.storePdf(pdf);

  const named = tailoredResumeName({ content, company: job.company, role: job.title });
  const fileName = input.replaceFileName || named.fileName;
  const tailoring: TailoringRecord = {
    jobId: job._id,
    jobTitle: job.title,
    jobCompany: job.company,
    baseResumeId: baseResume._id,
    baseResumeName: baseResume.name,
    pages,
    changes,
    marks,
    mustHaves,
  };

  let resumeId: Id<"resumes">;
  if (input.replaceResumeId) {
    if (!store.replaceResume) throw new Error("This caller cannot replace a resume in place.");
    resumeId = input.replaceResumeId;
    await store.replaceResume({ resumeId, fileId: storageId, fileName, fileSize: pdf.length, content });
  } else {
    resumeId = await store.insertResume({
      name: named.displayName,
      fileId: storageId,
      fileName,
      fileSize: pdf.length,
      content,
      template: templateId,
      tailoring,
    });
  }

  await store
    .setTailorMeta({
      resumeId,
      ...(baseResume._id ? { tailoredFrom: { baseResumeId: baseResume._id, ...(job._id ? { jobId: job._id } : {}) } } : {}),
      pendingQuestions: questions.map((q) => ({
        id: q.id,
        section: q.section,
        index: q.index,
        bullet: q.bullet,
        question: q.question,
        ...(q.example ? { example: q.example } : {}),
      })),
    })
    .catch((e: unknown) => console.warn("[tailorAndSave] tailor meta not saved", e instanceof Error ? e.message.slice(0, 200) : e));

  return {
    resumeId,
    storageId,
    fileName,
    displayName: named.displayName,
    content,
    questions,
    scorecard,
    mustHaves,
    changes,
    marks,
    pages,
    model: tailored.model,
    budget: budgetResult,
  };
}
