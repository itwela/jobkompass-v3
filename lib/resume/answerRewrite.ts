/**
 * The answers update: the candidate answered questions about bullets on a resume that was
 * already tailored to a job. The update starts from that tailored resume, rewrites only
 * the bullets the answers are about, and leaves every other line exactly as it was. It
 * never re-tailors from the base resume, which would put the base wording back on bullets
 * the first pass had already rewritten.
 *
 * Facts: each rewritten bullet must pass the same checker as every other AI path
 * (tests/no-invented-experience/checker.ts), grounded only in the base resume, the
 * candidate's own answers and their own affirmative statements. Never the posting, never
 * the tailored resume (model output). A rewrite that fails keeps the tailored bullet.
 *
 * Relative imports only: tailorCore.ts, which imports this, is bundled into Convex too.
 */
import { checkNoInventedExperience } from "../../tests/no-invented-experience/checker";
import { resumeWriterModels } from "../aiModels";
import { parseTailoredResumeResponse } from "../emailAgent/draftMessage";
import { bulletSimilarity, matchBullet, sanitizeAnswers, sourceWithAnswers, type BulletAnswer, type QuestionSection } from "./bulletQuestions";
import { descriptorPhrases, keepsDescriptor } from "./descriptorGuard";
import { affirmativeAnswerText, ownerStatementLines, sourceWithOwnerStatements } from "./ownerFacts";
import { dedupeResumeSkills } from "./skills";
import { RESUME_ANSWER_RULES, RESUME_BULLET_RULES, RESUME_FACT_RULES } from "./writingStandard";

type AnyResume = Record<string, any>;

/** One bullet on the tailored resume that an answer is about. */
export interface AnswerTarget {
  id: string;
  section: QuestionSection;
  index: number;
  /** Position of the bullet in the item's details. */
  position: number;
  bullet: string;
  answer: string;
}

/** A bullet the update rewrote, as it was and as it is now. */
export interface AppliedAnswer {
  section: QuestionSection;
  index: number;
  from: string;
  to: string;
}

export interface AnswerRewriteInput {
  /** The base resume the tailored copy came from: the fact source. */
  baseContent: AnyResume;
  /** The tailored resume as saved: what the update builds on. */
  tailoredContent: AnyResume;
  company: string;
  role: string;
  jobDescription?: string;
  /** This request's answers: the bullets to rewrite. */
  answers: BulletAnswer[];
  /** Every answer the candidate has given (stored + new). Grounds facts; never rewrites bullets on its own. */
  groundingAnswers?: BulletAnswer[];
  /** The owner's own saved preferences. Their affirmative statements ground facts (ownerFacts.ts). */
  instructions?: string[];
  premium?: boolean;
}

export interface AnswerRewriteResult {
  resume: AnyResume;
  applied: AppliedAnswer[];
  /** Targets whose rewrite failed the checks, so the tailored bullet was kept. */
  rejected: AnswerTarget[];
  model: string;
}

/** Calls one model and returns its text, or null when it failed. Injected in tests. */
export type CompleteFn = (args: { model: string; system: string; user: string }) => Promise<string | null>;

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const itemsOf = (resume: AnyResume | null | undefined, section: QuestionSection): any[] =>
  Array.isArray(resume?.[section]) ? resume![section] : [];
const itemKey = (item: any) =>
  `${clean(item?.company ?? item?.name)}|${clean(item?.title)}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

/**
 * Finds each answer's bullet on the tailored resume. Answers whose bullet is no longer
 * there are skipped (they are still saved on the base for later resumes). Two answers
 * about the same bullet: the later one wins.
 */
export function answerTargets(tailored: AnyResume, answers: BulletAnswer[]): AnswerTarget[] {
  const byBullet = new Map<string, AnswerTarget>();
  for (const a of sanitizeAnswers(answers)) {
    const item = itemsOf(tailored, a.section)[a.index];
    if (!item || !Array.isArray(item.details)) continue;
    const bullet = matchBullet(item, a.bullet);
    if (!bullet) continue;
    const position = item.details.indexOf(bullet);
    if (position < 0) continue;
    const id = `${a.section}-${a.index}-${position}`;
    byBullet.set(id, { id, section: a.section, index: a.index, position, bullet, answer: a.answer });
  }
  return [...byBullet.values()];
}

/** The fact source for the update: base + the candidate's affirmative answers + their own statements. */
export function answerFactSource(input: Pick<AnswerRewriteInput, "baseContent" | "answers" | "groundingAnswers" | "instructions">): AnyResume {
  const all = sanitizeAnswers([...(input.groundingAnswers ?? []), ...input.answers]);
  const grounded = all.map((a) => ({ ...a, answer: affirmativeAnswerText(a.answer) })).filter((a) => a.answer);
  return sourceWithOwnerStatements(sourceWithAnswers(input.baseContent ?? {}, grounded), ownerStatementLines(input.instructions));
}

const violationKeys = (source: unknown, candidate: unknown, options: { applicationTarget?: { company?: string; role?: string } }) =>
  new Set(checkNoInventedExperience(source, candidate, options).map((v) => `${v.kind}|${v.value.toLowerCase()}`));

/**
 * True when a rewritten bullet may replace the tailored one:
 * - it is a real bullet, not the answer pasted in as is;
 * - the checker finds no fact in it that the base, the answers and the owner's own
 *   statements do not support (checked inside the base resume's own item, so the
 *   tailored resume is never treated as evidence);
 * - it keeps every descriptor phrase of the base bullet that the tailored bullet kept.
 */
export function acceptRewrite(args: {
  baseContent: AnyResume;
  source: AnyResume;
  target: AnswerTarget;
  rewrite: string;
  /** The tailored item the bullet sits in; matched to the base item by name and title. */
  tailoredItem?: AnyResume;
  applicationTarget?: { company?: string; role?: string };
}): boolean {
  const { baseContent, source, target } = args;
  const rewrite = clean(args.rewrite);
  if (!rewrite || rewrite.length > 600) return false;
  if (rewrite.toLowerCase() === clean(target.answer).toLowerCase()) return false;
  if (rewrite === clean(target.bullet)) return false;

  // The same job or project on the base, by name and title (the tailored copy keeps the
  // base's order, but the candidate may have edited it since). No match: nothing grounds it.
  const baseItems = itemsOf(baseContent, target.section);
  const wanted = args.tailoredItem ? itemKey(args.tailoredItem) : null;
  const baseIndex = wanted ? baseItems.findIndex((b) => itemKey(b) === wanted) : target.index;
  const baseItem = baseIndex >= 0 ? baseItems[baseIndex] : undefined;
  if (!baseItem) return false;
  const withDetails = (details: string[]) => {
    const candidate = structuredClone(baseContent);
    candidate[target.section][baseIndex] = { ...baseItem, details };
    return candidate;
  };
  const options = { applicationTarget: args.applicationTarget };
  const before = violationKeys(source, withDetails([]), options);
  const after = violationKeys(source, withDetails([rewrite]), options);
  for (const v of after) if (!before.has(v)) return false;

  // The base bullet this one came from, by shared words; its descriptor phrases must survive.
  const baseBullets: string[] = (Array.isArray(baseItem.details) ? baseItem.details : []).filter((b: unknown) => typeof b === "string");
  let best = "";
  let score = 0;
  for (const b of baseBullets) {
    const s = bulletSimilarity(b, target.bullet);
    if (s > score) {
      best = b;
      score = s;
    }
  }
  if (best && score >= 0.35) {
    for (const d of descriptorPhrases(best)) {
      if (keepsDescriptor(target.bullet, d) && !keepsDescriptor(rewrite, d)) return false;
    }
  }
  return true;
}

/**
 * Puts accepted rewrites into a copy of the tailored resume. Every other bullet, the
 * summary and the order stay exactly as tailored; skills are deduped.
 */
export function applyAnswerRewrites(args: {
  baseContent: AnyResume;
  tailoredContent: AnyResume;
  source: AnyResume;
  targets: AnswerTarget[];
  rewrites: Map<string, string>;
  applicationTarget?: { company?: string; role?: string };
}): { resume: AnyResume; applied: AppliedAnswer[]; rejected: AnswerTarget[] } {
  const resume = structuredClone(args.tailoredContent);
  const applied: AppliedAnswer[] = [];
  const rejected: AnswerTarget[] = [];
  for (const target of args.targets) {
    const rewrite = clean(args.rewrites.get(target.id));
    const ok =
      !!rewrite &&
      acceptRewrite({
        baseContent: args.baseContent,
        source: args.source,
        target,
        rewrite,
        tailoredItem: itemsOf(args.tailoredContent, target.section)[target.index],
        applicationTarget: args.applicationTarget,
      });
    if (!ok) {
      rejected.push(target);
      continue;
    }
    resume[target.section][target.index].details[target.position] = rewrite;
    applied.push({ section: target.section, index: target.index, from: target.bullet, to: rewrite });
  }
  return { resume: dedupeResumeSkills(resume), applied, rejected };
}

export function buildAnswerRewriteSystemPrompt(): string {
  return [
    `You are a senior technical recruiter editing a few bullets on a resume that is already tailored to one job posting. You receive the tailored resume as JSON (context only), the posting, and a list of bullets, each with the candidate's answer to a question about it.`,
    `Rewrite ONLY the listed bullets so each one works its answer in. Keep everything the bullet already says, including the posting's wording it already uses; add the answer's facts. Do not touch, return or reorder any other part of the resume.`,
    `Return ONLY a JSON object: {"bullets": [{"id": <the bullet's id>, "text": <the rewritten bullet>}]}. One entry per listed bullet. No markdown, no commentary.`,
    RESUME_FACT_RULES,
    RESUME_BULLET_RULES,
    RESUME_ANSWER_RULES,
  ].join("\n\n");
}

export function buildAnswerRewriteUserPrompt(input: AnswerRewriteInput, targets: AnswerTarget[]): string {
  const posting = input.jobDescription?.trim()
    ? `\n\nJob posting (what the employer wants; not a source of facts about the candidate):\n${input.jobDescription.trim().slice(0, 12000)}`
    : "";
  const list = targets.map((t) => ({ id: t.id, section: t.section, index: t.index, bullet: t.bullet, answer: t.answer }));
  return `Target company: ${input.company}\nTarget role: ${input.role}${posting}\n\nBullets to rewrite, with the candidate's answers (facts from the candidate):\n${JSON.stringify(list)}\n\nTailored resume JSON (context only; do not return it):\n${JSON.stringify(input.tailoredContent)}`;
}

/** Reads {"bullets": [{id, text}]} (or a bare array) into id → text. */
export function parseAnswerRewrites(text: string): Map<string, string> | null {
  const stripped = String(text ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");
  let parsed: any = parseTailoredResumeResponse(stripped);
  if (!parsed) {
    const arr = stripped.match(/\[[\s\S]*\]/);
    try {
      parsed = arr ? JSON.parse(arr[0]) : null;
    } catch {
      parsed = null;
    }
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bullets) ? parsed.bullets : null;
  if (!list) return null;
  const out = new Map<string, string>();
  for (const entry of list) {
    const id = clean(entry?.id);
    const body = clean(entry?.text ?? entry?.bullet);
    if (id && body) out.set(id, body);
  }
  return out;
}

const openRouterComplete: CompleteFn = async ({ model, system, user }) => {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OpenRouter API key not configured on server");
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://myjobkompass.com",
      "X-Title": "JobKompass Resume Writer",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.2,
      // A handful of bullets: far less output than a whole resume.
      max_tokens: 12000,
      reasoning: { max_tokens: 3000 },
    }),
    signal: AbortSignal.timeout(150000),
  }).catch(() => null);
  if (!response?.ok) {
    console.error(`rewriteAnsweredBullets: ${model} returned ${response?.status ?? "no response"}`);
    return null;
  }
  const data = await response.json().catch(() => null);
  return String(data?.choices?.[0]?.message?.content ?? "");
};

/**
 * Rewrites the answered bullets on the tailored resume. Returns null only when no model
 * produced usable output; an empty `applied` means every rewrite failed the checks and the
 * tailored resume is unchanged (skills deduped).
 */
export async function rewriteAnsweredBullets(
  input: AnswerRewriteInput,
  deps: { complete?: CompleteFn } = {},
): Promise<AnswerRewriteResult | null> {
  const complete = deps.complete ?? openRouterComplete;
  const targets = answerTargets(input.tailoredContent, input.answers);
  const source = answerFactSource(input);
  const applicationTarget = { company: input.company, role: input.role };
  if (!targets.length) {
    return { resume: dedupeResumeSkills(structuredClone(input.tailoredContent)), applied: [], rejected: [], model: "" };
  }

  const system = buildAnswerRewriteSystemPrompt();
  const user = buildAnswerRewriteUserPrompt(input, targets);
  for (const model of resumeWriterModels(!!input.premium)) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const text = await complete({ model, system, user }).catch(() => null);
      const rewrites = text ? parseAnswerRewrites(text) : null;
      if (!rewrites || !targets.some((t) => rewrites.has(t.id))) {
        console.error(`rewriteAnsweredBullets: ${model} output was not usable (attempt ${attempt}/2)`);
        continue;
      }
      const out = applyAnswerRewrites({
        baseContent: input.baseContent,
        tailoredContent: input.tailoredContent,
        source,
        targets,
        rewrites,
        applicationTarget,
      });
      return { ...out, model };
    }
  }
  return null;
}
