/**
 * The tailor-and-save pipeline shared by every server path that writes a tailored resume:
 * the Next.js routes (via ./tailorServer, signed-in Convex client) and the agent API
 * (convex/agent/tailor.ts, internal functions with an explicit userId). Only storage and
 * PDF rendering differ between them, so those come in as a TailorStore.
 *
 * Relative imports only: this file is bundled into Convex node actions too.
 */
import type { Id } from "../../convex/_generated/dataModel";
import { describeAnswerUpdate, describeResumeChanges, type ResumeChange, type ResumeMarks } from "../onboarding/resumeChanges";
import { tailoredResumeName } from "../emailAgent/draftMessage";
import { mustHavesForJob, scoreMustHaves, countPdfPages, lastPageFill, type MustHaves } from "../chat/mustHaves";
import { canUseResumeTemplate, isValidResumeTemplateId } from "../templates";
import type { PlanRank } from "../../convex/plans";
import { addConfirmedSkills, answerFactSource, confirmedSkillsFor, rewriteAnsweredBullets, skillConfirmations, type AppliedAnswer, type ConfirmedSkill } from "./answerRewrite";
import { bulletSimilarity, matchBullet, MAX_QUESTIONS, reindexAnswers, sanitizeAnswers, type BulletAnswer, type BulletQuestion } from "./bulletQuestions";
import { fitToPages, type BulletSelection, type FitResult, type SelectionJob } from "./bulletSelection";
import { answersToMustHaveQuestions, isMustHaveAnchor, isMustHaveQuestion, mergeQuestions, mustHaveQuestions } from "./mustHaveConfirm";
import { affirmativeAnswerText, ownerStatementLines } from "./ownerFacts";
import { scoreResume, type ResumeScorecard } from "./scorecard";
import { confineConfirmedSkills, placeConfirmations } from "./confirmedSkills";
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
  /** Only needed by callers that pass replaceResumeId. Also records the re-run (the first one on a resume is free). */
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
  /**
   * Replaces the stored tailoring record (what changed, marks, must-haves) after an
   * in-place rewrite, so "What changed and why" describes the latest version. Only needed
   * by callers that rewrite in place.
   */
  setTailoring?(resumeId: Id<"resumes">, tailoring: TailoringRecord): Promise<void>;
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
  /** Answers update only: the bullets it rewrote. */
  applied?: AppliedAnswer[];
  /** Answers update only: the skills the candidate confirmed ("I have this") that went on the resume. */
  confirmed?: ConfirmedSkill[];
  /** Answers update only: must-haves the candidate said they have not used (nothing saved for them). */
  declined?: string[];
  /** Tailor only: what the writer was given and what the page guard trimmed. */
  selection?: SelectionSummary;
}

/** What the bullet selection and the page guard did on one tailor run. */
export interface SelectionSummary {
  pages: number;
  bulletsPerRole: number;
  kept: Array<{ section: "experience" | "projects"; name: string; bullets: number }>;
  dropped: Array<{ section: "experience" | "projects"; name: string }>;
  trimmedBullets: number;
  swaps: BulletSelection["swaps"];
  /** Must-haves the base resume does not show anywhere: asked about, never written. */
  notOnBase: string[];
  pageGuard: {
    renders: number;
    fits: boolean;
    trimmed: FitResult["trimmed"];
    removedItems: FitResult["removedItems"];
    /** Bullets put back after the trim because the last page had room. */
    refilled: FitResult["refilled"];
    /** How much of the last page is used (0 to 1), when measured. */
    lastPageFill?: number;
  };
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
  // Only known ids: the template ends up in a URL that carries the export secret.
  if (input.explicit && isValidResumeTemplateId(input.explicit)) return input.explicit;
  if (input.accountDefault && isValidResumeTemplateId(input.accountDefault)) return input.accountDefault;
  const rank = (typeof input.rank === "number" ? input.rank : 0) as PlanRank;
  if (input.baseTemplate && isValidResumeTemplateId(input.baseTemplate) && canUseResumeTemplate(input.baseTemplate, rank)) return input.baseTemplate;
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
  // A "#" confirmation is filed by what its answer says (./confirmedSkills.ts): under the
  // job or project it names, else placeless (skills only), whatever index it came with.
  const newAnswers = placeConfirmations(sanitizeAnswers(input.extraAnswers), baseContent);
  const answers = placeConfirmations(mergeAnswers(baseResume.bulletAnswers ?? [], newAnswers), baseContent);

  // Answers are the user's facts: keep them on the base even if this write fails.
  if (baseResume._id && newAnswers.length) await store.saveAnswers(baseResume._id, newAnswers);

  // The must-haves first: the bullet selection ranks by them (stored on the job after the
  // first extraction, so this is usually instant).
  const mustHaveTerms = await mustHavesForJob(
    job,
    job._id && store.saveJobMustHaves ? (terms, key) => store.saveJobMustHaves!(job._id!, terms, key) : undefined
  ).catch(() => [] as string[]);
  const select = selectionJob(job, mustHaveTerms);
  const tailored = await tailorResume({
    baseContent,
    company: job.company,
    role: job.title,
    jobDescription: job.description,
    answers,
    premium,
    instructions: input.instructions,
    // Only the signed-in owner's saved preferences and one-off instruction reach here.
    instructionsFromOwner: true,
    select,
  });
  if (!tailored) throw new TailorFailedError();

  // A skill the candidate confirmed ("#graphql") goes in the skills section, through the
  // same checker as the answers update, so the confirmation lands on the page even when the
  // writer left it out. Skills are not tied to one job: a confirmation filed under a job the
  // selection left out still counts (base indexes; addConfirmedSkills uses only the term).
  // Then each confirmed skill appears once: skills (and the summary at most), and a bullet
  // only of the job or project its answer names.
  const selection = tailored.selection;
  const confirmations = skillConfirmations(answers.filter((a) => isMustHaveAnchor(a.bullet)), mustHaveTerms);
  const written = confirmations.length
    ? confineConfirmedSkills(
        addConfirmedSkills({
          resume: tailored.resume,
          baseContent,
          source: answerFactSource({ baseContent, answers: [], groundingAnswers: answers, instructions: input.instructions }),
          confirmations,
          applicationTarget: { company: job.company, role: job.title },
        }).resume,
        { skills: tailored.confirmedSkills ?? confirmedSkillsFor(answers, baseContent, mustHaveTerms), base: baseContent },
      ).resume
    : tailored.resume;

  // The rendered-page guard: past the page limit, the weakest bullets of the final resume go.
  const fit = await fitToPages(written, {
    job: select,
    pages: selection?.pages ?? 2,
    render: (c) => store.renderPdf(c as ResumeContent, templateId),
    count: (pdf) => countPdfPages(new Uint8Array(pdf)),
    fill: (pdf) => lastPageFill(new Uint8Array(pdf)),
  });
  const content = fit.content as ResumeContent;
  const pdf = fit.pdf;
  const pages = fit.pages;
  const storageId = await store.storePdf(pdf);

  // Must-haves are scored on the final page: what the recruiter will read. Everything on it
  // has passed the fact guard (base, answers and the owner's own statements only).
  const ownerStatements = ownerStatementLines(input.instructions);
  const mustHaves = scoreMustHaves(mustHaveTerms, content);
  const scorecard = scoreResume(content, { mustHaves });
  const { changes, marks } = describeResumeChanges(baseContent, content, { role: job.title, ...(selection?.active ? { selection: selectionNote(selection, fit) } : {}) });

  // Questions: the must-haves the candidate's record does not show at all, then the
  // writer's questions about bullets still on the page.
  const notOnBase = scoreMustHaves(mustHaveTerms, { base: baseContent, answers: answers.map((a) => affirmativeAnswerText(a.answer)), ownerStatements }).missing;
  // One list of MAX_QUESTIONS: every must-have question first, number questions in the slots left.
  const questions = mergeQuestions(
    mustHaveQuestions({
      content,
      terms: notOnBase,
      resumeText: JSON.stringify([baseContent, answers.map((a) => affirmativeAnswerText(a.answer)), ownerStatements]),
      answers,
    }),
    stillOnPage(tailored.questions, content),
    MAX_QUESTIONS,
  );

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
    await saveTailoringRecord(store, resumeId, tailoring);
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
    ...(selection?.active
      ? {
          selection: {
            pages: selection.pages,
            bulletsPerRole: selection.perRole,
            kept: selection.items.map((i) => ({ section: i.section, name: i.name, bullets: i.bullets.length })),
            dropped: selection.dropped.map((d) => ({ section: d.section, name: d.name })),
            trimmedBullets: selection.trimmedBullets,
            swaps: selection.swaps,
            notOnBase,
            pageGuard: {
              renders: fit.renders,
              fits: fit.fits,
              trimmed: fit.trimmed,
              removedItems: fit.removedItems,
              refilled: fit.refilled,
              ...(fit.lastPageFill !== undefined ? { lastPageFill: Math.round(fit.lastPageFill * 100) / 100 } : {}),
            },
          },
        }
      : {}),
  };
}

/** The posting as the selection ranks against it. */
export function selectionJob(job: TailorJob, mustHaves: string[]): SelectionJob {
  return { title: job.title, description: job.description, skills: job.skills, keywords: job.keywords, mustHaves };
}

/** The writer's questions whose bullet is still on the final page (the page guard may have trimmed it). */
function stillOnPage(questions: BulletQuestion[], content: Record<string, any>): BulletQuestion[] {
  return questions.filter((q) => {
    const item = Array.isArray(content?.[q.section]) ? content[q.section][q.index] : undefined;
    return !!item && !!matchBullet(item, q.bullet);
  });
}

/** What the selection and the page guard left out, for "What changed and why". */
function selectionNote(selection: BulletSelection, fit: FitResult) {
  return {
    perRole: selection.perRole,
    pages: selection.pages,
    left: [...selection.dropped.map((d) => ({ section: d.section, name: d.name })), ...fit.removedItems],
    trimmedBullets: selection.trimmedBullets + fit.trimmed.length,
  };
}

/** Stores the tailoring record after an in-place rewrite. A failure is logged, never fatal: the resume is saved. */
async function saveTailoringRecord(store: TailorStore, resumeId: Id<"resumes">, tailoring: TailoringRecord) {
  if (!store.setTailoring) return;
  await store
    .setTailoring(resumeId, tailoring)
    .catch((e: unknown) => console.warn("[tailorAndSave] tailoring record not saved", e instanceof Error ? e.message.slice(0, 200) : e));
}

/** Nothing from the answers could go on the resume, so nothing was rewritten or charged. */
export class AnswersNotUsedError extends Error {
  constructor(public readonly reason: "no_bullet" | "rejected" | "declined") {
    super(
      reason === "no_bullet"
        ? "Those bullets are no longer on this resume, so there was nothing to rewrite. Your answers are saved for your next resume."
        : reason === "declined"
          ? "You said you have not used it, so nothing was added and the resume stays as it is."
          : "Your answers could not be worked in without adding something the resume does not show. Nothing was changed, and your answers are saved for your next resume.",
    );
  }
}

/** The tailored resume an answers update builds on. */
export interface AnsweredResume {
  _id: Id<"resumes">;
  content?: any;
  fileName?: string;
  pendingQuestions?: Array<PendingQuestion> | null;
}

export interface AnswerUpdateInput {
  /** The base the tailored resume came from: the fact source, and where answers are saved. */
  baseResume: TailorBase;
  /** The tailored resume the answers are about. Its content is what gets updated. */
  tailoredResume: AnsweredResume;
  job: TailorJob;
  templateId: string;
  premium: boolean;
  /** Answers given in this request. Only their bullets are rewritten. */
  answers: BulletAnswer[];
  /** The owner's saved preferences; their affirmative statements ground facts, as on the first pass. */
  instructions?: string[];
}

/**
 * Questions still open after an update: the stored ones minus those just answered, still on
 * the page. A must-have question ("#kubernetes") is answered by any answer with its anchor,
 * wherever the candidate said they used it, and stays open otherwise.
 */
export function remainingQuestions(
  pending: PendingQuestion[] | null | undefined,
  answered: BulletAnswer[],
  content: Record<string, any>,
): BulletQuestion[] {
  const out: BulletQuestion[] = [];
  for (const q of pending ?? []) {
    if (isMustHaveQuestion(q)) {
      if (answered.some((a) => a.bullet.toLowerCase() === q.bullet.toLowerCase())) continue;
      out.push({ id: q.id, section: q.section, index: q.index, bullet: q.bullet, question: q.question, ...(q.example ? { example: q.example } : {}) });
      continue;
    }
    if (answered.some((a) => a.section === q.section && a.index === q.index && bulletSimilarity(a.bullet, q.bullet) >= 0.5)) continue;
    const item = Array.isArray(content?.[q.section]) ? content[q.section][q.index] : undefined;
    const bullet = item ? matchBullet(item, q.bullet) : null;
    if (!bullet) continue;
    out.push({ id: q.id, section: q.section, index: q.index, bullet, question: q.question, ...(q.example ? { example: q.example } : {}) });
  }
  return out;
}

/**
 * The answers update. Starts from the tailored resume as saved and rewrites only the
 * bullets the answers are about (./answerRewrite.ts); everything else stays as tailored.
 * Then dedupes skills, recomputes the notes from the document as it now is, re-renders
 * the PDF, replaces the resume in place and stores the new notes and open questions.
 */
export async function updateWithAnswersWith(
  store: TailorStore,
  input: AnswerUpdateInput,
  deps: { rewrite?: typeof rewriteAnsweredBullets } = {},
): Promise<TailorAndSaveResult> {
  const { baseResume, tailoredResume, job, templateId, premium } = input;
  if (!store.replaceResume) throw new Error("This caller cannot replace a resume in place.");
  const baseContent = (baseResume.content ?? {}) as ResumeContent;
  const tailoredContent = tailoredResume.content;
  if (!tailoredContent || typeof tailoredContent !== "object") throw new TailorFailedError();
  const mustHaveTermsP = mustHavesForJob(
    job,
    job._id && store.saveJobMustHaves ? (terms, key) => store.saveJobMustHaves!(job._id!, terms, key) : undefined
  ).catch(() => [] as string[]);

  // Answers to must-have questions become "#" confirmations, filed under the job or project
  // the candidate named. One that says no is not saved and adds nothing.
  const asked = sanitizeAnswers(input.answers);
  const { answers: newAnswers, declined } = asked.some((a) => isMustHaveAnchor(a.bullet))
    ? answersToMustHaveQuestions(asked, tailoredResume.pendingQuestions, tailoredContent, await mustHaveTermsP)
    : { answers: asked, declined: [] as Array<{ term: string; anchor: string }> };
  // The tailored resume can leave out some of the base's jobs and projects, so its indexes
  // are not the base's: answers are stored with the base's.
  const newOnBase = reindexAnswers(tailoredContent, baseContent, newAnswers);
  const answers = mergeAnswers(baseResume.bulletAnswers ?? [], newOnBase);

  // Answers are the user's facts: keep them on the base even if this write fails.
  if (baseResume._id && newOnBase.length) await store.saveAnswers(baseResume._id, newOnBase);

  if (!newAnswers.length && declined.length) {
    const declinedAnchors = declined.map((d) => ({ section: "experience" as const, index: -1, bullet: d.anchor, answer: "" }));
    const open = remainingQuestions(tailoredResume.pendingQuestions, declinedAnchors, tailoredContent);
    await store
      .setTailorMeta({ resumeId: tailoredResume._id, pendingQuestions: open.map((q) => ({ ...q })) })
      .catch((e: unknown) => console.warn("[updateWithAnswers] tailor meta not saved", e instanceof Error ? e.message.slice(0, 200) : e));
    throw new AnswersNotUsedError("declined");
  }

  // A confirmed must-have ("#graphql") is written the way the posting spells it, so its
  // terms are needed first. Plain answers do not wait for them.
  const confirms = newAnswers.some((a) => isMustHaveAnchor(a.bullet));
  const [rewritten, mustHaveTerms] = await Promise.all([
    (async () =>
      (deps.rewrite ?? rewriteAnsweredBullets)({
        baseContent,
        tailoredContent,
        company: job.company,
        role: job.title,
        jobDescription: job.description,
        answers: newAnswers,
        groundingAnswers: answers,
        instructions: input.instructions,
        premium,
        ...(confirms ? { skillTerms: await mustHaveTermsP } : {}),
      }))(),
    mustHaveTermsP,
  ]);
  if (!rewritten) throw new TailorFailedError();
  const confirmed = rewritten.confirmed ?? [];
  if (!rewritten.applied.length && !confirmed.length) throw new AnswersNotUsedError(rewritten.rejected.length ? "rejected" : "no_bullet");

  const content = rewritten.resume as ResumeContent;
  // Scored on the page as it now is, as on the first pass.
  const mustHaves = scoreMustHaves(mustHaveTerms, content);
  const scorecard = scoreResume(content, { mustHaves });
  const addedSkills = confirmed.filter((c) => c.skillAdded).map((c) => c.term);
  const { changes, marks } = describeAnswerUpdate(baseContent, content, { role: job.title }, rewritten.applied, addedSkills);

  const pdf = await store.renderPdf(content, templateId);
  const storageId = await store.storePdf(pdf);
  const pages = await countPdfPages(new Uint8Array(pdf));

  const named = tailoredResumeName({ content, company: job.company, role: job.title });
  const fileName = tailoredResume.fileName || named.fileName;
  const resumeId = tailoredResume._id;
  await store.replaceResume({ resumeId, fileId: storageId, fileName, fileSize: pdf.length, content });
  await saveTailoringRecord(store, resumeId, {
    jobId: job._id,
    jobTitle: job.title,
    jobCompany: job.company,
    baseResumeId: baseResume._id,
    baseResumeName: baseResume.name,
    pages,
    changes,
    marks,
    mustHaves,
  });

  const questions = remainingQuestions(
    tailoredResume.pendingQuestions,
    [...newAnswers, ...declined.map((d) => ({ section: "experience" as const, index: -1, bullet: d.anchor, answer: "" }))],
    content,
  );
  await store
    .setTailorMeta({
      resumeId,
      ...(baseResume._id ? { tailoredFrom: { baseResumeId: baseResume._id, ...(job._id ? { jobId: job._id } : {}) } } : {}),
      pendingQuestions: questions.map((q) => ({ ...q })),
    })
    .catch((e: unknown) => console.warn("[updateWithAnswers] tailor meta not saved", e instanceof Error ? e.message.slice(0, 200) : e));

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
    model: rewritten.model,
    applied: rewritten.applied,
    confirmed,
    ...(declined.length ? { declined: declined.map((d) => d.term) } : {}),
  };
}
