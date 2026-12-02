/**
 * Length budget for a tailored resume: how many pages it may use and which bullets,
 * jobs and projects stay when it has to shrink. Deterministic: relevance to the job is
 * scored from the posting's must-haves and wording, never by a model.
 *
 * The budget is one page for under ten years of relevant experience and two pages
 * otherwise; an explicit "one page" / "two pages" instruction from the owner wins.
 * tailorCore renders the PDF after each trim and steps to a stricter level until the
 * rendered page count fits.
 *
 * Trimming only removes. It never rewrites, reorders within an item or adds anything,
 * so everything that survives has already passed the fact guard.
 *
 * Pure: no network, no model.
 */
import { findEvidence, resumeStrings } from "../chat/mustHaveMatch";

type AnyResume = Record<string, any>;
type Section = "experience" | "projects";

export interface JobRelevance {
  /** The posting's must-haves (as stored on the job). */
  mustHaves: string[];
  /** Title plus posting text. Only used to weigh the candidate's own words; never a fact source. */
  text: string;
}

export interface PageBudget {
  pages: 1 | 2;
  /** Years between the earliest relevant job and now, rounded down. */
  years: number;
  reason: string;
}

export interface TrimReport {
  level: number;
  droppedItems: Array<{ section: Section; name: string }>;
  droppedBullets: number;
  droppedSkillLines: number;
  bullets: number;
}

/** Words too common in postings to say anything about relevance. */
const GENERIC = new Set(
  `about above across after again against also among and any are around based been before being below between both build building built but can collaborate collaborating collaboration company could deliver delivered design designed designing develop developed developing development does doing during each either enterprise environment environments ensure etc every experience experienced expert familiar familiarity from full good great have having help high hybrid implement implemented implementing including into job key knowledge large least level location looking make manage management managing more most must new not off onsite our over own plus position preferred professional proven qualifications quality related required requirements responsibilities role salary senior should skills solid stated strong such team teams than that the their them then there these they this those through time understanding using various very well what when where which while will with within work working years your yourself`.split(
    /\s+/,
  ),
);

const STOP = new Set(`the and for with from that this into over onto upon our you your are was were been has have had its it's not but all any per via`.split(/\s+/));

/** Two-letter words that name a field ("AI Engineer", "ML", "QA"); other short words are noise. */
const SHORT_TERMS = new Set(["ai", "ml", "ui", "ux", "qa"]);

function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.endsWith("ies") && w.length > 5) w = w.slice(0, -3) + "y";
  else if (w.endsWith("ing") && w.length > 6) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && w.length > 4) w = w.slice(0, -1);
  return w;
}

function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9+#]+(?:[.-][a-z0-9+#]+)*/g) ?? [])
    .filter((w) => (w.length >= 3 || SHORT_TERMS.has(w)) && !STOP.has(w) && !GENERIC.has(w) && !/^\d+$/.test(w))
    .map(stem);
}

/** The posting's distinctive words, stemmed. */
export function jobTokens(job: JobRelevance): Set<string> {
  return new Set([...tokens(job.text), ...job.mustHaves.flatMap((t) => tokens(t))]);
}

const bulletsOf = (item: any): string[] => (Array.isArray(item?.details) ? item.details.filter((d: unknown) => typeof d === "string") : []);
const itemsOf = (resume: AnyResume, section: Section): any[] => (Array.isArray(resume?.[section]) ? resume[section] : []);

/** How strongly one line of the resume speaks to the job: must-haves it shows weigh most. */
export function lineScore(text: string, job: JobRelevance, jt: Set<string> = jobTokens(job)): number {
  let score = 0;
  for (const term of job.mustHaves) if (findEvidence([text], term)) score += 3;
  const seen = new Set<string>();
  for (const t of tokens(text)) if (jt.has(t)) seen.add(t);
  return score + Math.min(seen.size, 6);
}

/** Relevance of one job or project: its best three bullets plus its title and description. */
export function itemScore(item: any, job: JobRelevance, jt: Set<string> = jobTokens(job)): number {
  const bullets = bulletsOf(item).map((b) => lineScore(b, job, jt)).sort((a, b) => b - a);
  const head = [item?.title, item?.name, item?.description].filter((s) => typeof s === "string").join(" ");
  return bullets.slice(0, 3).reduce((a, b) => a + b, 0) + (head ? lineScore(head, job, jt) : 0);
}

/** An item scoring below this says nothing to this job (a retail job for an AI-platform role). */
export const MIN_ITEM_SCORE = 4;

const YEAR = /\b(19|20)\d{2}\b/g;

/** Years from the earliest year in the given jobs' dates to now. */
export function yearsOfExperience(jobs: any[], now: Date = new Date()): number {
  let earliest = Infinity;
  for (const job of jobs) {
    for (const m of String(job?.date ?? "").matchAll(YEAR)) earliest = Math.min(earliest, Number(m[0]));
  }
  return Number.isFinite(earliest) ? Math.max(0, now.getFullYear() - earliest) : 0;
}

/** "Keep it to one page" / "two pages max" in the owner's instructions. */
export function requestedPages(instructions: string[] = []): 1 | 2 | null {
  const text = instructions.join("\n").toLowerCase();
  if (/\b(?:one|1|single)[- ]page\b/.test(text)) return 1;
  if (/\b(?:two|2)[- ]pages?\b/.test(text)) return 2;
  return null;
}

/**
 * Page budget for this resume and job: one page under ten years of relevant experience,
 * otherwise two. Only jobs that speak to this posting count toward the years.
 */
export function pageBudget(resume: AnyResume, job: JobRelevance, instructions: string[] = [], now: Date = new Date()): PageBudget {
  const jt = jobTokens(job);
  const jobs = itemsOf(resume, "experience");
  const relevant = jobs.filter((j) => itemScore(j, job, jt) >= MIN_ITEM_SCORE);
  const years = yearsOfExperience(relevant.length ? relevant : jobs, now);
  const asked = requestedPages(instructions);
  if (asked) return { pages: asked, years, reason: `requested ${asked} page${asked > 1 ? "s" : ""}` };
  return years < 10
    ? { pages: 1, years, reason: `${years} years of relevant experience (under 10): 1 page` }
    : { pages: 2, years, reason: `${years} years of relevant experience: 2 pages` };
}

interface Level {
  /** Bullet caps by relevance rank in the section (0 = most relevant); the last value repeats. */
  exp: number[];
  expItems: number;
  proj: number[];
  projItems: number;
  /** Skill groups ("AI & Agents: …") kept, most relevant first. */
  skillGroups: number;
  competencies: number;
  /** Education coursework/detail lines. */
  eduDetails: boolean;
  certs: number;
  /** The "Technologies:" line under each project. */
  projTech: boolean;
  /** Summary sentences kept, from the start (0 = no cap). Only ever removes text. */
  summarySentences?: number;
}

/**
 * The trim ladder. Fixed sections (skills, competencies, coursework, certifications,
 * technology lines) shrink before the bullets do, because on templates like Mar they
 * take most of a page by themselves.
 */
const LEVELS: Level[] = [
  { exp: [6, 5, 4, 3, 3, 2], expItems: 8, proj: [4, 3, 3, 2], projItems: 5, skillGroups: 12, competencies: 12, eduDetails: true, certs: 6, projTech: true },
  { exp: [5, 4, 3, 3, 2], expItems: 6, proj: [3, 2, 2], projItems: 4, skillGroups: 7, competencies: 8, eduDetails: true, certs: 4, projTech: true },
  { exp: [5, 4, 3, 2, 2], expItems: 5, proj: [3, 2], projItems: 3, skillGroups: 6, competencies: 6, eduDetails: false, certs: 3, projTech: false },
  { exp: [5, 3, 3, 2], expItems: 4, proj: [2, 2], projItems: 2, skillGroups: 5, competencies: 0, eduDetails: false, certs: 2, projTech: false },
  { exp: [4, 3, 3, 2], expItems: 4, proj: [2, 1], projItems: 2, skillGroups: 4, competencies: 0, eduDetails: false, certs: 1, projTech: false },
  { exp: [4, 3, 2, 1], expItems: 4, proj: [2], projItems: 1, skillGroups: 4, competencies: 0, eduDetails: false, certs: 0, projTech: false },
  { exp: [3, 3, 2, 1], expItems: 3, proj: [1], projItems: 1, skillGroups: 3, competencies: 0, eduDetails: false, certs: 0, projTech: false },
  { exp: [3, 2, 1], expItems: 3, proj: [1], projItems: 1, skillGroups: 3, competencies: 0, eduDetails: false, certs: 0, projTech: false },
  { exp: [3, 2, 1], expItems: 3, proj: [1], projItems: 1, skillGroups: 2, competencies: 0, eduDetails: false, certs: 0, projTech: false, summarySentences: 2 },
  { exp: [2, 2, 1], expItems: 3, proj: [1], projItems: 1, skillGroups: 2, competencies: 0, eduDetails: false, certs: 0, projTech: false, summarySentences: 1 },
];

export const MAX_TRIM_LEVEL = LEVELS.length - 1;

/** Two-page budgets use the same ladder with roomier caps. */
function capsFor(level: number, pages: 1 | 2): Level {
  const l = LEVELS[Math.min(Math.max(level, 0), MAX_TRIM_LEVEL)];
  if (pages === 1) return l;
  return {
    ...l,
    exp: l.exp.map((n) => n + 2),
    expItems: l.expItems + 3,
    proj: l.proj.map((n) => n + 1),
    projItems: l.projItems + 2,
    skillGroups: l.skillGroups + 4,
    competencies: Math.max(l.competencies, 8),
    eduDetails: true,
    certs: l.certs + 3,
    projTech: level < 4,
    summarySentences: l.summarySentences ? l.summarySentences + 1 : undefined,
  };
}

const cap = (caps: number[], rank: number) => caps[Math.min(rank, caps.length - 1)];

/** Keeps the n highest-scoring bullets, in the order the writer put them. */
function topBullets(bullets: string[], n: number, job: JobRelevance, jt: Set<string>): string[] {
  if (bullets.length <= n) return bullets;
  const keep = new Set(
    bullets
      .map((b, i) => ({ i, s: lineScore(b, job, jt) - i * 0.01 }))
      .sort((a, b) => b.s - a.s)
      .slice(0, n)
      .map((x) => x.i),
  );
  return bullets.filter((_, i) => keep.has(i));
}

function trimSection(
  resume: AnyResume,
  section: Section,
  caps: number[],
  maxItems: number,
  minKeep: number,
  job: JobRelevance,
  jt: Set<string>,
  report: TrimReport,
) {
  const items = itemsOf(resume, section);
  if (!items.length) return;
  const scored = items.map((item, i) => ({ item, i, s: itemScore(item, job, jt) }));
  // Rank by relevance; the earlier item wins a tie (resumes list the most recent first).
  const ranked = [...scored].sort((a, b) => b.s - a.s || a.i - b.i);
  const keep = new Map<number, number>();
  ranked.forEach((r, rank) => {
    const relevant = r.s >= MIN_ITEM_SCORE;
    if (rank < maxItems && (relevant || rank < minKeep)) keep.set(r.i, rank);
  });
  const out: any[] = [];
  for (const { item, i } of scored) {
    if (!keep.has(i)) {
      report.droppedItems.push({ section, name: String(item?.company ?? item?.name ?? "") });
      report.droppedBullets += bulletsOf(item).length;
      continue;
    }
    const bullets = bulletsOf(item);
    const kept = topBullets(bullets, Math.max(1, cap(caps, keep.get(i)!)), job, jt);
    report.droppedBullets += bullets.length - kept.length;
    out.push(Array.isArray(item?.details) ? { ...item, details: kept } : item);
  }
  resume[section] = out;
}

/**
 * Skills as category groups. Some resumes store "Label: a, b" per entry, others store a
 * flat list where a "Label: a" entry opens a category and bare entries after it belong to
 * it (the Mar and Joseph generators read it that way), so a group is trimmed whole.
 */
function skillGroups(lines: unknown[]): unknown[][] {
  const groups: unknown[][] = [];
  for (const l of lines) {
    if (!groups.length || (typeof l === "string" && l.includes(":"))) groups.push([l]);
    else groups[groups.length - 1].push(l);
  }
  return groups;
}

function trimSkills(resume: AnyResume, maxGroups: number, job: JobRelevance, jt: Set<string>, report: TrimReport) {
  const lines: unknown = resume?.skills?.technical;
  if (!Array.isArray(lines)) return;
  const groups = skillGroups(lines);
  if (groups.length <= maxGroups) return;
  const keep = new Set(
    groups
      .map((g, i) => ({ i, s: lineScore(g.filter((x) => typeof x === "string").join(", "), job, jt) }))
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .slice(0, maxGroups)
      .map((x) => x.i),
  );
  report.droppedSkillLines += groups.length - keep.size;
  resume.skills = { ...resume.skills, technical: groups.filter((_, i) => keep.has(i)).flat() };
}

/** Certifications most relevant to the job first; ties keep the resume's order. */
function trimCerts(resume: AnyResume, max: number, job: JobRelevance, jt: Set<string>) {
  if (!Array.isArray(resume.certifications) || resume.certifications.length <= max) return;
  const keep = new Set(
    resume.certifications
      .map((c: any, i: number) => ({ i, s: lineScore([c?.name, c?.issuer].filter(Boolean).join(" "), job, jt) }))
      .sort((a: any, b: any) => b.s - a.s || a.i - b.i)
      .slice(0, max)
      .map((x: any) => x.i),
  );
  resume.certifications = resume.certifications.filter((_: unknown, i: number) => keep.has(i));
}

/** The first n sentences of a paragraph, unchanged. A period inside "e.g." or "4.5" does not end one. */
export function firstSentences(text: string, n: number): string {
  const ends = [...text.matchAll(/[.!?](?=\s+[A-Z(])/g)].map((m) => (m.index ?? 0) + 1);
  return ends.length < n ? text : text.slice(0, ends[n - 1]).trim();
}

/**
 * The resume trimmed to one level of the ladder. Level 0 drops only what says nothing
 * to the job and caps long items; each level after that keeps less. Experience keeps at
 * least two jobs and projects at least one, however little they score.
 */
export function trimForBudget(resume: AnyResume, job: JobRelevance, level: number, pages: 1 | 2 = 1): { resume: AnyResume; report: TrimReport } {
  const out = structuredClone(resume);
  const jt = jobTokens(job);
  const caps = capsFor(level, pages);
  const report: TrimReport = { level, droppedItems: [], droppedBullets: 0, droppedSkillLines: 0, bullets: 0 };
  trimSection(out, "experience", caps.exp, caps.expItems, 2, job, jt, report);
  trimSection(out, "projects", caps.proj, caps.projItems, 1, job, jt, report);
  trimSkills(out, caps.skillGroups, job, jt, report);
  if (Array.isArray(out.coreCompetencies) && out.coreCompetencies.length > caps.competencies) {
    out.coreCompetencies = out.coreCompetencies.slice(0, caps.competencies);
  }
  if (!caps.eduDetails && Array.isArray(out.education)) {
    out.education = out.education.map((e: any) => (e && typeof e === "object" && Array.isArray(e.details) ? { ...e, details: [] } : e));
  }
  trimCerts(out, caps.certs, job, jt);
  if (!caps.projTech && Array.isArray(out.projects)) {
    out.projects = out.projects.map((p: any) => (p && typeof p === "object" && Array.isArray(p.technologies) ? { ...p, technologies: [] } : p));
  }
  if (caps.summarySentences && out.personalInfo && typeof out.personalInfo.summary === "string") {
    out.personalInfo = { ...out.personalInfo, summary: firstSentences(out.personalInfo.summary, caps.summarySentences) };
  }
  // Mar-only sections that describe unrelated early work go once the budget is tight.
  if (level >= 1 && Array.isArray(out.earlyCareer)) out.earlyCareer = [];
  report.bullets = (["experience", "projects"] as const).reduce((n, s) => n + itemsOf(out, s).reduce((m, it) => m + bulletsOf(it).length, 0), 0);
  return { resume: out, report };
}

/** Text of the resume, for tests and logs. */
export function resumeLines(resume: AnyResume): string[] {
  return resumeStrings(resume);
}

const key = (item: any) => `${String(item?.company ?? item?.name ?? "")}|${String(item?.title ?? "")}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

/**
 * Points each question at its bullet in the trimmed resume: the item index follows the
 * item, and a question whose bullet was trimmed away is dropped.
 */
export function remapQuestions<Q extends { section: Section; index: number; bullet: string }>(
  questions: Q[],
  before: AnyResume,
  after: AnyResume,
): Q[] {
  const out: Q[] = [];
  for (const q of questions) {
    const from = itemsOf(before, q.section)[q.index];
    if (!from) continue;
    const to = itemsOf(after, q.section).findIndex((it) => key(it) === key(from));
    if (to < 0) continue;
    const trimmedAway = bulletsOf(from).includes(q.bullet) && !bulletsOf(itemsOf(after, q.section)[to]).includes(q.bullet);
    if (trimmedAway) continue;
    out.push({ ...q, index: to });
  }
  return out;
}

/**
 * Answers point at base-resume items by index. When the writer sees a pre-trimmed base,
 * each answer follows its item to the new index; answers about a dropped item are left out.
 */
export function remapAnswers<A extends { section: Section; index: number }>(answers: A[], before: AnyResume, after: AnyResume): A[] {
  const out: A[] = [];
  for (const a of answers) {
    const from = itemsOf(before, a.section)[a.index];
    if (!from) continue;
    const to = itemsOf(after, a.section).findIndex((it) => key(it) === key(from));
    if (to >= 0) out.push({ ...a, index: to });
  }
  return out;
}

/**
 * Fine-tunes between two ladder levels: `fitted` fits the page, `looser` (the level before)
 * did not. Returns how many bullets could come back and a builder that restores the k most
 * relevant of them, each in the writer's order inside its item. Only bullets of items
 * still on the page come back; nothing new is added.
 */
export function fillBetween(fitted: AnyResume, looser: AnyResume, job: JobRelevance): { count: number; withBullets(k: number): AnyResume } {
  const jt = jobTokens(job);
  const candidates: Array<{ section: Section; key: string; bullet: string; score: number }> = [];
  for (const section of ["experience", "projects"] as const) {
    for (const item of itemsOf(fitted, section)) {
      const wide = itemsOf(looser, section).find((it) => key(it) === key(item));
      if (!wide) continue;
      const have = new Set(bulletsOf(item));
      for (const b of bulletsOf(wide)) if (!have.has(b)) candidates.push({ section, key: key(item), bullet: b, score: lineScore(b, job, jt) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return {
    count: candidates.length,
    withBullets(k: number) {
      const out = structuredClone(fitted);
      const chosen = candidates.slice(0, Math.max(0, k));
      for (const section of ["experience", "projects"] as const) {
        out[section] = itemsOf(out, section).map((item) => {
          const extra = new Set(chosen.filter((c) => c.section === section && c.key === key(item)).map((c) => c.bullet));
          if (!extra.size) return item;
          const wide = itemsOf(looser, section).find((it) => key(it) === key(item));
          const keep = new Set([...bulletsOf(item), ...extra]);
          return { ...item, details: bulletsOf(wide).filter((b) => keep.has(b)) };
        });
      }
      return out;
    },
  };
}
