/**
 * "I have this" for a must-have the resume left out. Pure functions: no network, no model.
 *
 * A confirmed must-have travels as an ordinary bullet answer (bulletQuestions.ts), so it
 * takes the same honest path as a number the candidate supplies: it is saved on the base
 * resume, grounds the fact guard for the item the candidate picked, and counts toward the
 * must-have score (tailorCore scores the base plus answers). Nothing here invents a fact:
 * the answer is built only from the term the candidate confirmed and their own words.
 */
import { MAX_QUESTIONS, questionId, type BulletAnswer, type BulletQuestion, type QuestionSection } from "./bulletQuestions";
import { confirmationPlace, PLACELESS_INDEX } from "./confirmedSkills";
import { affirmativeAnswerText } from "./ownerFacts";

/** One must-have as a row in the list: met (with the resume line that shows it) or missing. */
export interface MustHaveRow {
  term: string;
  met: boolean;
  evidence?: string;
}

/** The must-haves ready to show: a count and the rows, met first. */
export interface MustHaveView {
  total: number;
  metCount: number;
  rows: MustHaveRow[];
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const terms = (v: unknown): string[] => (Array.isArray(v) ? v.map(clean).filter(Boolean) : []);

/**
 * Normalises both stored shapes: resumes.tailoring.mustHaves ({met: string[]}) and the
 * scorecard's ({met: number, matched?}). Null when there is nothing to show.
 */
export function mustHaveView(raw: unknown): MustHaveView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const missing = terms(r.missing);
  const matched = Array.isArray(r.matched)
    ? (r.matched as unknown[])
        .map((m) => (m && typeof m === "object" ? { term: clean((m as any).term), evidence: clean((m as any).evidence) } : null))
        .filter((m): m is { term: string; evidence: string } => !!m?.term)
    : [];
  const metTerms = Array.isArray(r.met) ? terms(r.met) : matched.map((m) => m.term);
  const metCount = Array.isArray(r.met) ? metTerms.length : typeof r.met === "number" && Number.isFinite(r.met) ? Math.max(0, r.met) : metTerms.length;
  const total = Math.max(typeof r.total === "number" && Number.isFinite(r.total) ? r.total : 0, metCount + missing.length);
  if (total === 0) return null;
  const missingKeys = new Set(missing.map((t) => t.toLowerCase()));
  const rows: MustHaveRow[] = [];
  for (const term of metTerms) {
    if (missingKeys.has(term.toLowerCase())) continue;
    const evidence = matched.find((m) => m.term.toLowerCase() === term.toLowerCase())?.evidence;
    rows.push({ term, met: true, ...(evidence ? { evidence } : {}) });
  }
  for (const term of missing) rows.push({ term, met: false });
  return { total, metCount, rows };
}

/** The first candidate that has must-haves to show (freshest first). */
export function pickMustHaveView(...candidates: unknown[]): MustHaveView | null {
  for (const c of candidates) {
    const view = mustHaveView(c);
    if (view) return view;
  }
  return null;
}

/** A job or project on the resume that a confirmed must-have can be attached to. */
export interface ResumeItemOption {
  section: QuestionSection;
  index: number;
  label: string;
}

/**
 * The resume's jobs and projects, in order, for "Where did you use it?". The indexes are
 * the given resume's own. A tailored resume can leave out some of its base's jobs and
 * projects, so the answers route moves them to the base's indexes before saving
 * (reindexAnswers in ./bulletQuestions.ts).
 */
export function resumeItemOptions(content: unknown): ResumeItemOption[] {
  const c = (content && typeof content === "object" ? content : {}) as Record<string, unknown>;
  const out: ResumeItemOption[] = [];
  const list = (key: QuestionSection) => (Array.isArray(c[key]) ? (c[key] as unknown[]) : []);
  list("experience").forEach((item, index) => {
    const it = (item ?? {}) as Record<string, unknown>;
    const label = [clean(it.title), clean(it.company)].filter(Boolean).join(", ");
    out.push({ section: "experience", index, label: label || `Job ${index + 1}` });
  });
  list("projects").forEach((item, index) => {
    const it = (item ?? {}) as Record<string, unknown>;
    out.push({ section: "projects", index, label: clean(it.name) || `Project ${index + 1}` });
  });
  return out;
}

export const optionKey = (o: { section: QuestionSection; index: number }) => `${o.section}:${o.index}`;

/**
 * The "bullet" a confirmed must-have is filed under. Answers are merged by section, index
 * and bullet similarity (convex/documents.ts mergeBulletAnswers), so the anchor is one
 * token that cannot match a real bullet's words: "#graphql", "#copilot.studio". A second
 * must-have on the same item gets its own anchor and is kept beside the first.
 */
export function mustHaveAnchor(term: string): string {
  const token = clean(term).toLowerCase().replace(/[^a-z0-9+#.]+/g, ".").replace(/^\.+|\.+$/g, "");
  return `#${token}`;
}

export const isMustHaveAnchor = (bullet: unknown) => typeof bullet === "string" && /^#\S+$/.test(bullet.trim());

export const MAX_DETAIL_CHARS = 200;

/**
 * The answer for one confirmed must-have, in the candidate's words. Without a detail it is
 * "Used GraphQL". With one that names the term, the detail is the answer; otherwise the
 * term leads so the guard can ground it ("Used GraphQL. Built the orders API"). With
 * `place` (the job or project the candidate picked), the answer names it ("Used GraphQL at
 * Caveman Creative"): placement is read from the answer's words (./confirmedSkills.ts), so
 * a confirmation that should reach a bullet has to say where.
 */
export function mustHaveAnswerText(term: string, detail?: string, place?: string): string {
  const t = clean(term);
  const p = clean(place);
  const d = clean(detail).slice(0, MAX_DETAIL_CHARS).replace(/[.!\s]+$/, "");
  const names = (text: string) => !p || text.toLowerCase().includes(p.toLowerCase());
  const lead = p ? `Used ${t} at ${p}` : `Used ${t}`;
  if (!d) return lead;
  if (d.toLowerCase().includes(t.toLowerCase())) return names(d) ? d : `${d} (at ${p})`;
  return `${names(d) ? `Used ${t}` : lead}. ${d.charAt(0).toUpperCase()}${d.slice(1)}`;
}

/**
 * A confirmed must-have as a bullet answer for POST /api/resume/answers. Null if incomplete.
 * `item` may be PLACELESS_INDEX: the skill goes in the skills section only.
 */
export function mustHaveAnswer(
  term: string,
  item: { section: QuestionSection; index: number } | null | undefined,
  detail?: string,
  place?: string,
): BulletAnswer | null {
  const t = clean(term);
  if (!t || !item || (item.section !== "experience" && item.section !== "projects") || !Number.isInteger(item.index)) return null;
  if (item.index < 0 && item.index !== PLACELESS_INDEX) return null;
  return { section: item.section, index: item.index, bullet: mustHaveAnchor(t), answer: mustHaveAnswerText(t, detail, place) };
}

/** One "I have this" the candidate filled in and has not sent yet. */
export interface MustHaveConfirmation {
  term: string;
  section: QuestionSection;
  index: number;
  detail?: string;
}

/**
 * Every confirmation as an answer, one per term (the latest wins), for a single paid rewrite.
 * With the resume's `content`, each answer names the job or project the candidate picked, so
 * it can go in that item's bullets (an answer that names no place goes in skills only).
 */
export function confirmationsToAnswers(list: MustHaveConfirmation[], content?: Record<string, any> | null): BulletAnswer[] {
  const byTerm = new Map<string, BulletAnswer>();
  for (const c of list) {
    const item = content && c.index >= 0 ? (content as any)?.[c.section]?.[c.index] : undefined;
    const place = clean(c.section === "experience" ? item?.company : item?.name).split(/\s+[-–—|:]\s+/)[0];
    const a = mustHaveAnswer(c.term, c, c.detail, place || undefined);
    if (a) byTerm.set(clean(c.term).toLowerCase(), a);
  }
  return [...byTerm.values()];
}

// ---- questions about must-haves the resume does not show ---------------------------

/**
 * At most this many must-have questions per tailored resume: all the question slots. Must-have
 * questions come before the writer's number questions and take slots first (mergeQuestions).
 */
export const MAX_MUST_HAVE_QUESTIONS = MAX_QUESTIONS;

/** Words a posting adds to a requirement that say nothing about it ("RAG pipeline", "program Agents"). */
const LOOSE_GENERIC = new Set(
  "pipeline pipelines program programs system systems framework frameworks development experience skills platform platforms tool tools design architecture engineering solution solutions based driven custom building build".split(" "),
);

/**
 * Vendor and cloud names a posting puts in front of a product ("AWS SageMaker", "Azure ML",
 * "Google Vertex AI"). They say whose product it is, not which one: a resume full of other
 * AWS services does not show SageMaker.
 */
const LOOSE_VENDORS = new Set("aws amazon azure microsoft google gcp cloud apache ibm oracle".split(" "));
/** Broad words that count only when the requirement has nothing more specific. */
const LOOSE_WEAK = new Set("ai ml llm data api apis app apps web".split(" "));

/**
 * True when some distinctive word of the requirement already appears on the resume. Used
 * only to avoid asking about something the candidate plainly has ("RAG pipeline" on a
 * resume with "RAG / vector search"): never to count a must-have as met. A vendor name
 * alone never counts ("AWS SageMaker" is not shown by "AWS Lambda").
 */
export function looselyShown(term: string, resumeText: string): boolean {
  const text = resumeText.toLowerCase();
  const all = clean(term).toLowerCase().split(/[^a-z0-9+#.]+/).filter((w) => w.length >= 2 && !LOOSE_GENERIC.has(w) && !LOOSE_VENDORS.has(w));
  // "Vertex AI", "Azure ML": a broad word next to a product name says nothing on its own.
  const strong = all.filter((w) => !LOOSE_WEAK.has(w));
  const words = strong.length ? strong : all;
  if (!words.length) return false;
  return words.some((w) => {
    const bare = w.replace(/s$/, "");
    const re = new RegExp(`(^|[^a-z0-9+#])${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?($|[^a-z0-9+#])`, "i");
    return re.test(text);
  });
}

/** The question for one must-have the resume does not show. The term is read back from it. */
export function mustHaveQuestionText(term: string): string {
  return `The posting requires ${clean(term)}. Have you used it, and where?`;
}

/** True when a question asks about a must-have (its "bullet" is a "#" anchor). */
export const isMustHaveQuestion = (q: { bullet?: unknown }) => isMustHaveAnchor(q.bullet);

/**
 * Questions for must-haves the base resume does not show at all, in the same flow as the
 * bullet questions. Each is filed under the first job on the tailored resume (most
 * relevant first) with the term's "#" anchor as its bullet, so the answer travels the
 * same path as an "I have this" confirmation. Skips terms the candidate already answered
 * and terms the resume plainly shows in other words.
 */
export function mustHaveQuestions(args: {
  /** The tailored resume the questions are asked about (its indexes). */
  content: Record<string, any>;
  /** Must-haves the base, the answers and the owner's statements do not show. */
  terms: string[];
  /** Everything the candidate's own record says, to skip terms it plainly shows. */
  resumeText?: string;
  /** Answers already given ("#" anchors count for any item). */
  answers?: BulletAnswer[];
  limit?: number;
}): BulletQuestion[] {
  const experience = Array.isArray(args.content?.experience) ? args.content.experience : [];
  const projects = Array.isArray(args.content?.projects) ? args.content.projects : [];
  const at: { section: QuestionSection; index: number } | null = experience.length
    ? { section: "experience", index: 0 }
    : projects.length
      ? { section: "projects", index: 0 }
      : null;
  if (!at) return [];
  const answered = new Set((args.answers ?? []).filter((a) => isMustHaveAnchor(a.bullet)).map((a) => a.bullet.toLowerCase()));
  const out: BulletQuestion[] = [];
  for (const term of args.terms) {
    const t = clean(term);
    const anchor = mustHaveAnchor(t);
    if (!t || anchor === "#" || answered.has(anchor)) continue;
    if (args.resumeText && looselyShown(t, args.resumeText)) continue;
    out.push({
      id: questionId(at.section, at.index, anchor),
      section: at.section,
      index: at.index,
      bullet: anchor,
      question: mustHaveQuestionText(t),
      example: "Yes, at [job or project], for [what you did with it]",
    });
    if (out.length >= (args.limit ?? MAX_MUST_HAVE_QUESTIONS)) break;
  }
  return out;
}

/**
 * The questions a tailored resume asks, in one list capped at MAX_QUESTIONS: every
 * must-have question first (a posting requirement the record does not show outranks a
 * missing number), then the writer's number questions in the slots left. Duplicates go.
 */
export function mergeQuestions(mustHave: BulletQuestion[], metric: BulletQuestion[], limit = MAX_QUESTIONS): BulletQuestion[] {
  const out: BulletQuestion[] = [];
  const seen = new Set<string>();
  for (const q of [...mustHave, ...metric]) {
    if (out.length >= limit) break;
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    out.push(q);
  }
  return out;
}

/** The must-have a "#" anchor stands for: the posting's spelling when known, else read from the question. */
export function mustHaveTermFor(anchor: string, terms: string[] = [], questionText?: string): string | null {
  const a = clean(anchor).toLowerCase();
  const fromPosting = terms.map(clean).find((t) => t && mustHaveAnchor(t) === a);
  if (fromPosting) return fromPosting;
  const m = clean(questionText).match(/^The posting requires (.+?)\. Have you used it/);
  if (m && mustHaveAnchor(m[1]) === a) return m[1];
  return null;
}

/** "No", "Nope", "Never", "Not really": the candidate has not used it. */
const DECLINE = /^(?:no|nope|nah|never|not|none|n\/a|haven'?t|have not|i haven'?t|i have not|i did not|i didn'?t|i don'?t)\b/i;
/** A leading "Yes," that carries no fact of its own. */
const YES = /^(?:yes|yeah|yep|yup|sure|correct|i have|i did)\b[\s,.:;!-]*/i;

/**
 * The answer to a must-have question, as a "#" confirmation filed under the job or
 * project the candidate named ("Yes, at JobKompass, for the LaTeX service"). An answer that
 * names no place ("I have used TensorFlow") is a skill, not a fact about one job: it is
 * stored at PLACELESS_INDEX and goes in the skills section only, never under the item the
 * question happened to be filed under (the first job). Null when the answer declines, or
 * says nothing affirmative: only the candidate's own yes grounds the skill.
 */
export function mustHaveQuestionAnswer(args: {
  term: string;
  answer: string;
  /** The resume the question was asked about, to find the job or project the answer names. */
  content: Record<string, any>;
  /** Where the question was filed. Only its section is kept for a placeless answer. */
  at: { section: QuestionSection; index: number };
}): BulletAnswer | null {
  const raw = clean(args.answer);
  if (!raw || DECLINE.test(raw)) return null;
  if (!affirmativeAnswerText(raw)) return null;
  const detail = raw.replace(YES, "").trim();
  return mustHaveAnswer(args.term, confirmationPlace(raw, args.content) ?? { section: args.at.section, index: PLACELESS_INDEX }, detail);
}

/** The job or project an answer names by company or project name, or null. Longest name wins. */
export function namedItem(content: Record<string, any>, text: string): { section: QuestionSection; index: number } | null {
  const hay = ` ${text.toLowerCase().replace(/[^a-z0-9+#]+/g, " ")} `;
  let best: { section: QuestionSection; index: number; len: number } | null = null;
  for (const section of ["experience", "projects"] as const) {
    const list: any[] = Array.isArray(content?.[section]) ? content[section] : [];
    list.forEach((item, index) => {
      const full = clean(section === "experience" ? item?.company : item?.name);
      // "JobKompass - AI Job Tracker" is named as "JobKompass"; "Crescent People (Vous Êtes Héritage)" as "Crescent People".
      const names = [full, full.split(/\s+[-–—|:(]\s*/)[0]].map((n) => n.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim()).filter((n) => n.length >= 3);
      for (const n of names) {
        if (hay.includes(` ${n} `) && (!best || n.length > best.len)) best = { section, index, len: n.length };
      }
    });
  }
  return best ? { section: (best as any).section, index: (best as any).index } : null;
}

/**
 * Turns answers to must-have questions into "#" confirmations (mustHaveQuestionAnswer):
 * filed under the job or project the candidate named, with the term leading so the guard
 * can ground it. An answer that declines is dropped and reported. Answers that are not
 * about a pending must-have question (an "I have this" confirmation, a number) pass as they are.
 */
export function answersToMustHaveQuestions(
  answers: BulletAnswer[],
  pending: Array<{ section: QuestionSection; index: number; bullet: string; question: string }> | null | undefined,
  content: Record<string, any>,
  terms: string[],
): { answers: BulletAnswer[]; declined: Array<{ term: string; anchor: string }>; confirmed: Array<{ term: string; answer: BulletAnswer }> } {
  const out: BulletAnswer[] = [];
  const declined: Array<{ term: string; anchor: string }> = [];
  const confirmed: Array<{ term: string; answer: BulletAnswer }> = [];
  for (const a of answers) {
    const q = isMustHaveAnchor(a.bullet)
      ? (pending ?? []).find((p) => isMustHaveQuestion(p) && p.bullet.toLowerCase() === a.bullet.toLowerCase())
      : undefined;
    const term = q ? mustHaveTermFor(q.bullet, terms, q.question) : null;
    if (!q || !term) {
      // A "#" confirmation sent as is ({section, index, bullet, answer}, or "I have this"):
      // filed where its words say, else placeless, never under an index it was given by default.
      out.push(isMustHaveAnchor(a.bullet) && affirmativeAnswerText(a.answer) ? refile(a, content) : a);
      continue;
    }
    const yes = mustHaveQuestionAnswer({ term, answer: a.answer, content, at: { section: q.section, index: q.index } });
    if (yes) {
      out.push(yes);
      confirmed.push({ term, answer: yes });
    } else declined.push({ term, anchor: q.bullet.toLowerCase() });
  }
  return { answers: out, declined, confirmed };
}

/** A "#" answer under the item its words name, else at PLACELESS_INDEX. */
function refile(a: BulletAnswer, content: Record<string, any>): BulletAnswer {
  const at = confirmationPlace(a.answer, content);
  if (at) return at.section === a.section && at.index === a.index ? a : { ...a, ...at };
  return a.index === PLACELESS_INDEX ? a : { ...a, index: PLACELESS_INDEX };
}
