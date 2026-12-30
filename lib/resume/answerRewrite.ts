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
 * Confirmed skills ("I have this" on a missing must-have, ./mustHaveConfirm.ts) arrive as
 * answers whose bullet is a "#" anchor such as "#graphql". They match no bullet, so they
 * take their own path here: the skill goes into the skills section (grounded by the
 * candidate's own answer and checked by the same checker), and the model tries to work it
 * into one bullet of the item the candidate picked. A rejected bullet rewrite keeps the
 * tailored bullet and the skills entry.
 *
 * Relative imports only: tailorCore.ts, which imports this, is bundled into Convex too.
 */
import { meteredFetch } from "../ai/meter";
import { checkNoInventedExperience } from "../../tests/no-invented-experience/checker";
import { resumeWriterModels } from "../aiModels";
import { parseTailoredResumeResponse } from "../emailAgent/draftMessage";
import { bulletSimilarity, matchBullet, reindexAnswers, sanitizeAnswers, sourceWithAnswers, type BulletAnswer, type QuestionSection } from "./bulletQuestions";
import { descriptorPhrases, keepsDescriptor } from "./descriptorGuard";
import { confineConfirmedSkills, confinedSkills, placeConfirmations, PLACELESS_INDEX, type ConfinedSkill } from "./confirmedSkills";
import { isMustHaveAnchor, mustHaveAnchor } from "./mustHaveConfirm";
import { affirmativeAnswerText, ownerStatementLines, sourceWithOwnerStatements } from "./ownerFacts";
import { dedupeResumeSkills, skillKey } from "./skills";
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
  /** Set when this bullet is where a confirmed skill should go; the rewrite must name it. */
  skill?: string;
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
  /** The job's must-have terms, so a confirmed "#graphql" is written the way the posting spells it. */
  skillTerms?: string[];
}

/** A skill the candidate confirmed ("I have this") that the update put on the resume. */
export interface ConfirmedSkill {
  term: string;
  section: QuestionSection;
  index: number;
  /** False when the skills section already showed it (a combined entry, for example). */
  skillAdded: boolean;
  /** The bullet that now names it, when the rewrite passed the checks. */
  bullet?: { from: string; to: string };
}

export interface AnswerRewriteResult {
  resume: AnyResume;
  applied: AppliedAnswer[];
  /** Targets whose rewrite failed the checks, so the tailored bullet was kept. */
  rejected: AnswerTarget[];
  /** Confirmed skills that went on the resume (skills section, and a bullet when it passed). */
  confirmed: ConfirmedSkill[];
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
    if (isMustHaveAnchor(a.bullet)) continue;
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

/** A regex that finds the term an anchor was made from: "#copilot.studio" finds "Copilot Studio". */
function anchorPattern(anchor: string): RegExp | null {
  const token = anchor.replace(/^#/, "").replace(/^\.+|\.+$/g, "");
  if (!token) return null;
  const body = token
    .split(/\.+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^a-z0-9+#]+");
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, "i");
}

/**
 * The skill a "#" answer confirms, spelled as the posting's must-have when one has that
 * anchor, else as the candidate wrote it. Null when the answer's affirmative words do not
 * name it ("Never used GraphQL"): only the candidate's own statement grounds a skill.
 */
export function confirmedSkillTerm(anchor: string, answer: string, terms: string[] = []): string | null {
  const said = affirmativeAnswerText(answer);
  const pattern = anchorPattern(anchor);
  if (!said || !pattern) return null;
  const found = said.match(pattern);
  if (!found) return null;
  const fromPosting = terms.map(clean).find((t) => t && mustHaveAnchor(t) === anchor.toLowerCase() && pattern.test(t));
  return fromPosting || clean(found[0]);
}

/**
 * The confirmed skills in a set of answers ("#" confirmations whose words name the skill),
 * each with the job or project its answer names, or none: skills section only. Placement
 * is read from the answer text, never from the index it was stored under.
 */
export function confirmedSkillsFor(answers: BulletAnswer[], baseContent: AnyResume, terms: string[] = []): ConfinedSkill[] {
  const placed = placeConfirmations(sanitizeAnswers(answers).filter((a) => isMustHaveAnchor(a.bullet)), baseContent);
  return confinedSkills(skillConfirmations(placed, terms), baseContent);
}

/** One "#" answer, resolved: the skill and the item the candidate picked. */
export interface SkillConfirmation {
  section: QuestionSection;
  index: number;
  anchor: string;
  term: string;
  answer: string;
}

/** The "#" answers whose skill the candidate's own words name. The latest per item and skill wins. */
export function skillConfirmations(answers: BulletAnswer[], terms: string[] = []): SkillConfirmation[] {
  const out = new Map<string, SkillConfirmation>();
  for (const a of sanitizeAnswers(answers)) {
    if (!isMustHaveAnchor(a.bullet)) continue;
    const anchor = a.bullet.toLowerCase();
    const term = confirmedSkillTerm(anchor, a.answer, terms);
    if (!term) continue;
    out.set(`${a.section}|${a.index}|${anchor}`, { section: a.section, index: a.index, anchor, term, answer: a.answer });
  }
  return [...out.values()];
}

/**
 * Where each confirmed skill should go on the tailored resume: one bullet of the picked
 * item, the one closest to the candidate's answer (ties go to the first, which the tailor
 * put most relevant). Skipped when the item has no free bullet or one already names it.
 */
export function confirmationTargets(tailored: AnyResume, confirmations: SkillConfirmation[], taken: AnswerTarget[] = []): AnswerTarget[] {
  const used = new Set(taken.map((t) => t.id));
  const out: AnswerTarget[] = [];
  for (const c of confirmations) {
    const item = itemsOf(tailored, c.section)[c.index];
    const details: unknown[] = Array.isArray(item?.details) ? item.details : [];
    const pattern = anchorPattern(c.anchor);
    if (details.some((d) => typeof d === "string" && pattern?.test(d))) continue;
    let best = -1;
    let score = -1;
    details.forEach((d, position) => {
      if (typeof d !== "string" || !clean(d) || used.has(`${c.section}-${c.index}-${position}`)) return;
      const s = bulletSimilarity(d, c.answer);
      if (s > score) {
        best = position;
        score = s;
      }
    });
    if (best < 0) continue;
    const id = `${c.section}-${c.index}-${best}`;
    used.add(id);
    out.push({ id, section: c.section, index: c.index, position: best, bullet: details[best] as string, answer: c.answer, skill: c.term });
  }
  return out;
}

/** True when the checker accepts the skill in the skills section against the fact source. */
function skillGrounded(baseContent: AnyResume, source: AnyResume, term: string, applicationTarget?: { company?: string; role?: string }): boolean {
  const withSkills = (technical: string[]) => ({ ...structuredClone(baseContent), skills: { technical, additional: [] } });
  const options = { applicationTarget };
  const before = violationKeys(source, withSkills([]), options);
  const after = violationKeys(source, withSkills([term]), options);
  for (const v of after) if (!before.has(v)) return false;
  return true;
}

const skillsKeys = (resume: AnyResume) =>
  JSON.stringify([resume?.skills?.technical ?? null, resume?.skills?.additional ?? null, resume?.coreCompetencies ?? null]);

/** Labels of a skills line where a confirmed tool or framework fits ("AI & Agents:", "Machine Learning:"). */
const AI_LABEL = /\b(?:ai|ml|machine learning|deep learning|data science|llms?|genai|frameworks?)\b/i;
const labelOf = (entry: string): string | null => {
  const idx = entry.indexOf(":");
  return idx > 0 && entry[idx + 1] !== "/" ? entry.slice(0, idx) : null;
};

/**
 * Where a confirmed skill goes in a technical list. Labelled lines ("AI & Agents: a, b") are
 * one category each, and a bare entry after a label belongs to that label's line (how Mar and
 * Joseph render the flat list), so a bare skill appended at the end would land in whatever
 * the last category is ("Payments & Integrations: Stripe, …, TensorFlow"). The skill goes in
 * the AI / ML line when there is one; a list with labels but no such line returns null (the
 * caller uses `additional`); an unlabelled list gets it at the end.
 */
export function withConfirmedSkill(technical: string[], term: string): string[] | null {
  const labels = technical.map((e) => (typeof e === "string" ? labelOf(e) : null));
  if (!labels.some(Boolean)) return [...technical, term];
  const at = labels.findIndex((l) => !!l && AI_LABEL.test(l));
  if (at < 0) return null;
  let end = at + 1;
  while (end < technical.length && !labels[end]) end++;
  const line = technical[at];
  // "Label: a, b, c" on one entry, with nothing after it: append to the line itself.
  if (end === at + 1 && line.slice(line.indexOf(":") + 1).trim()) {
    const next = [...technical];
    next[at] = `${line.replace(/[\s,]+$/, "")}, ${term}`;
    return next;
  }
  return [...technical.slice(0, end), term, ...technical.slice(end)];
}

/**
 * Puts each confirmed skill in the skills section (the AI / ML line of technical, else
 * technical's end when it has no labels, else additional; core competencies only on a
 * resume with no skills lists, since Mar renders both and a second copy is padding), then
 * runs the shared dedupe, so a skill already listed or inside a combined entry
 * ("React + GraphQL") is not repeated. A skill the checker cannot ground in the base and
 * the candidate's answers stays out.
 */
export function addConfirmedSkills(args: {
  resume: AnyResume;
  baseContent: AnyResume;
  source: AnyResume;
  confirmations: SkillConfirmation[];
  applicationTarget?: { company?: string; role?: string };
}): { resume: AnyResume; added: SkillConfirmation[]; present: SkillConfirmation[] } {
  let resume = dedupeResumeSkills(structuredClone(args.resume));
  const added: SkillConfirmation[] = [];
  const present: SkillConfirmation[] = [];
  const seen = new Set<string>();
  for (const c of args.confirmations) {
    const key = skillKey(c.term);
    if (seen.has(key)) {
      present.push(c);
      continue;
    }
    if (!skillGrounded(args.baseContent, args.source, c.term, args.applicationTarget)) continue;
    seen.add(key);
    const before = skillsKeys(resume);
    const next = structuredClone(resume);
    const skills = next.skills && typeof next.skills === "object" && !Array.isArray(next.skills) ? next.skills : {};
    const hasLists = (Array.isArray(skills.technical) && skills.technical.length > 0) || (Array.isArray(skills.additional) && skills.additional.length > 0);
    const comps = Array.isArray(next.coreCompetencies) && next.coreCompetencies.length > 0;
    if (!hasLists && comps) next.coreCompetencies = [...next.coreCompetencies, c.term];
    else {
      const inTechnical = Array.isArray(skills.technical) ? withConfirmedSkill(skills.technical, c.term) : null;
      if (inTechnical) skills.technical = inTechnical;
      else if (Array.isArray(skills.additional)) skills.additional = [...skills.additional, c.term];
      else if (Array.isArray(skills.technical)) skills.additional = [c.term];
      else skills.technical = [c.term];
      next.skills = skills;
    }
    resume = dedupeResumeSkills(next);
    (skillsKeys(resume) === before ? present : added).push(c);
  }
  return { resume, added, present };
}

/**
 * The fact source for the update: base + the candidate's affirmative answers + their own
 * statements. `answers` use the tailored resume's item indexes and `groundingAnswers` the
 * base's (where they are stored); the tailored ones move to the base's before grounding.
 */
export function answerFactSource(input: Pick<AnswerRewriteInput, "baseContent" | "answers" | "groundingAnswers" | "instructions"> & { tailoredContent?: AnyResume }): AnyResume {
  // "#" confirmations are filed by their words first: one that names no place grounds the
  // skill only (sourceWithAnswers), not the bullets of the job it happened to be stored under.
  const asked = input.tailoredContent
    ? reindexAnswers(input.tailoredContent, input.baseContent ?? {}, placeConfirmations(sanitizeAnswers(input.answers), input.tailoredContent))
    : placeConfirmations(sanitizeAnswers(input.answers), input.baseContent ?? {});
  const all = sanitizeAnswers([...placeConfirmations(sanitizeAnswers(input.groundingAnswers ?? []), input.baseContent ?? {}), ...asked]);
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
      (!target.skill || !!anchorPattern(mustHaveAnchor(target.skill))?.test(rewrite)) &&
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
    `A listed bullet with a "skill" field is where a skill the candidate confirmed they used in that job or project should go. Name that skill in the bullet, using only what the bullet already says and the candidate's answer. The skills section is handled separately; do not return it.`,
    RESUME_FACT_RULES,
    RESUME_BULLET_RULES,
    RESUME_ANSWER_RULES,
  ].join("\n\n");
}

export function buildAnswerRewriteUserPrompt(input: AnswerRewriteInput, targets: AnswerTarget[]): string {
  const posting = input.jobDescription?.trim()
    ? `\n\nJob posting (what the employer wants; not a source of facts about the candidate):\n${input.jobDescription.trim().slice(0, 12000)}`
    : "";
  const list = targets.map((t) => ({ id: t.id, section: t.section, index: t.index, bullet: t.bullet, answer: t.answer, ...(t.skill ? { skill: t.skill } : {}) }));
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
  const response = await meteredFetch("rewrite-bullets", "https://openrouter.ai/api/v1/chat/completions", {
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
 * Rewrites the answered bullets on the tailored resume and puts confirmed skills on it.
 * Returns null only when no model produced usable output for answers about real bullets;
 * an empty `applied` and `confirmed` means nothing passed the checks and the tailored
 * resume is unchanged (skills deduped). With confirmed skills only, a model failure still
 * adds the skills: the candidate's confirmation grounds them, not the model.
 */
export async function rewriteAnsweredBullets(
  input: AnswerRewriteInput,
  deps: { complete?: CompleteFn } = {},
): Promise<AnswerRewriteResult | null> {
  const complete = deps.complete ?? openRouterComplete;
  const answerTargetList = answerTargets(input.tailoredContent, input.answers);
  // A confirmation goes in a bullet only of the item its answer names; one that names no
  // place goes in the skills section only.
  const confirmations = skillConfirmations(placeConfirmations(sanitizeAnswers(input.answers), input.tailoredContent), input.skillTerms);
  const skillTargets = confirmationTargets(
    input.tailoredContent,
    confirmations.filter((c) => c.index !== PLACELESS_INDEX),
    answerTargetList,
  );
  const targets = [...answerTargetList, ...skillTargets];
  const source = answerFactSource(input);
  const applicationTarget = { company: input.company, role: input.role };

  const finish = (out: { resume: AnyResume; applied: AppliedAnswer[]; rejected: AnswerTarget[] }, model: string): AnswerRewriteResult => {
    const added = addConfirmedSkills({ resume: out.resume, baseContent: input.baseContent, source, confirmations, applicationTarget });
    // Each confirmed skill once on the page, in a bullet only where its answer said it was used.
    const skills = { ...added, resume: confineConfirmedSkills(added.resume, { skills: confinedSkills(confirmations, input.tailoredContent), base: input.baseContent }).resume };
    const bulletFor = (c: SkillConfirmation) => {
      const t = skillTargets.find((x) => x.section === c.section && x.index === c.index && x.skill === c.term);
      const hit = t ? out.applied.find((a) => a.section === t.section && a.index === t.index && a.from === t.bullet) : undefined;
      return hit ? { from: hit.from, to: hit.to } : undefined;
    };
    const confirmed: ConfirmedSkill[] = [];
    for (const c of confirmations) {
      const bullet = bulletFor(c);
      const skillAdded = skills.added.includes(c);
      if (!skillAdded && !skills.present.includes(c) && !bullet) continue;
      confirmed.push({ term: c.term, section: c.section, index: c.index, skillAdded, ...(bullet ? { bullet } : {}) });
    }
    return { resume: skills.resume, applied: out.applied, rejected: out.rejected, confirmed, model };
  };

  if (!targets.length) {
    return finish({ resume: dedupeResumeSkills(structuredClone(input.tailoredContent)), applied: [], rejected: [] }, "");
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
      return finish(out, model);
    }
  }
  // No model: answers about real bullets cannot be used, so fail as before. Confirmed
  // skills alone still go in the skills section, with every tailored bullet kept.
  if (answerTargetList.length) return null;
  return finish({ resume: dedupeResumeSkills(structuredClone(input.tailoredContent)), applied: [], rejected: skillTargets }, "");
}
