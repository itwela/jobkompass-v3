/**
 * Picks what a tailored resume is written from, before any model sees it: the three
 * bullets per role that best match the posting (must-haves first, posting keywords
 * second), and only the roles and projects that match the posting at all. The current
 * role is always kept.
 *
 * The writer is given only this selection. The fact guard still reads the full base
 * resume plus the candidate's answers and own statements, so nothing the writer may
 * claim changes; only what it is asked to write about does.
 *
 * After the selection, a must-have the base resume shows but the picks do not is swapped
 * in: the bullet that carries it replaces the weakest pick in its role (or the role comes
 * back when it was left out and is the only carrier). A must-have the base resume does
 * not show at all is never written; tailorCore asks the candidate about it instead
 * (mustHaveQuestions in ./mustHaveConfirm.ts).
 *
 * Also here: the rendered-page guard (fitToPages), which trims the weakest bullets of the
 * FINAL resume when the PDF still runs past the page limit. Trimming only removes.
 *
 * Pure apart from the render callback: no network, no model. Relative imports only: this
 * file is bundled into Convex node actions too.
 */
import { findEvidence, resumeStrings } from "../chat/mustHaveMatch";
import { bulletSimilarity, type BulletAnswer, type QuestionSection } from "./bulletQuestions";
import { nearIdentical } from "./bulletDedupe";
import { isMustHaveAnchor } from "./mustHaveConfirm";
import { affirmativeAnswerText } from "./ownerFacts";

type AnyResume = Record<string, any>;
type Section = QuestionSection;
const SECTIONS: Section[] = ["experience", "projects"];

/** Default page limit and bullets per role. The owner's own words can change both. */
export const DEFAULT_PAGES = 2;
export const DEFAULT_BULLETS_PER_ROLE = 3;
const MAX_PAGES = 4;
const MAX_BULLETS_PER_ROLE = 8;
/** A posting shorter than this says too little to rank against: nothing is left out. */
const MIN_POSTING_CHARS = 80;
/** Distinct posting words an item needs (with no must-have) to count as matching the job. */
const MIN_ITEM_KEYWORDS = 2;

/** What the selection ranks against. The posting is never a source of facts here, only of relevance. */
export interface SelectionJob {
  title?: string;
  description?: string;
  skills?: string[];
  keywords?: string[];
  /** The posting's must-haves, as stored on the job. */
  mustHaves: string[];
}

export interface SelectionOptions {
  /** The candidate's saved answers (base resume indexes). They count toward relevance and coverage. */
  answers?: BulletAnswer[];
  /** The owner's saved preferences and one-off instruction: "one page", "4 bullets per role". */
  instructions?: string[];
}

/** One kept job or project: where it is on the base, and which of its bullets were picked. */
export interface PickedItem {
  section: Section;
  /** Index on the base resume. */
  baseIndex: number;
  name: string;
  /** Indexes into the base item's details, best match first. */
  bullets: number[];
  current: boolean;
}

export interface MustHaveSwap {
  term: string;
  section: Section;
  name: string;
  /** The base bullet that carries the term. */
  bullet: string;
  /** The pick it replaced, when it replaced one (otherwise it was added). */
  replaced?: string;
  /** True when the whole job or project came back for it. */
  itemAdded?: boolean;
}

export interface BulletSelection {
  /** False when the posting is too thin to rank against: the writer gets the base as it is. */
  active: boolean;
  pages: number;
  perRole: number;
  /** The writer's input: the base with only the picked items and bullets, in base order. */
  content: AnyResume;
  items: PickedItem[];
  /** Jobs and projects left out because they match nothing in the posting. */
  dropped: Array<{ section: Section; baseIndex: number; name: string }>;
  /** Bullets left out of kept items. */
  trimmedBullets: number;
  swaps: MustHaveSwap[];
  /** Must-haves the base resume (with answers) shows, and the ones it does not show anywhere. */
  onMaster: string[];
  notOnMaster: string[];
  /** What the selection ranked against, so later passes (capToSelection) rank the same way. */
  job: SelectionJob;
}

// ---- words -------------------------------------------------------------------------

/** Words too common in postings to say anything about relevance. */
const GENERIC = new Set(
  `about above across after again against also among and any are around based been before being below between both build building built but can collaborate collaborating collaboration company could deliver delivered design designed designing develop developed developing development does doing during each either enterprise environment environments ensure etc every experience experienced expert familiar familiarity from full good great have having help high hybrid implement implemented implementing including into job key knowledge large least level location looking make manage management managing more most must new not off onsite our over own plus position preferred professional proven qualifications quality related required requirements responsibilities role salary senior should skills solid stated strong such team teams than that the their them then there these they this those through time understanding using various very well what when where which while will with within work working years your yourself ability across apply candidate candidates client clients day end engineer engineering engineers ideal including opportunity part people product products remote solutions support system systems technical technology tools use user users want years`.split(
    /\s+/,
  ),
);
const STOP = new Set(`the and for with from that this into over onto upon our you your are was were been has have had its not but all any per via`.split(/\s+/));
/** Two-letter words that name a field ("AI", "ML", "QA"); other short words are noise. */
const SHORT_TERMS = new Set(["ai", "ml", "ui", "ux", "qa", "go", "c#", "c++", "r"]);

function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.endsWith("ies") && w.length > 5) w = w.slice(0, -3) + "y";
  else if (w.endsWith("ing") && w.length > 6) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && w.length > 4) w = w.slice(0, -1);
  return w;
}

/** Distinctive words of a text, stemmed. */
export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9+#]+(?:[.-][a-z0-9+#]+)*/g) ?? [])
    .filter((w) => (w.length >= 3 || SHORT_TERMS.has(w)) && !STOP.has(w) && !GENERIC.has(w) && !/^\d+$/.test(w))
    .map(stem);
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const itemsOf = (resume: AnyResume | null | undefined, section: Section): any[] => (Array.isArray(resume?.[section]) ? resume![section] : []);
const bulletsOf = (item: any): string[] => (Array.isArray(item?.details) ? item.details.filter((d: unknown) => typeof d === "string") : []);
const nameOf = (item: any) => clean(item?.company ?? item?.name) || clean(item?.title);
const headOf = (item: any) => [item?.title, item?.name, item?.company, item?.description].filter((s) => typeof s === "string").join(" ");

/** The posting's distinctive words. */
export function postingWords(job: SelectionJob): Set<string> {
  const text = [job.title, job.description, ...(job.skills ?? []), ...(job.keywords ?? []), ...job.mustHaves].filter(Boolean).join("\n");
  return new Set(wordsOf(text));
}

/** How one line speaks to the posting: the must-haves it shows, then the posting words it uses. */
export interface LineScore {
  mustHaves: string[];
  keywords: number;
}

export function scoreLine(text: string, job: SelectionJob, words: Set<string> = postingWords(job)): LineScore {
  const mustHaves = job.mustHaves.filter((term) => findEvidence([text], term) !== null);
  const seen = new Set<string>();
  for (const w of wordsOf(text)) if (words.has(w)) seen.add(w);
  return { mustHaves, keywords: seen.size };
}

/** Must-haves first, posting keywords second. Higher is better. */
const rankOf = (s: LineScore) => s.mustHaves.length * 1000 + s.keywords;

/** A job the candidate still holds ("Jul 2026 - Present", or no end date). */
export function isCurrentRole(item: any): boolean {
  const when = [item?.date, item?.endDate].filter((d) => typeof d === "string").join(" ").trim();
  if (/\b(present|current|now|ongoing|today)\b/i.test(when)) return true;
  // "Jul 2026 -": an open range with no end date.
  return /[-–—]\s*$/.test(when);
}

// ---- the owner's length words ------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = { one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const num = (w: string) => NUMBER_WORDS[w] ?? Number(w);
const NUM = "(one|single|two|three|four|five|six|seven|eight|[1-8])";

/** "Keep it to one page", "two pages max", "3-page resume". "More than one page" is not a limit. */
export function requestedPages(instructions: string[] = []): number | null {
  const text = instructions.join("\n").toLowerCase();
  for (const m of text.matchAll(new RegExp(`(more than|over|beyond|exceed(?:s|ing)?|longer than|at least)?\\s*\\b${NUM}[- ]pages?\\b`, "g"))) {
    if (m[1]) continue;
    const n = num(m[2]);
    if (n >= 1) return Math.min(n, MAX_PAGES);
  }
  return null;
}

/** "4 bullets per role", "two bullets for each job". */
export function requestedBulletsPerRole(instructions: string[] = []): number | null {
  const text = instructions.join("\n").toLowerCase();
  const m = text.match(new RegExp(`\\b${NUM}\\s+bullet(?:s| points?)?\\s+(?:per|a|an|for each|for every|each|in each|under each)\\s+(?:role|job|position|employer|experience)\\b`));
  if (!m) return null;
  return Math.min(Math.max(num(m[1]), 1), MAX_BULLETS_PER_ROLE);
}

// ---- answers ---------------------------------------------------------------------

/** The affirmative text of the answers filed under one item (bullet answers and "#" confirmations). */
function answersFor(answers: BulletAnswer[], section: Section, index: number): BulletAnswer[] {
  return answers.filter((a) => a.section === section && a.index === index);
}

/** An answer about a specific bullet (not a "#" confirmation) belongs to the bullet it names. */
function answerTextForBullet(answers: BulletAnswer[], bullet: string): string {
  return answers
    .filter((a) => !isMustHaveAnchor(a.bullet) && bulletSimilarity(a.bullet, bullet) >= 0.5)
    .map((a) => affirmativeAnswerText(a.answer))
    .filter(Boolean)
    .join(". ");
}

// ---- selection -------------------------------------------------------------------

interface Candidate {
  section: Section;
  baseIndex: number;
  item: any;
  current: boolean;
  bullets: Array<{ i: number; text: string; score: LineScore }>;
  /** Relevance of the item as a whole: its title, all its bullets and its answers. */
  head: LineScore;
  answerTerms: string[];
  relevant: boolean;
}

function candidates(base: AnyResume, job: SelectionJob, words: Set<string>, answers: BulletAnswer[]): Candidate[] {
  const out: Candidate[] = [];
  for (const section of SECTIONS) {
    itemsOf(base, section).forEach((item, baseIndex) => {
      const own = answersFor(answers, section, baseIndex);
      const bullets = bulletsOf(item).map((text, i) => {
        const extra = answerTextForBullet(own, text);
        return { i, text, score: scoreLine(extra ? `${text}. ${extra}` : text, job, words) };
      });
      const confirmations = own.filter((a) => isMustHaveAnchor(a.bullet)).map((a) => affirmativeAnswerText(a.answer)).filter(Boolean);
      const head = scoreLine(headOf(item), job, words);
      const answerScore = scoreLine(confirmations.join(". "), job, words);
      const terms = new Set([...head.mustHaves, ...answerScore.mustHaves, ...bullets.flatMap((b) => b.score.mustHaves)]);
      const bestKeywords = Math.max(head.keywords + answerScore.keywords, ...bullets.map((b) => b.score.keywords + head.keywords), 0);
      out.push({
        section,
        baseIndex,
        item,
        current: section === "experience" && isCurrentRole(item),
        bullets,
        head,
        answerTerms: answerScore.mustHaves,
        relevant: terms.size > 0 || bestKeywords >= MIN_ITEM_KEYWORDS,
      });
    });
  }
  return out;
}

/** Best bullets of one item, must-haves first, then posting words, then the candidate's own order. */
function ranked(c: Candidate): Candidate["bullets"] {
  return [...c.bullets].sort((a, b) => rankOf(b.score) - rankOf(a.score) || a.i - b.i);
}

/** The text a selection would put on the page before any rewrite: everything but the left-out bullets. */
function pageText(base: AnyResume, picks: Map<string, number[]>, answers: BulletAnswer[]): string[] {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(base)) if (!SECTIONS.includes(k as Section)) parts.push(...resumeStrings(v));
  for (const section of SECTIONS) {
    itemsOf(base, section).forEach((item, i) => {
      const picked = picks.get(`${section}:${i}`);
      if (!picked) return;
      parts.push(headOf(item));
      const details = bulletsOf(item);
      for (const p of picked) parts.push(details[p]);
      // A "#" confirmation the candidate filed under this item goes on the page with it.
      for (const a of answersFor(answers, section, i)) if (isMustHaveAnchor(a.bullet)) parts.push(affirmativeAnswerText(a.answer));
    });
  }
  return parts.filter(Boolean);
}

/**
 * Selects what the writer gets. With no usable posting (fewer than ~80 characters) nothing
 * is left out and `active` is false.
 */
export function selectBullets(base: AnyResume, job: SelectionJob, options: SelectionOptions = {}): BulletSelection {
  const answers = options.answers ?? [];
  const pages = requestedPages(options.instructions) ?? DEFAULT_PAGES;
  const perRole = requestedBulletsPerRole(options.instructions) ?? DEFAULT_BULLETS_PER_ROLE;
  const words = postingWords(job);
  const allText = [...resumeStrings(base), ...answers.map((a) => affirmativeAnswerText(a.answer))];
  const onMaster = job.mustHaves.filter((t) => findEvidence(allText.filter(Boolean), t) !== null);
  const notOnMaster = job.mustHaves.filter((t) => !onMaster.includes(t));
  const postingLength = clean(job.description).length;
  const inactive: BulletSelection = {
    active: false,
    pages,
    perRole,
    content: base,
    items: SECTIONS.flatMap((section) =>
      itemsOf(base, section).map((item, baseIndex) => ({ section, baseIndex, name: nameOf(item), bullets: bulletsOf(item).map((_, i) => i), current: section === "experience" && isCurrentRole(item) })),
    ),
    dropped: [],
    trimmedBullets: 0,
    swaps: [],
    onMaster,
    notOnMaster,
    job,
  };
  // A stub posting ("x", a title pasted twice) says too little to leave anything out on.
  if (postingLength < MIN_POSTING_CHARS) return inactive;

  const cands = candidates(base, job, words, answers);
  // Nothing in the posting matches anything: ranking would be noise, so keep every item.
  const anyRelevant = cands.some((c) => c.relevant);
  const picks = new Map<string, number[]>();
  const keyOf = (c: { section: Section; baseIndex: number }) => `${c.section}:${c.baseIndex}`;
  for (const c of cands) {
    if (anyRelevant && !c.relevant && !c.current) continue;
    // The same bullet twice on the base (punctuation aside) is one pick, never two.
    const top: number[] = [];
    for (const b of ranked(c)) {
      if (top.length >= perRole) break;
      if (top.some((i) => nearIdentical(c.bullets.find((x) => x.i === i)!.text, b.text))) continue;
      top.push(b.i);
    }
    if (!top.length && !c.current && !clean(c.item?.description)) continue;
    picks.set(keyOf(c), top);
  }

  // Must-have coverage: a term the base shows but the picks do not gets its carrier swapped in.
  const swaps: MustHaveSwap[] = [];
  for (const term of onMaster) {
    if (findEvidence(pageText(base, picks, answers), term) !== null) continue;
    // Carriers: unpicked bullets that show the term, in kept items first, then in left-out ones.
    let best: { c: Candidate; b: Candidate["bullets"][number] } | null = null;
    for (const c of cands) {
      for (const b of c.bullets) {
        if (!b.score.mustHaves.includes(term) || picks.get(keyOf(c))?.includes(b.i)) continue;
        if (picks.get(keyOf(c))?.some((i) => nearIdentical(c.bullets.find((x) => x.i === i)!.text, b.text))) continue;
        const kept = picks.has(keyOf(c));
        const better =
          !best ||
          (kept && !picks.has(keyOf(best.c))) ||
          (kept === picks.has(keyOf(best.c)) && rankOf(b.score) > rankOf(best.b.score));
        if (better) best = { c, b };
      }
    }
    if (!best) continue; // shown only in a heading or an answer that is not on the page
    const k = keyOf(best.c);
    const current = picks.get(k);
    if (!current) {
      // The role or project was left out and is the only carrier: it comes back with that bullet.
      picks.set(k, [best.b.i]);
      swaps.push({ term, section: best.c.section, name: nameOf(best.c.item), bullet: best.b.text, itemAdded: true });
      continue;
    }
    // Replace the weakest pick that is not the only carrier of another must-have on the page.
    const details = bulletsOf(best.c.item);
    const scoreOf = (i: number) => best!.c.bullets.find((x) => x.i === i)!.score;
    const before = pageText(base, picks, answers);
    const shown = onMaster.filter((t) => findEvidence(before, t) !== null);
    const removable = [...current]
      .sort((a, b) => rankOf(scoreOf(a)) - rankOf(scoreOf(b)) || b - a)
      .find((i) => {
        const without = new Map(picks);
        without.set(k, current.filter((x) => x !== i).concat(best!.b.i));
        const text = pageText(base, without, answers);
        return shown.every((t) => findEvidence(text, t) !== null);
      });
    if (removable !== undefined && current.length >= perRole) {
      picks.set(k, current.map((i) => (i === removable ? best!.b.i : i)));
      swaps.push({ term, section: best.c.section, name: nameOf(best.c.item), bullet: best.b.text, replaced: details[removable] });
    } else {
      // Every pick carries something only it carries (or there is room): this role keeps one more.
      picks.set(k, [...current, best.b.i]);
      swaps.push({ term, section: best.c.section, name: nameOf(best.c.item), bullet: best.b.text });
    }
  }

  // Best match first inside each item, as the writer is asked to keep them.
  for (const c of cands) {
    const p = picks.get(keyOf(c));
    if (!p) continue;
    const order = ranked(c).map((b) => b.i);
    picks.set(keyOf(c), [...p].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  }

  const content: AnyResume = structuredClone(base);
  const items: PickedItem[] = [];
  const dropped: BulletSelection["dropped"] = [];
  let trimmedBullets = 0;
  for (const section of SECTIONS) {
    if (!Array.isArray(base[section])) continue;
    content[section] = [];
    itemsOf(base, section).forEach((item, baseIndex) => {
      const p = picks.get(`${section}:${baseIndex}`);
      const details = bulletsOf(item);
      if (!p) {
        dropped.push({ section, baseIndex, name: nameOf(item) });
        return;
      }
      trimmedBullets += details.length - p.length;
      content[section].push({ ...structuredClone(item), details: p.map((i) => details[i]) });
      items.push({ section, baseIndex, name: nameOf(item), bullets: p, current: section === "experience" && isCurrentRole(item) });
    });
  }
  return { active: true, pages, perRole, content, items, dropped, trimmedBullets, swaps, onMaster, notOnMaster, job };
}

// ---- the final page ----------------------------------------------------------------

/**
 * A must-have the selection put on the page through a base bullet can be lost when the
 * writer rewords that bullet. Puts the candidate's own bullet back in place of the
 * closest rewritten one in the same item. Only ever restores base text.
 */
export function keepSelectedMustHaves(final: AnyResume, selection: BulletSelection, terms: string[]): { resume: AnyResume; restored: Array<{ term: string; bullet: string }> } {
  if (!selection.active) return { resume: final, restored: [] };
  const out = structuredClone(final);
  const restored: Array<{ term: string; bullet: string }> = [];
  for (const term of terms) {
    if (findEvidence(resumeStrings(out), term) !== null) continue;
    for (const section of SECTIONS) {
      const selected = itemsOf(selection.content, section);
      const finalItems = itemsOf(out, section);
      for (let i = 0; i < selected.length; i++) {
        const carrier = bulletsOf(selected[i]).find((b) => findEvidence([b], term) !== null);
        const target = finalItems.find((f) => itemIdentity(f) === itemIdentity(selected[i]));
        if (!carrier || !target || !Array.isArray(target.details)) continue;
        let best = -1;
        let score = -1;
        target.details.forEach((d: unknown, j: number) => {
          if (typeof d !== "string") return;
          const s = bulletSimilarity(d, carrier);
          if (s > score) {
            best = j;
            score = s;
          }
        });
        if (best < 0) target.details.push(carrier);
        else target.details[best] = carrier;
        restored.push({ term, bullet: carrier });
        break;
      }
      if (restored.some((r) => r.term === term)) break;
    }
  }
  return { resume: out, restored };
}

const itemIdentity = (item: any) => `${clean(item?.company ?? item?.name)}|${clean(item?.title)}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

/**
 * The per-role cap, enforced on the FINAL resume after every pass that can put a bullet
 * back (the fact guard's rebuild, restoreDroppedBullets, keepSelectedMustHaves). Each item
 * keeps at most as many bullets as the selection gave the writer for it: the per-role
 * limit, or one more where the selection's must-have exception applied. One extra is
 * allowed for a new bullet (not a rewrite of any base bullet of the item) when the owner
 * stated facts, the writer's one documented addition. Over the cap, the weakest bullets go
 * (fewest must-haves, fewest posting words, later first), never the only one on the page
 * that shows a must-have the selection put there.
 */
export function capToSelection(
  final: AnyResume,
  selection: BulletSelection,
  job: SelectionJob,
  opts: { base?: AnyResume; ownerStatements?: string[] } = {},
): { resume: AnyResume; removed: Array<{ section: Section; name: string; bullet: string }> } {
  if (!selection.active) return { resume: final, removed: [] };
  const out = structuredClone(final);
  const removed: Array<{ section: Section; name: string; bullet: string }> = [];
  const words = postingWords(job);
  for (const section of SECTIONS) {
    const given = itemsOf(selection.content, section);
    for (const item of itemsOf(out, section)) {
      if (!Array.isArray(item?.details)) continue;
      const picked = given.find((g) => itemIdentity(g) === itemIdentity(item));
      if (!picked) continue;
      const baseItem = itemsOf(opts.base, section).find((b) => itemIdentity(b) === itemIdentity(item));
      const baseLines = bulletsOf(baseItem ?? picked);
      const bullets = bulletsOf(item);
      const novel = (b: string) => baseLines.every((x) => bulletSimilarity(x, b) < 0.5);
      let cap = Math.max(bulletsOf(picked).length, 1);
      const ownerExtra = (opts.ownerStatements?.length ?? 0) > 0 ? bullets.findIndex(novel) : -1;
      if (ownerExtra >= 0) cap += 1;
      if (bullets.length <= cap) continue;
      const order = bullets
        .map((text, i) => ({ text, i, rank: rankOf(scoreLine(text, job, words)) }))
        .sort((a, b) => a.rank - b.rank || b.i - a.i);
      const drop = new Set<number>();
      for (const u of order) {
        if (bullets.length - drop.size <= cap) break;
        if (u.i === ownerExtra) continue;
        const without = { ...out, [section]: itemsOf(out, section).map((it) => (it === item ? { ...it, details: bullets.filter((_, j) => j !== u.i && !drop.has(j)) } : it)) };
        const losesTerm = selection.onMaster.some((t) => findEvidence(resumeStrings(out), t) !== null && findEvidence(resumeStrings(without), t) === null);
        if (losesTerm) continue;
        drop.add(u.i);
      }
      // Every extra carries a must-have nothing else shows: the weakest go anyway, cap first.
      for (const u of order) {
        if (bullets.length - drop.size <= cap) break;
        if (u.i !== ownerExtra) drop.add(u.i);
      }
      for (const i of [...drop].sort((a, b) => a - b)) removed.push({ section, name: nameOf(item), bullet: bullets[i] });
      let position = -1;
      item.details = item.details.filter((d: unknown) => typeof d !== "string" || !drop.has(++position));
    }
  }
  return { resume: out, removed };
}

export interface FitResult {
  content: AnyResume;
  pdf: Uint8Array;
  pages?: number;
  renders: number;
  /** Bullets the page guard removed from the final resume, weakest first. */
  trimmed: Array<{ section: Section; name: string; bullet: string }>;
  /** Jobs and projects the page guard removed because none of their bullets were left. */
  removedItems: Array<{ section: Section; name: string }>;
  /** Bullets (and with them, items) put back after the trim because the last page still had room. */
  refilled: Array<{ section: Section; name: string; bullet: string }>;
  /** How much of the last page the final PDF uses, 0 to 1, when it could be measured. */
  lastPageFill?: number;
  fits: boolean;
}

/**
 * At most this many extra renders to fill the last page back up after a trim. Without a
 * fill measurement the guard cannot tell a full page from a part-empty one, so it only
 * tries the two strongest candidates.
 */
export const MAX_REFILL_RENDERS = 8;
const BLIND_REFILL_RENDERS = 2;
/**
 * A last page at least this full has no room for another bullet. Fill is measured to the
 * lowest line of text from the top of the sheet, so a page full to its bottom margin
 * (0.5-0.55in on the resume templates) reads about 0.94; 0.93 leaves less than a line.
 */
const FULL_PAGE = 0.93;

/**
 * The rendered-page guard. Renders the final resume; while the PDF runs past the page
 * limit, removes the weakest bullets of the final resume (lowest must-have and posting-word
 * match first, projects before jobs on a tie) and renders again. Protected: the current
 * role's best bullet, and any bullet that is the only one on the page showing a met
 * must-have. Finds the fewest removals with a binary search over that order, so a long
 * resume takes a handful of renders, not dozens.
 *
 * The fewest removals can still leave the last page part empty: the removal that made it
 * fit may have taken a whole job or project, after smaller bullets had gone first. So the
 * guard then refills: it puts removed bullets back one at a time, strongest first (must-have
 * carriers, then posting words, jobs before projects), keeping each one that still fits and
 * skipping any at least as long as one that did not, until the last page is full or the
 * refill budget is spent. `fill` (optional) measures how much of the last page is used; with
 * it the refill stops as soon as the page is full.
 */
export async function fitToPages(
  content: AnyResume,
  args: {
    job: SelectionJob;
    pages: number;
    render: (content: AnyResume) => Promise<Uint8Array>;
    count: (pdf: Uint8Array) => Promise<number | undefined>;
    fill?: (pdf: Uint8Array) => Promise<number | undefined>;
  },
): Promise<FitResult> {
  let renders = 0;
  const render = async (c: AnyResume) => {
    renders++;
    const pdf = await args.render(c);
    return { pdf, pages: await args.count(pdf) };
  };
  const measure = async (pdf: Uint8Array) => (args.fill ? await args.fill(pdf).catch(() => undefined) : undefined);
  const first = await render(content);
  if (first.pages === undefined || first.pages <= args.pages) {
    return {
      content,
      pdf: first.pdf,
      pages: first.pages,
      renders,
      trimmed: [],
      removedItems: [],
      refilled: [],
      lastPageFill: first.pages === undefined ? undefined : await measure(first.pdf),
      fits: first.pages === undefined ? false : true,
    };
  }

  const words = postingWords(args.job);
  type Unit = { section: Section; item: number; bullet: number; text: string; score: LineScore; current: boolean; position: number };
  const units: Unit[] = [];
  for (const section of SECTIONS) {
    itemsOf(content, section).forEach((item, i) => {
      bulletsOf(item).forEach((text, b) => {
        units.push({ section, item: i, bullet: b, text, score: scoreLine(text, args.job, words), current: section === "experience" && isCurrentRole(item), position: units.length });
      });
    });
  }
  const unitKey = (u: Unit) => `${u.section}:${u.item}:${u.bullet}`;
  const metTerms = args.job.mustHaves.filter((t) => findEvidence(resumeStrings(content), t) !== null);
  // Weakest first: fewest must-haves, fewest posting words, projects before jobs, later before earlier.
  const order = [...units].sort(
    (a, b) =>
      rankOf(a.score) - rankOf(b.score) ||
      (a.section === b.section ? 0 : a.section === "projects" ? -1 : 1) ||
      b.item - a.item ||
      b.bullet - a.bullet,
  );
  const removable: Unit[] = [];
  const without = (n: number) => trimContent(content, new Set(removable.slice(0, n).map(unitKey)));
  // Build the removal order, skipping bullets whose loss would take a met must-have off the page
  // or empty the current role.
  for (const u of order) {
    const trial = [...removable, u];
    const next = trimContent(content, new Set(trial.map(unitKey)));
    if (metTerms.some((t) => findEvidence(resumeStrings(next.content), t) === null)) continue;
    if (u.current && !bulletsOf(itemsOf(next.content, u.section).find((it) => itemIdentity(it) === itemIdentity(itemsOf(content, u.section)[u.item]))).length) continue;
    removable.push(u);
  }

  // Binary search the fewest removals that fit.
  let lo = 1;
  let hi = removable.length;
  let best: { n: number; pdf: Uint8Array; pages?: number } | null = null;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = await render(without(mid).content);
    if (r.pages !== undefined && r.pages <= args.pages) {
      best = { n: mid, pdf: r.pdf, pages: r.pages };
      hi = mid - 1;
    } else lo = mid + 1;
  }
  if (!best) {
    // Even with everything removable gone it runs over: keep the shortest version anyway.
    const n = removable.length;
    const shortest = without(n);
    const r = n ? await render(shortest.content) : first;
    return {
      content: n ? shortest.content : content,
      pdf: r.pdf,
      pages: r.pages,
      renders,
      trimmed: describeTrim(removable.slice(0, n), content),
      removedItems: shortest.removedItems,
      refilled: [],
      fits: false,
    };
  }

  // Refill: put removed bullets back, strongest first, while the last page has room.
  const dropped = new Set(removable.slice(0, best.n).map(unitKey));
  let pdf = best.pdf;
  let pages = best.pages;
  let fill = await measure(pdf);
  const refilled: Unit[] = [];
  // True when putting this bullet back also brings its job or project heading back.
  const itemGone = (u: Unit) => bulletsOf(itemsOf(content, u.section)[u.item]).every((_, b) => dropped.has(`${u.section}:${u.item}:${b}`));
  const candidates = removable
    .slice(0, best.n)
    .sort(
      (a, b) =>
        rankOf(b.score) - rankOf(a.score) ||
        (a.section === b.section ? 0 : a.section === "experience" ? -1 : 1) ||
        a.item - b.item ||
        a.bullet - b.bullet,
    );
  // The shortest bullet that did not fit, per kind (a bullet in a kept item, or one that brings its item back).
  const failed: Record<"bullet" | "item", number> = { bullet: Infinity, item: Infinity };
  let budget = fill === undefined ? BLIND_REFILL_RENDERS : MAX_REFILL_RENDERS;
  for (const u of candidates) {
    if (budget <= 0 || (fill !== undefined && fill >= FULL_PAGE)) break;
    const kind = itemGone(u) ? "item" : "bullet";
    if (u.text.length >= failed[kind]) continue;
    dropped.delete(unitKey(u));
    budget--;
    const r = await render(trimContent(content, dropped).content);
    if (r.pages !== undefined && r.pages <= args.pages) {
      pdf = r.pdf;
      pages = r.pages;
      fill = await measure(pdf);
      refilled.push(u);
    } else {
      dropped.add(unitKey(u));
      failed[kind] = Math.min(failed[kind], u.text.length);
    }
  }
  const kept = trimContent(content, dropped);
  const stillOut = removable.filter((u) => dropped.has(unitKey(u)));
  return {
    content: kept.content,
    pdf,
    pages,
    renders,
    trimmed: describeTrim(stillOut, content),
    removedItems: kept.removedItems,
    refilled: describeTrim(refilled, content),
    lastPageFill: fill,
    fits: true,
  };
}

function describeTrim(units: Array<{ section: Section; item: number; text: string }>, content: AnyResume) {
  return units.map((u) => ({ section: u.section, name: nameOf(itemsOf(content, u.section)[u.item]), bullet: u.text }));
}

/** The resume without the given bullets ("section:item:bullet"); items left with no bullets go too. */
function trimContent(content: AnyResume, drop: Set<string>): { content: AnyResume; removedItems: Array<{ section: Section; name: string }> } {
  const out = structuredClone(content);
  const removedItems: Array<{ section: Section; name: string }> = [];
  for (const section of SECTIONS) {
    if (!Array.isArray(out[section])) continue;
    out[section] = itemsOf(content, section)
      .map((item, i) => {
        if (!Array.isArray(item?.details)) return item;
        const details = item.details.filter((d: unknown, b: number) => typeof d !== "string" || !drop.has(`${section}:${i}:${b}`));
        if (details.length === 0 && item.details.length > 0) {
          removedItems.push({ section, name: nameOf(item) });
          return null;
        }
        return { ...item, details };
      })
      .filter(Boolean);
  }
  return { content: out, removedItems };
}
