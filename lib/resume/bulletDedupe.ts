/**
 * Near-identical bullets inside one job or project: the same sentence twice, differing only
 * in punctuation or a connective ("…orders; worked directly…" and "…orders, and worked
 * directly…"). The writer rewords a bullet and a later pass can put the candidate's original
 * back beside it; a recruiter then reads the same line twice. Pure: no network, no model.
 * Relative imports only: bundled into Convex node actions too.
 */

type AnyResume = Record<string, any>;
const SECTIONS = ["experience", "projects"] as const;

/** Words that join clauses and carry no fact: dropping them never changes what a bullet says. */
const CONNECTIVES = new Set(["and", "also", "then", "plus", "while", "as", "well", "which", "that", "who"]);

/** The bullet's words with punctuation, case and connectives flattened away. */
export function bulletCore(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‐-―]/g, "-")
    .replace(/(\d),(\d)/g, "$1$2")
    .split(/[^a-z0-9%$+#.]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w && !CONNECTIVES.has(w));
}

const numbers = (words: string[]) => words.filter((w) => /\d/.test(w)).sort().join(" ");

/**
 * True when two bullets say the same thing in (nearly) the same words: identical once
 * punctuation and connectives are ignored, or sharing at least 90% of their words with the
 * same numbers and about the same length. Two bullets with different numbers are never
 * near-identical.
 */
export function nearIdentical(a: string, b: string): boolean {
  const wa = bulletCore(a);
  const wb = bulletCore(b);
  if (!wa.length || !wb.length) return false;
  if (wa.join(" ") === wb.join(" ")) return true;
  if (numbers(wa) !== numbers(wb)) return false;
  if (Math.abs(wa.length - wb.length) > 2) return false;
  const sa = new Set(wa);
  const sb = new Set(wb);
  let shared = 0;
  for (const w of sa) if (sb.has(w)) shared++;
  return shared / new Set([...sa, ...sb]).size >= 0.9;
}

export interface DedupedBullet {
  section: "experience" | "projects";
  name: string;
  kept: string;
  removed: string;
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const itemsOf = (r: AnyResume | null | undefined, s: string): any[] => (Array.isArray(r?.[s]) ? r![s] : []);
const nameOf = (item: any) => clean(item?.company ?? item?.name) || clean(item?.title);
const itemKey = (item: any) => `${clean(item?.company ?? item?.name)}|${clean(item?.title)}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

/**
 * Removes near-identical bullets inside each job and project, keeping one per pair at the
 * earlier position. The writer's wording wins: when one of the two is the candidate's base
 * bullet copied back verbatim and the other is not, the other (the writer's) is kept.
 */
export function dedupeNearIdenticalBullets<T extends AnyResume>(resume: T, base?: AnyResume | null): { resume: T; removed: DedupedBullet[] } {
  const out = structuredClone(resume) as AnyResume;
  const removed: DedupedBullet[] = [];
  for (const section of SECTIONS) {
    for (const item of itemsOf(out, section)) {
      if (!Array.isArray(item?.details)) continue;
      const baseItem = itemsOf(base, section).find((b) => itemKey(b) === itemKey(item));
      const baseLines = new Set((Array.isArray(baseItem?.details) ? baseItem.details : []).map(clean));
      const kept: unknown[] = [];
      for (const d of item.details) {
        if (typeof d !== "string") {
          kept.push(d);
          continue;
        }
        const twin = kept.findIndex((k) => typeof k === "string" && nearIdentical(k, d));
        if (twin < 0) {
          kept.push(d);
          continue;
        }
        const earlier = kept[twin] as string;
        // Keep the writer's line: replace a verbatim base copy with the rewrite, in place.
        const keepNew = baseLines.has(clean(earlier)) && !baseLines.has(clean(d));
        if (keepNew) kept[twin] = d;
        removed.push({ section, name: nameOf(item), kept: keepNew ? d : earlier, removed: keepNew ? earlier : d });
      }
      item.details = kept;
    }
  }
  return { resume: out as T, removed };
}
