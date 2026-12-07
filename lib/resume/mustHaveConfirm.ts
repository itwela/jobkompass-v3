/**
 * "I have this" for a must-have the resume left out. Pure functions: no network, no model.
 *
 * A confirmed must-have travels as an ordinary bullet answer (bulletQuestions.ts), so it
 * takes the same honest path as a number the candidate supplies: it is saved on the base
 * resume, grounds the fact guard for the item the candidate picked, and counts toward the
 * must-have score (tailorCore scores the base plus answers). Nothing here invents a fact:
 * the answer is built only from the term the candidate confirmed and their own words.
 */
import type { BulletAnswer, QuestionSection } from "./bulletQuestions";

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
 * The resume's jobs and projects, in order, for "Where did you use it?". A tailored resume
 * keeps its base's items in the same order (tailorResume restoreStructure), so these
 * indexes point at the same items on the base resume, where answers are stored.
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
 * term leads so the guard can ground it ("Used GraphQL. Built the orders API").
 */
export function mustHaveAnswerText(term: string, detail?: string): string {
  const t = clean(term);
  const d = clean(detail).slice(0, MAX_DETAIL_CHARS).replace(/[.!\s]+$/, "");
  if (!d) return `Used ${t}`;
  if (d.toLowerCase().includes(t.toLowerCase())) return d;
  return `Used ${t}. ${d.charAt(0).toUpperCase()}${d.slice(1)}`;
}

/** A confirmed must-have as a bullet answer for POST /api/resume/answers. Null if incomplete. */
export function mustHaveAnswer(term: string, item: { section: QuestionSection; index: number } | null | undefined, detail?: string): BulletAnswer | null {
  const t = clean(term);
  if (!t || !item || (item.section !== "experience" && item.section !== "projects") || !Number.isInteger(item.index) || item.index < 0) return null;
  return { section: item.section, index: item.index, bullet: mustHaveAnchor(t), answer: mustHaveAnswerText(t, detail) };
}

/** One "I have this" the candidate filled in and has not sent yet. */
export interface MustHaveConfirmation {
  term: string;
  section: QuestionSection;
  index: number;
  detail?: string;
}

/** Every confirmation as an answer, one per term (the latest wins), for a single paid rewrite. */
export function confirmationsToAnswers(list: MustHaveConfirmation[]): BulletAnswer[] {
  const byTerm = new Map<string, BulletAnswer>();
  for (const c of list) {
    const a = mustHaveAnswer(c.term, c, c.detail);
    if (a) byTerm.set(clean(c.term).toLowerCase(), a);
  }
  return [...byTerm.values()];
}
