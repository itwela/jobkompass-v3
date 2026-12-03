/**
 * Length budget for a tailored resume: how many pages it may use, how many bullets each
 * role keeps, and which bullets, jobs and projects stay when it has to shrink.
 * Deterministic: relevance to the job is scored from the posting's must-haves and
 * wording, never by a model.
 *
 * Default: two pages at most and about three bullets per role, the best-matching role
 * keeping up to two more when there is room. The owner's own instructions win: "one
 * page", "3 pages", "4 bullets per role". tailorCore renders the PDF after each trim and
 * steps down the ladder until the rendered page count fits.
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
  /**
   * Words only the owner's own statements bring (ownerFactTerms): a bullet that carries
   * one is how a fact they confirmed reaches the page, so it ranks like two must-haves.
   * Ranking only; the fact guard has already decided what may appear.
   */
  ownerFacts?: string[];
}

export interface PageBudget {
  /** Most pages the rendered PDF may use. */
  pages: number;
  /** Bullets each role keeps; the best-matching role may keep up to two more. */
  bulletsPerRole: number;
  /** True when the owner's instructions set the pages or the bullets per role. */
  requested: boolean;
  reason: string;
}

export interface TrimReport {
  level: number;
  droppedItems: Array<{ section: Section; name: string }>;
  droppedBullets: number;
  droppedSkillLines: number;
  bullets: number;
}

/** Default: two pages, about three bullets a role. */
export const DEFAULT_PAGES = 2;
export const DEFAULT_BULLETS_PER_ROLE = 3;
/** Bounds on what an instruction can ask for. */
const MAX_PAGES = 4;
const MAX_BULLETS_PER_ROLE = 8;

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

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const bulletsOf = (item: any): string[] => (Array.isArray(item?.details) ? item.details.filter((d: unknown) => typeof d === "string") : []);
const itemsOf = (resume: AnyResume, section: Section): any[] => (Array.isArray(resume?.[section]) ? resume[section] : []);

/** How strongly one line of the resume speaks to the job: must-haves it shows weigh most. */
export function lineScore(text: string, job: JobRelevance, jt: Set<string> = jobTokens(job)): number {
  let score = 0;
  for (const term of job.mustHaves) if (findEvidence([text], term)) score += 3;
  const seen = new Set<string>();
  const words = tokens(text);
  for (const t of words) if (jt.has(t)) seen.add(t);
  if (job.ownerFacts?.length && words.some((t) => job.ownerFacts!.includes(t))) score += 6;
  return score + Math.min(seen.size, 6);
}

/**
 * The distinctive words of the owner's affirmative statements that the base resume does
 * not already have ("CloudWatch", "checkpointing", "Gemma"): the facts they added for this
 * run. Pass only ownerStatementLines output (bans and requests already removed).
 */
export function ownerFactTerms(statements: string[], base: AnyResume): string[] {
  if (!statements.length) return [];
  const have = new Set(resumeStrings(base).flatMap(tokens));
  return [...new Set(statements.flatMap(tokens))].filter((t) => !have.has(t));
}

/** Relevance of one job or project: its best three bullets plus its title and description. */
export function itemScore(item: any, job: JobRelevance, jt: Set<string> = jobTokens(job)): number {
  const bullets = bulletsOf(item).map((b) => lineScore(b, job, jt)).sort((a, b) => b - a);
  const head = [item?.title, item?.name, item?.description].filter((s) => typeof s === "string").join(" ");
  return bullets.slice(0, 3).reduce((a, b) => a + b, 0) + (head ? lineScore(head, job, jt) : 0);
}

/** An item scoring below this says nothing to this job (a retail job for an AI-platform role). */
export const MIN_ITEM_SCORE = 4;

/** A job the candidate still holds ("Jan 2026 - Present"): never left out, or the resume shows a gap now. */
export function isCurrentRole(item: any): boolean {
  const when = [item?.date, item?.endDate].filter((d) => typeof d === "string").join(" ");
  return /\b(present|current|now|ongoing|today)\b/i.test(when);
}

const NUMBER_WORDS: Record<string, number> = { one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const num = (w: string) => NUMBER_WORDS[w] ?? Number(w);
const NUM = "(one|single|two|three|four|five|six|seven|eight|[1-8])";

/**
 * "Keep it to one page", "two pages max", "3-page resume" in the owner's instructions.
 * "More than one page" / "over two pages" are not limits and are ignored.
 */
export function requestedPages(instructions: string[] = []): number | null {
  const text = instructions.join("\n").toLowerCase();
  for (const m of text.matchAll(new RegExp(`(more than|over|beyond|exceed(?:s|ing)?|longer than|at least)?\\s*\\b${NUM}[- ]pages?\\b`, "g"))) {
    if (m[1]) continue;
    const n = num(m[2]);
    if (n >= 1) return Math.min(n, MAX_PAGES);
  }
  return null;
}

/** "4 bullets per role", "two bullets for each job" in the owner's instructions. */
export function requestedBulletsPerRole(instructions: string[] = []): number | null {
  const text = instructions.join("\n").toLowerCase();
  const m = text.match(new RegExp(`\\b${NUM}\\s+bullet(?:s| points?)?\\s+(?:per|a|an|for each|for every|each|in each|under each)\\s+(?:role|job|position|employer|experience)\\b`));
  if (!m) return null;
  return Math.min(Math.max(num(m[1]), 1), MAX_BULLETS_PER_ROLE);
}

/** Page budget for this resume: two pages and about three bullets a role unless the owner says otherwise. */
export function pageBudget(instructions: string[] = []): PageBudget {
  const pages = requestedPages(instructions);
  const perRole = requestedBulletsPerRole(instructions);
  const bulletsPerRole = perRole ?? DEFAULT_BULLETS_PER_ROLE;
  const parts = [
    pages ? `requested ${pages} page${pages > 1 ? "s" : ""}` : `default ${DEFAULT_PAGES} pages`,
    perRole ? `requested ${perRole} bullet${perRole > 1 ? "s" : ""} per role` : `about ${DEFAULT_BULLETS_PER_ROLE} bullets per role`,
  ];
  return { pages: pages ?? DEFAULT_PAGES, bulletsPerRole, requested: pages !== null || perRole !== null, reason: parts.join(", ") };
}

interface Level {
  /** Bullet caps by relevance rank in the section (0 = most relevant); the last value repeats. */
  exp: number[];
  /** Jobs kept, most relevant first. */
  expItems: number;
  /** Drop jobs and projects that say nothing to this posting (always keeps two jobs and one project). */
  dropIrrelevant: boolean;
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
  /** Mar's early-career section. */
  earlyCareer: boolean;
  /** Summary sentences kept, from the start (0 = no cap). Only ever removes text. */
  summarySentences?: number;
}

/**
 * The trim ladder, as offsets from the bullets-per-role target p. Level 0 is the target
 * shape: every job and project, p bullets each and p + 2 for the best match. The weakest
 * jobs and projects go first (level 1), then the best match's extra bullets, the fixed
 * sections (skills, competencies, coursework, certifications, technology lines, which on
 * templates like Mar take most of a page by themselves) and more items, and only then
 * does any role drop below p bullets.
 */
function ladder(p: number): Level[] {
  const at = (...caps: number[]) => caps.map((c) => Math.max(1, c));
  const full = { skillGroups: 12, competencies: 12, eduDetails: true, certs: 6, projTech: true, earlyCareer: true };
  return [
    { exp: at(p + 2, p), expItems: Infinity, dropIrrelevant: false, proj: at(p, p - 1), projItems: Infinity, ...full },
    { exp: at(p + 2, p), expItems: 8, dropIrrelevant: true, proj: at(p, p - 1), projItems: 5, ...full, earlyCareer: false },
    { exp: at(p + 1, p), expItems: 6, dropIrrelevant: true, proj: at(p - 1), projItems: 4, ...full, skillGroups: 8, competencies: 8, certs: 4, earlyCareer: false },
    { exp: at(p + 1, p), expItems: 5, dropIrrelevant: true, proj: at(p - 1), projItems: 3, skillGroups: 7, competencies: 6, eduDetails: false, certs: 3, projTech: false, earlyCareer: false },
    { exp: at(p, p), expItems: 5, dropIrrelevant: true, proj: at(p - 1, p - 2), projItems: 2, skillGroups: 6, competencies: 0, eduDetails: false, certs: 2, projTech: false, earlyCareer: false },
    { exp: at(p, p, p, p - 1), expItems: 4, dropIrrelevant: true, proj: at(p - 1, p - 2), projItems: 2, skillGroups: 5, competencies: 0, eduDetails: false, certs: 1, projTech: false, earlyCareer: false },
    { exp: at(p, p - 1, p - 1, p - 2), expItems: 4, dropIrrelevant: true, proj: at(p - 2), projItems: 1, skillGroups: 4, competencies: 0, eduDetails: false, certs: 0, projTech: false, earlyCareer: false },
    { exp: at(p, p - 1, p - 2), expItems: 3, dropIrrelevant: true, proj: at(p - 2), projItems: 1, skillGroups: 3, competencies: 0, eduDetails: false, certs: 0, projTech: false, earlyCareer: false },
    { exp: at(p, p - 1, p - 2), expItems: 3, dropIrrelevant: true, proj: at(1), projItems: 1, skillGroups: 2, competencies: 0, eduDetails: false, certs: 0, projTech: false, earlyCareer: false, summarySentences: 2 },
    { exp: at(p - 1, p - 1, p - 2), expItems: 3, dropIrrelevant: true, proj: at(1), projItems: 1, skillGroups: 2, competencies: 0, eduDetails: false, certs: 0, projTech: false, earlyCareer: false, summarySentences: 1 },
  ];
}

export const MAX_TRIM_LEVEL = ladder(DEFAULT_BULLETS_PER_ROLE).length - 1;

const cap = (caps: number[], rank: number) => caps[Math.min(rank, caps.length - 1)];

/**
 * Two bullets that say mostly the same thing: at least 60% of their distinctive words are
 * shared. A rewritten bullet and the original the guard put back next to it look like this.
 */
export function nearDuplicate(a: string, b: string): boolean {
  const x = new Set(tokens(a));
  const y = new Set(tokens(b));
  if (!x.size || !y.size) return false;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return shared / (x.size + y.size - shared) >= 0.6;
}

/**
 * Keeps the n highest-scoring bullets (pinned ones first), in the order the writer put them.
 * A bullet that repeats one already kept gives its place to the next distinct bullet, and
 * comes back only if there are not enough distinct ones.
 */
function topBullets(bullets: string[], n: number, job: JobRelevance, jt: Set<string>, pinned: Set<string> = new Set()): string[] {
  if (bullets.length <= n) return bullets;
  const ranked = bullets
    .map((b, i) => ({ b, i, s: (pinned.has(norm(b)) ? 1000 : 0) + lineScore(b, job, jt) - i * 0.01 }))
    .sort((a, b) => b.s - a.s);
  const picked: typeof ranked = [];
  const repeats: typeof ranked = [];
  for (const r of ranked) {
    if (picked.length >= n) break;
    if (!pinned.has(norm(r.b)) && picked.some((p) => nearDuplicate(p.b, r.b))) repeats.push(r);
    else picked.push(r);
  }
  for (const r of repeats) if (picked.length < n) picked.push(r);
  const keep = new Set(picked.map((x) => x.i));
  return bullets.filter((_, i) => keep.has(i));
}

function trimSection(
  resume: AnyResume,
  section: Section,
  caps: number[],
  maxItems: number,
  dropIrrelevant: boolean,
  minKeep: number,
  job: JobRelevance,
  jt: Set<string>,
  report: TrimReport,
  restore: Set<string>,
) {
  const items = itemsOf(resume, section);
  if (!items.length) return;
  const scored = items.map((item, i) => ({ item, i, s: itemScore(item, job, jt) }));
  // Rank by relevance; the earlier item wins a tie (resumes list the most recent first).
  const ranked = [...scored].sort((a, b) => b.s - a.s || a.i - b.i);
  const keep = new Map<number, number>();
  ranked.forEach((r, rank) => {
    const relevant = !dropIrrelevant || r.s >= MIN_ITEM_SCORE;
    const pinned = restore.has(itemKey(r.item)) || (section === "experience" && isCurrentRole(r.item));
    if ((rank < Math.max(maxItems, minKeep) && (relevant || rank < minKeep)) || pinned) keep.set(r.i, rank);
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

const countBullets = (resume: AnyResume) =>
  (["experience", "projects"] as const).reduce((n, s) => n + itemsOf(resume, s).reduce((m, it) => m + bulletsOf(it).length, 0), 0);

/**
 * The resume trimmed to one level of the ladder for a bullets-per-role target. Level 0 is
 * the target shape; each level after that keeps less. Experience keeps at least two jobs
 * and every job the candidate still holds, projects at least one, however little they score.
 */
export function trimForBudget(
  resume: AnyResume,
  job: JobRelevance,
  level: number,
  bulletsPerRole: number = DEFAULT_BULLETS_PER_ROLE,
  /** Item keys (itemKey) kept at this level even though it would drop them: the refill. */
  restoreItems: string[] = [],
): { resume: AnyResume; report: TrimReport } {
  const out = structuredClone(resume);
  const jt = jobTokens(job);
  const levels = ladder(bulletsPerRole);
  const at = Math.min(Math.max(level, 0), levels.length - 1);
  const caps = levels[at];
  const report: TrimReport = { level: at, droppedItems: [], droppedBullets: 0, droppedSkillLines: 0, bullets: 0 };
  const restore = new Set(restoreItems);
  trimSection(out, "experience", caps.exp, caps.expItems, caps.dropIrrelevant, 2, job, jt, report, restore);
  trimSection(out, "projects", caps.proj, caps.projItems, caps.dropIrrelevant, 1, job, jt, report, restore);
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
  if (!caps.earlyCareer && Array.isArray(out.earlyCareer)) out.earlyCareer = [];
  report.bullets = countBullets(out);
  return { resume: out, report };
}

/**
 * What the writer is given: every job and project (so its output can be checked item for
 * item against what it saw), each holding only its most relevant bullets with room to
 * spare over the final cap. The writer then spends its tokens on bullets that can make
 * the page. The fact guard still reads the full base plus the owner's answers.
 */
export function writerBase(
  resume: AnyResume,
  job: JobRelevance,
  bulletsPerRole: number = DEFAULT_BULLETS_PER_ROLE,
  /** Bullets the candidate answered a question about: always shown, so the answer has its bullet. */
  pinnedBullets: string[] = [],
): AnyResume {
  const out = structuredClone(resume);
  const jt = jobTokens(job);
  const pinned = new Set(pinnedBullets.map(norm));
  const room = bulletsPerRole + 3;
  for (const section of ["experience", "projects"] as const) {
    const items = itemsOf(out, section);
    const best = items.reduce((b, item, i) => (itemScore(item, job, jt) > itemScore(items[b], job, jt) ? i : b), 0);
    out[section] = items.map((item, i) =>
      Array.isArray(item?.details) ? { ...item, details: topBullets(bulletsOf(item), i === best ? room + 2 : room, job, jt, pinned) } : item,
    );
  }
  return out;
}

/** Text of the resume, for tests and logs. */
export function resumeLines(resume: AnyResume): string[] {
  return resumeStrings(resume);
}

export const itemKey = (item: any) =>
  `${String(item?.company ?? item?.name ?? "")}|${String(item?.title ?? "")}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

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
    const to = itemsOf(after, q.section).findIndex((it) => itemKey(it) === itemKey(from));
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
    const to = itemsOf(after, a.section).findIndex((it) => itemKey(it) === itemKey(from));
    if (to >= 0) out.push({ ...a, index: to });
  }
  return out;
}

/**
 * Jobs and projects a ladder level drops, best match to the posting first: what the
 * refill tries to bring back (with that level's bullet caps) while the page still fits.
 */
export function droppedAtLevel(
  resume: AnyResume,
  job: JobRelevance,
  level: number,
  bulletsPerRole: number = DEFAULT_BULLETS_PER_ROLE,
): Array<{ section: Section; key: string; name: string; score: number }> {
  const jt = jobTokens(job);
  const kept = trimForBudget(resume, job, level, bulletsPerRole).resume;
  const out: Array<{ section: Section; key: string; name: string; score: number; i: number }> = [];
  for (const section of ["experience", "projects"] as const) {
    const have = new Set(itemsOf(kept, section).map(itemKey));
    itemsOf(resume, section).forEach((item, i) => {
      if (!have.has(itemKey(item))) out.push({ section, key: itemKey(item), name: String(item?.company ?? item?.name ?? ""), score: itemScore(item, job, jt), i });
    });
  }
  // Best match first; a job beats a project on a tie, then the resume's order (most recent first).
  return out
    .sort((a, b) => b.score - a.score || (a.section === b.section ? a.i - b.i : a.section === "experience" ? -1 : 1))
    .map(({ i: _i, ...rest }) => rest);
}

/**
 * Fine-tunes between two ladder levels: `fitted` fits the page, `looser` (a gentler level)
 * did not. Returns how many bullets could come back and a builder that restores the k most
 * relevant of them, each in the writer's order inside its item. Only bullets of items
 * still on the page come back; nothing new is added.
 */
export function fillBetween(fitted: AnyResume, looser: AnyResume, job: JobRelevance): { count: number; withBullets(k: number): AnyResume } {
  const jt = jobTokens(job);
  const candidates: Array<{ section: Section; key: string; bullet: string; score: number }> = [];
  for (const section of ["experience", "projects"] as const) {
    for (const item of itemsOf(fitted, section)) {
      const wide = itemsOf(looser, section).find((it) => itemKey(it) === itemKey(item));
      if (!wide) continue;
      const have = bulletsOf(item);
      for (const b of bulletsOf(wide)) {
        // Never refill a bullet that repeats one already on the page.
        if (have.includes(b) || have.some((h) => nearDuplicate(h, b))) continue;
        candidates.push({ section, key: itemKey(item), bullet: b, score: lineScore(b, job, jt) });
      }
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
          const extra = new Set(chosen.filter((c) => c.section === section && c.key === itemKey(item)).map((c) => c.bullet));
          if (!extra.size) return item;
          const wide = itemsOf(looser, section).find((it) => itemKey(it) === itemKey(item));
          const keep = new Set([...bulletsOf(item), ...extra]);
          return { ...item, details: bulletsOf(wide).filter((b) => keep.has(b)) };
        });
      }
      return out;
    },
  };
}

/** One job or project and the bullets it shows. */
export interface ItemCount {
  section: Section;
  name: string;
  bullets: number;
}

/**
 * Where every job, project and bullet of the base went. `trimmed` is what the length
 * budget left out on purpose: bullets cut from the writer's copy of the base and jobs,
 * projects and bullets the ladder removed after the writer. `lost` is anything else
 * missing: a job or project the writer (or the guard) returned without, or bullets the
 * writer dropped that nothing put back. Budget trims never count as lost; a real drop
 * always does.
 */
export function accountForLength(input: { base: AnyResume; writerInput: AnyResume; written: AnyResume; final: AnyResume }): {
  kept: ItemCount[];
  trimmed: { items: Array<{ section: Section; name: string }>; bullets: number };
  lost: { items: Array<{ section: Section; name: string }>; bullets: Array<{ section: Section; name: string; count: number }> };
} {
  const kept: ItemCount[] = [];
  const trimmed = { items: [] as Array<{ section: Section; name: string }>, bullets: 0 };
  const lost = { items: [] as Array<{ section: Section; name: string }>, bullets: [] as Array<{ section: Section; name: string; count: number }> };
  for (const section of ["experience", "projects"] as const) {
    const find = (resume: AnyResume, item: any) => itemsOf(resume, section).find((it) => itemKey(it) === itemKey(item));
    for (const item of itemsOf(input.base, section)) {
      const name = String(item?.company ?? item?.name ?? "");
      const shown = find(input.writerInput, item);
      const back = find(input.written, item);
      const now = find(input.final, item);
      const baseCount = bulletsOf(item).length;
      // The writer's copy of the base only ever holds fewer bullets: those count as trimmed.
      const shownCount = shown ? bulletsOf(shown).length : baseCount;
      if (!back) {
        // The writer saw it and did not return it: never a length trim.
        lost.items.push({ section, name });
        continue;
      }
      const backCount = bulletsOf(back).length;
      if (backCount < shownCount) lost.bullets.push({ section, name, count: shownCount - backCount });
      trimmed.bullets += Math.max(0, baseCount - shownCount);
      if (!now) {
        trimmed.items.push({ section, name });
        trimmed.bullets += backCount;
        continue;
      }
      const nowCount = bulletsOf(now).length;
      trimmed.bullets += Math.max(0, backCount - nowCount);
      kept.push({ section, name, bullets: nowCount });
    }
  }
  return { kept, trimmed, lost };
}
