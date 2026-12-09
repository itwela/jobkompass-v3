/**
 * Where a confirmed must-have ("#" answer, ./mustHaveConfirm.ts) may appear on a resume.
 *
 * A confirmation says the candidate has used a skill. It says WHERE only when its own words
 * name a place: a job's employer, a project, or a role title on the resume ("Yes, at Dope
 * Marketing, for the pricing model"). One that names no place ("I have used TensorFlow") is
 * a skill, not a fact about any one job: it goes in the skills section (and may be named in
 * the summary), never in an experience or project bullet. Placement is read from the answer
 * text, never from the item index it is stored under: older confirmations were filed under
 * the first job by default, so the index says nothing about where the skill was used.
 *
 * New placeless confirmations are stored with PLACELESS_INDEX (-1): the existing
 * bulletAnswers shape ({section, index, bullet, answer}), no schema change. Every reader
 * that indexes items by `index` already skips an index with no item.
 *
 * Relative imports only, and none from ./bulletQuestions or ./mustHaveConfirm (they import
 * this): this file is bundled into Convex too.
 */
import { skillKey } from "./skills";

type AnyResume = Record<string, any>;
type Section = "experience" | "projects";
type Answer = { section: Section; index: number; bullet: string; answer: string };

/** The item index a confirmation is stored under when its answer names no place. */
export const PLACELESS_INDEX = -1;

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const isAnchor = (bullet: unknown) => typeof bullet === "string" && /^#\S+$/.test(bullet.trim());
const itemsOf = (resume: AnyResume | null | undefined, section: string): any[] => (Array.isArray(resume?.[section]) ? resume![section] : []);
const bulletsOf = (item: any): string[] => (Array.isArray(item?.details) ? item.details.filter((d: unknown): d is string => typeof d === "string") : []);

/** Lowercase, accents off, punctuation to single spaces: "Vous Êtes Héritage" → "vous etes heritage". */
function norm(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();
}

/** True for a confirmation stored without a place (new data). */
export const isPlacelessIndex = (a: { index: number }) => a.index === PLACELESS_INDEX;

/**
 * The names a job or project goes by: the full name, the part before a " - " / "(" / "|"
 * ("JobKompass - AI Job Tracker" → "JobKompass"), and a parenthetical alias ("Crescent People
 * (Vous Êtes Héritage)" → "Vous Êtes Héritage").
 */
function itemNames(item: any, section: Section): string[] {
  const full = clean(section === "experience" ? item?.company : item?.name);
  if (!full) return [];
  const head = full.split(/\s+[-–—|:]\s+|\s*\(/)[0];
  const paren = [...full.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]);
  return [...new Set([full, head, ...paren].map(norm).filter((n) => n.length >= 3))];
}

/** The parts of a job title ("Forward Deployed Engineer / Technical Lead (Contract)" → two titles). */
function titleParts(item: any): string[] {
  const title = clean(item?.title);
  if (!title) return [];
  return [...new Set(title.split(/\s*[/,&|(]\s*|\)\s*/).map((t) => norm(t)).filter((t) => t.length >= 4 && t !== "contract" && t !== "intern"))];
}

/** Words after "at", "in", "on", "for", "with", "during" that start with a capital: "at Dope, for…" → "Dope". */
const PLACE_PHRASE = /\b(?:at|in|on|for|with|during|within|while at|while working at|as part of)\s+(?:the\s+|my\s+|our\s+|a\s+)?((?:[A-Z][\w'’&.+-]*)(?:\s+(?:[A-Z][\w'’&.+-]*|of|and|&))*)/g;

const has = (hay: string, needle: string) => needle.length > 0 && ` ${hay} `.includes(` ${needle} `);

/**
 * The job or project an answer names, on `content` (its indexes), or null when it names
 * none. Checked in order, and the first rule that finds exactly one item wins:
 * 1. a job's employer or a project's name, or a short or alternate form of it (longest wins);
 * 2. a role title that only one job has ("as the Technical Lead");
 * 3. "at / in / on / for / with <Capitalized words>" where those words start one item's name
 *    ("at Dope" → Dope Marketing).
 * A place that is not on the resume ("at Google") is not a place the resume can show.
 */
export function confirmationPlace(answer: string, content: AnyResume | null | undefined): { section: Section; index: number } | null {
  const raw = clean(answer);
  if (!raw || !content) return null;
  const hay = norm(raw);
  const all: Array<{ section: Section; index: number; item: any }> = [];
  for (const section of ["experience", "projects"] as const) itemsOf(content, section).forEach((item, index) => all.push({ section, index, item }));

  // 1. Names.
  let best: { section: Section; index: number; len: number } | null = null;
  for (const { section, index, item } of all) {
    for (const n of itemNames(item, section)) if (has(hay, n) && (!best || n.length > best.len)) best = { section, index, len: n.length };
  }
  if (best) return { section: best.section, index: best.index };

  // 2. A title only one job has.
  const byTitle = new Map<string, Array<{ section: Section; index: number }>>();
  for (const { section, index, item } of all) {
    if (section !== "experience") continue;
    for (const t of titleParts(item)) byTitle.set(t, [...(byTitle.get(t) ?? []), { section, index }]);
  }
  const titleHits = [...byTitle.entries()].filter(([t, items]) => items.length === 1 && has(hay, t)).sort((a, b) => b[0].length - a[0].length);
  if (titleHits.length) return titleHits[0][1][0];

  // 3. "at Dope" for "Dope Marketing".
  for (const m of raw.matchAll(PLACE_PHRASE)) {
    const phrase = norm(m[1]);
    if (phrase.length < 3) continue;
    const hits = all.filter(({ section, item }) => itemNames(item, section).some((n) => n === phrase || n.startsWith(`${phrase} `) || phrase.startsWith(`${n} `)));
    if (hits.length === 1) return { section: hits[0].section, index: hits[0].index };
  }
  return null;
}

/**
 * Every "#" confirmation re-filed by what its answer says: under the item it names (on
 * `content`), else at PLACELESS_INDEX. Other answers pass unchanged. This is what makes
 * the confirmations older runs filed under the first job by default behave as skills.
 */
export function placeConfirmations<A extends Answer>(answers: A[], content: AnyResume | null | undefined): A[] {
  return answers.map((a) => {
    if (!isAnchor(a.bullet)) return a;
    const at = confirmationPlace(a.answer, content);
    if (!at) return a.index === PLACELESS_INDEX ? a : { ...a, index: PLACELESS_INDEX };
    return at.section === a.section && at.index === a.index ? a : { ...a, section: at.section, index: at.index };
  });
}

// ---- one mention per confirmed skill --------------------------------------------------

/** Other spellings of a skill a resume may use for the same thing. */
const ALIASES: string[][] = [
  ["scikit-learn", "sklearn", "scikit learn", "scikitlearn"],
  ["pytorch", "py torch"],
  ["tensorflow", "tensor flow"],
  ["node.js", "nodejs", "node js"],
  ["hugging face", "huggingface"],
  ["postgresql", "postgres"],
  ["javascript", "js"],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every spelling of a term: its own, with any separator, and its aliases. */
export function skillSpellings(term: string): string[] {
  const t = clean(term);
  if (!t) return [];
  const k = skillKey(t).replace(/[^a-z0-9+#]/g, "");
  const group = ALIASES.find((g) => g.some((a) => a.replace(/[^a-z0-9+#]/g, "") === k));
  return [...new Set([t, ...(group ?? [])])];
}

/** Finds any spelling of a term as a whole word ("scikit-learn", "Scikit Learn", "sklearn"). */
export function skillPattern(term: string, flags = "i"): RegExp | null {
  const spellings = skillSpellings(term);
  if (!spellings.length) return null;
  const bodies = spellings
    .map((s) => s.split(/[\s._-]+/).filter(Boolean).map(escape).join("[\\s._-]?"))
    .sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![A-Za-z0-9+#])(?:${bodies.join("|")})(?![A-Za-z0-9+#])`, flags);
}

/** Filler around a skill list in a bullet: what is left when only these remain is not a fact. */
const FILLER = new Set(
  "a an the and or of with using use used uses in on for to via plus also as well alongside including include includes working hands hands-on handson experience experienced familiar familiarity proficient proficiency skilled frameworks framework libraries library tools tool such like i have has had my ml machine learning".split(" "),
);

const LIST_SEP = String.raw`(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+|\s*\/\s*)`;
const LEAD_IN = String.raw`(?:(?:while\s+)?(?:working\s+|hands-on\s+|also\s+)?(?:alongside|with|using|via|leveraging|including|plus|through|in|on|across)\s+)`;

/**
 * A bullet without the given skills, or null when they cannot be cut out cleanly (the
 * caller then falls back to the base wording). Cuts, in order: a whole sentence that only
 * lists them ("Hands-on with TensorFlow, PyTorch, and scikit-learn."), a trailing or inner
 * phrase that only lists them (", working alongside TensorFlow and PyTorch"), then each one
 * from a longer list ("Python, TensorFlow and SQL" → "Python and SQL").
 */
export function stripSkills(bullet: string, terms: string[]): string | null {
  const patterns = terms.map((t) => skillPattern(t, "gi")).filter((p): p is RegExp => !!p);
  if (!patterns.length) return bullet;
  const mentions = (s: string) => patterns.some((p) => new RegExp(p.source, "i").test(s));
  if (!mentions(bullet)) return bullet;
  const endsWithPeriod = /[.!?]\s*$/.test(bullet);

  // 1. Sentences that are only the skill list.
  const sentences = bullet.split(/(?<=[.!?])\s+(?=[A-Z])/);
  let text = sentences
    .filter((s) => {
      if (!mentions(s)) return true;
      let rest = s;
      for (const p of patterns) rest = rest.replace(new RegExp(p.source, "gi"), " ");
      const words = rest.toLowerCase().split(/[^a-z0-9%$+#-]+/).filter((w) => w && !FILLER.has(w));
      return words.length >= 3;
    })
    .join(" ");

  // 2. A phrase that only lists them: ", working alongside A, B, and C", " with A and B".
  // Case-sensitive (a capitalized word after a comma is another list item, not a new
  // clause), so the skill names are matched case-insensitively letter by letter.
  const any = `(?:${patterns.map((p) => caseless(p.source)).join("|")})`;
  const phrase = new RegExp(String.raw`(?:\s*,\s*|\s+)(?:and\s+)?${LEAD_IN}${any}(?:${LIST_SEP}${any})*(?=\s*[.;:)]|\s*$|\s*,\s+(?!and\b|or\b)[a-z]|\s+(?:to|for|so|that|which)\b)`, "g");
  text = text.replace(phrase, "");

  // 3. One item of a longer list.
  for (const p of patterns) {
    const one = p.source;
    text = text
      .replace(new RegExp(String.raw`${one}\s*,\s*`, "gi"), "")
      .replace(new RegExp(String.raw`\s*,\s*(?:and\s+|or\s+)?${one}`, "gi"), "")
      .replace(new RegExp(String.raw`\s+(?:and|or)\s+${one}`, "gi"), "")
      .replace(new RegExp(String.raw`${one}\s+(?:and|or)\s+`, "gi"), "");
  }

  text = text
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;:)])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/,\s*,/g, ",")
    .replace(/,\s*([.;:])/g, "$1")
    .replace(/,\s*and\s*([.;:]|$)/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/[,;:\s]+$/, "")
    .trim();
  if (endsWithPeriod && text && !/[.!?]$/.test(text)) text += ".";
  if (!endsWithPeriod) text = text.replace(/\.$/, "");
  if (!text || mentions(text) || text.split(/\s+/).length < 4) return null;
  return text;
}

/** A regex source with every letter outside escapes and classes matched in either case. */
function caseless(source: string): string {
  let out = "";
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\") {
      out += ch + (source[i + 1] ?? "");
      i++;
      continue;
    }
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    out += !inClass && /[a-z]/i.test(ch) ? `[${ch.toLowerCase()}${ch.toUpperCase()}]` : ch;
  }
  return out;
}

/** One confirmed skill: its term, and where (if anywhere) the candidate said they used it. */
export interface ConfinedSkill {
  term: string;
  /** The item the answer names (on the resume being fixed, by name), or null: skills only. */
  place: { section: Section; name: string } | null;
}

const SECTIONS_WITH_BULLETS = ["experience", "projects", "internships", "earlyCareer"] as const;
const identity = (item: any) => norm(`${clean(item?.company ?? item?.name)}|${clean(item?.title)}`);
const nameOf = (item: any) => clean(item?.company ?? item?.name);

/** The confirmed skills, with each named place as an item name, for confineConfirmedSkills. */
export function confinedSkills(confirmations: Array<{ term: string; section: Section; index: number }>, content: AnyResume | null | undefined): ConfinedSkill[] {
  const out = new Map<string, ConfinedSkill>();
  for (const c of confirmations) {
    const item = c.index >= 0 ? itemsOf(content, c.section)[c.index] : undefined;
    const place = item ? { section: c.section, name: nameOf(item) } : null;
    const key = skillKey(c.term);
    const prev = out.get(key);
    // A named place wins over none for the same skill.
    if (!prev || (!prev.place && place)) out.set(key, { term: c.term, place });
  }
  return [...out.values()];
}

/** What confineConfirmedSkills changed. */
export interface ConfineResult {
  resume: AnyResume;
  /** Bullets a skill was cut from: before and after (after null when it fell back to the base wording or was dropped). */
  bullets: Array<{ section: string; item: string; term: string; from: string; to: string | null }>;
  /** Extra mentions removed from skills lines and core competencies. */
  skills: Array<{ term: string; where: "technical" | "additional" | "coreCompetencies"; entry: string }>;
}

function skillsLists(resume: AnyResume): Array<{ where: "technical" | "additional"; list: string[] }> {
  const s = resume?.skills;
  if (!s || typeof s !== "object" || Array.isArray(s)) return [];
  return (["technical", "additional"] as const).filter((w) => Array.isArray(s[w])).map((w) => ({ where: w, list: s[w] as string[] }));
}

/** Removes one spelling of a skill from a "Label: a, b, c" line or a bare entry; null when nothing is left. */
function withoutSkill(entry: string, pattern: RegExp): string | null {
  const idx = entry.indexOf(":");
  const label = idx > 0 && entry[idx + 1] !== "/" ? entry.slice(0, idx + 1) : "";
  const body = label ? entry.slice(idx + 1) : entry;
  const parts = body.split(/,(?![^()]*\))/).map((p) => p.trim()).filter(Boolean);
  const kept = parts.filter((p) => !new RegExp(`^${pattern.source}$`, "i").test(p.replace(/[.;]+$/, "")));
  if (kept.length === parts.length) return entry;
  if (!kept.length) return null;
  return label ? `${label} ${kept.join(", ")}` : kept.join(", ");
}

/**
 * Each confirmed skill once: in the skills section (its first mention there), once more at
 * most in the summary, and in a bullet only of the job or project the candidate said they
 * used it at. Deterministic, after writing:
 * - skills lines: only the first mention stays; core competencies drop it when a skills
 *   line has it (Mar renders both);
 * - bullets: a placeless skill is cut from every bullet; a placed one stays in one bullet of
 *   its item. A bullet that rewrites none of the item's base bullets (one added for the
 *   skill, such as an "owner-stated extra bullet") is dropped. A mention the base resume itself makes in that item is the candidate's own
 *   wording and always stays. A bullet that cannot be cut cleanly goes back to the base
 *   wording of the item's closest bullet (which never names it), or is dropped.
 * The summary is left as written.
 */
export function confineConfirmedSkills(resume: AnyResume, args: { skills: ConfinedSkill[]; base?: AnyResume | null }): ConfineResult {
  const out = structuredClone(resume ?? {});
  const result: ConfineResult = { resume: out, bullets: [], skills: [] };
  for (const s of args.skills) {
    const pattern = skillPattern(s.term);
    if (!pattern) continue;
    const said = (t: unknown) => typeof t === "string" && pattern.test(t);

    // Skills: first mention stays.
    let seen = false;
    for (const { where, list } of skillsLists(out)) {
      for (let i = 0; i < list.length; i++) {
        if (!said(list[i])) continue;
        if (!seen) {
          seen = true;
          continue;
        }
        const next = withoutSkill(list[i], pattern);
        if (next === list[i]) continue;
        result.skills.push({ term: s.term, where, entry: list[i] });
        if (next === null) list.splice(i--, 1);
        else list[i] = next;
      }
    }
    if (Array.isArray(out.coreCompetencies)) {
      const comps: unknown[] = out.coreCompetencies;
      if (seen) {
        out.coreCompetencies = comps.filter((c) => {
          if (!said(c)) return true;
          const next = withoutSkill(String(c), pattern);
          if (next === c) return true;
          result.skills.push({ term: s.term, where: "coreCompetencies", entry: String(c) });
          return false;
        });
      } else {
        // No skills line has it: the first competency that does keeps it.
        let first = true;
        out.coreCompetencies = comps.filter((c) => {
          if (!said(c)) return true;
          if (first) return !(first = false);
          result.skills.push({ term: s.term, where: "coreCompetencies", entry: String(c) });
          return false;
        });
      }
    }
  }

  // Bullets: every skill a bullet may not carry is cut in one go, so a list of several
  // ("TensorFlow, PyTorch, and scikit-learn") goes as a whole.
  const patterns = new Map(args.skills.map((s) => [s.term, skillPattern(s.term)] as const));
  const saidBy = (term: string, t: unknown) => typeof t === "string" && !!patterns.get(term)?.test(t);
  const placedUsed = new Set<string>();
  for (const section of SECTIONS_WITH_BULLETS) {
    for (const item of itemsOf(out, section)) {
      if (!Array.isArray(item?.details)) continue;
      const baseItem = itemsOf(args.base, section).find((b) => identity(b) === identity(item));
      const baseLines = bulletsOf(baseItem);
      const details: unknown[] = item.details;
      const next: unknown[] = [];
      for (const d of details) {
        if (typeof d !== "string") {
          next.push(d);
          continue;
        }
        const cutTerms: string[] = [];
        for (const s of args.skills) {
          if (!saidBy(s.term, d)) continue;
          // The base resume's own wording in this item: the candidate's fact.
          if (baseLines.some((b) => saidBy(s.term, b))) continue;
          const here = !!s.place && s.place.section === section && norm(s.place.name) === norm(nameOf(item));
          if (here && (!placedUsed.has(s.term) || placedUsed.has(`${s.term}|${d}`))) {
            placedUsed.add(s.term);
            placedUsed.add(`${s.term}|${d}`);
            continue;
          }
          cutTerms.push(s.term);
        }
        if (!cutTerms.length) {
          next.push(d);
          continue;
        }
        const record = (to: string | null) => {
          for (const term of cutTerms) result.bullets.push({ section, item: nameOf(item), term, from: d, to });
        };
        // A bullet that rewrites no base bullet of the item was added for the skill: it goes.
        if (baseItem && !closestBaseBullet(d, baseLines)) {
          record(null);
          continue;
        }
        const cut = stripSkills(d, cutTerms);
        if (cut) {
          record(cut);
          next.push(cut);
          continue;
        }
        // Fall back to the base wording of the closest bullet not already on the page.
        const fallback = closestBaseBullet(
          d,
          baseLines.filter((b) => !cutTerms.some((t) => saidBy(t, b)) && !details.includes(b) && !next.includes(b)),
        );
        record(fallback);
        if (fallback) next.push(fallback);
      }
      // Never leave an item with no bullets: its first base bullet.
      if (!next.some((d) => typeof d === "string") && details.some((d) => typeof d === "string") && baseLines.length) next.push(baseLines[0]);
      item.details = next;
    }
  }
  return result;
}

function words(text: string): Set<string> {
  return new Set(norm(text).split(" ").filter((w) => w.length >= 3));
}

function closestBaseBullet(bullet: string, base: string[]): string | null {
  const w = words(bullet);
  let best: string | null = null;
  let score = 0;
  for (const b of base) {
    const bw = words(b);
    let shared = 0;
    for (const x of bw) if (w.has(x)) shared++;
    const s = shared / Math.max(1, Math.min(bw.size, w.size));
    if (s > score) {
      best = b;
      score = s;
    }
  }
  return score >= 0.35 ? best : null;
}

/** How often each term appears, by part of the resume. For reports and tests. */
export function skillMentions(resume: AnyResume, term: string): { skills: number; coreCompetencies: number; summary: number; bullets: number; total: number } {
  const p = skillPattern(term, "gi");
  const count = (t: unknown) => (typeof t === "string" && p ? (t.match(p) ?? []).length : 0);
  const skills = skillsLists(resume).reduce((n, { list }) => n + list.reduce((m, e) => m + count(e), 0), 0);
  const coreCompetencies = (Array.isArray(resume?.coreCompetencies) ? resume.coreCompetencies : []).reduce((n: number, c: unknown) => n + count(c), 0);
  const summary = count(resume?.personalInfo?.summary);
  let bullets = 0;
  for (const section of SECTIONS_WITH_BULLETS) for (const item of itemsOf(resume, section)) for (const d of bulletsOf(item)) bullets += count(d);
  return { skills, coreCompetencies, summary, bullets, total: skills + coreCompetencies + summary + bullets };
}
