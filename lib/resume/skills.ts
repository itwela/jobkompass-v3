/**
 * Deterministic skills cleanup, run after every AI rewrite of a resume (the tailor in
 * ./tailorResume.ts and the answers update in ./answerRewrite.ts). Pure: no network, no
 * model. It only ever removes entries, so it cannot add a fact the guard has not seen.
 *
 * THE RULE
 * - Every skill is compared by a key that ignores case and whitespace ("Node.js" ==
 *   "node .js", "React Native" == "reactnative"). The first spelling wins.
 * - A combined entry joins skills with " + ", " & ", " / " or an unspaced "+" between
 *   words ("React + TypeScript", "React+TypeScript", "RAG / vector search"). It stays as
 *   written, and every single skill it already names is dropped wherever it appears in
 *   the skills section, before or after it: "React + TypeScript, React, TypeScript" →
 *   "React + TypeScript". Combined entries are never split apart, so the writer's
 *   grouping survives. Two combined entries naming the same skills in any order are one.
 * - "C++", "C#", "CI/CD" and "A/B testing" are single skills: "+" next to "+" or the end
 *   of a word, and an unspaced "/", never split.
 * - A grouped entry ("Frontend: React, TypeScript") is read item by item, so duplicates
 *   inside one group or across groups and lists are caught too. A group left with no
 *   items is dropped. technical and additional are checked together, technical first.
 */

type SkillsSection = { technical?: string[] | null; additional?: string[] | null } | null | undefined;

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Comparison key: case and whitespace do not count, nor do stray edge punctuation marks. */
export function skillKey(skill: string): string {
  return skill
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/^[^a-z0-9+#.]+|[^a-z0-9+#]+$/g, "");
}

/** " + ", " & ", " / " between parts, or "React+TypeScript". "C++" and "CI/CD" stay whole. */
const COMBINED_SPLIT = /\s+[+&/]\s+|(?<=[A-Za-z0-9])\+(?=[A-Za-z])/;

/** The single skills a combined entry names, as keys. One part means it is not combined. */
export function skillParts(skill: string): string[] {
  return skill
    .split(COMBINED_SPLIT)
    .map(skillKey)
    .filter(Boolean);
}

/** Commas outside parentheses: "AWS (Lambda, S3), Docker" is two items. */
function splitTopLevel(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "(" || ch === "[") depth++;
    if ((ch === ")" || ch === "]") && depth > 0) depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map(squash).filter(Boolean);
}

interface Entry {
  label: string | null;
  items: string[];
}

/** "Frontend: React, TypeScript" → label + items. A plain entry is one item (or a comma list). */
function parseEntry(raw: string): Entry {
  const text = squash(raw);
  const colon = text.indexOf(":");
  // A label is short and comes before any list comma: "AI & Agents: LLM, MCP".
  if (colon > 0 && colon <= 40 && !text.slice(0, colon).includes(",")) {
    return { label: text.slice(0, colon).trim(), items: splitTopLevel(text.slice(colon + 1)) };
  }
  return { label: null, items: splitTopLevel(text) };
}

function formatEntry(entry: Entry): string {
  const list = entry.items.join(", ");
  return entry.label ? `${entry.label}: ${list}` : list;
}

const combinedKey = (parts: string[]) => [...new Set(parts)].sort().join("+");

/**
 * Dedupes several skill lists as one (in order), keeping each list's own entries.
 * Returns the cleaned lists in the same order they came in.
 */
export function dedupeSkillLists(lists: Array<string[] | null | undefined>): Array<string[] | null | undefined> {
  const parsed = lists.map((list) =>
    Array.isArray(list) ? list.filter((s): s is string => typeof s === "string").map(parseEntry) : list,
  );

  // Every single skill some combined entry already names.
  const covered = new Set<string>();
  for (const list of parsed) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      for (const item of entry.items) {
        const parts = skillParts(item);
        if (parts.length > 1) parts.forEach((p) => covered.add(p));
      }
    }
  }

  const seen = new Set<string>();
  return parsed.map((list, i) => {
    if (!Array.isArray(list)) return lists[i];
    const out: string[] = [];
    for (const entry of list) {
      const items = entry.items.filter((item) => {
        const parts = skillParts(item);
        if (!parts.length) return false;
        const key = parts.length > 1 ? `combined:${combinedKey(parts)}` : parts[0];
        if (parts.length === 1 && covered.has(parts[0])) return false;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (items.length) out.push(formatEntry({ ...entry, items }));
    }
    return out;
  });
}

/** One flat list of skills, deduped under the rule above. */
export function dedupeSkills(skills: string[]): string[] {
  return (dedupeSkillLists([skills])[0] as string[] | undefined) ?? [];
}

/** The skills section (technical + additional, checked together), deduped. */
export function dedupeSkillsSection<T extends SkillsSection>(skills: T): T {
  if (!skills || typeof skills !== "object") return skills;
  const [technical, additional] = dedupeSkillLists([skills.technical, skills.additional]);
  const out: Record<string, unknown> = { ...skills };
  if (Array.isArray(skills.technical)) out.technical = technical;
  if (Array.isArray(skills.additional)) out.additional = additional;
  return out as T;
}

/** A resume with its skills section (and the Joseph template's core competencies) deduped. */
export function dedupeResumeSkills<T>(resume: T): T {
  if (!resume || typeof resume !== "object") return resume;
  const r = resume as Record<string, any>;
  const hasSkills = r.skills && typeof r.skills === "object";
  const hasCompetencies = Array.isArray(r.coreCompetencies);
  if (!hasSkills && !hasCompetencies) return resume;
  return {
    ...r,
    ...(hasSkills ? { skills: dedupeSkillsSection(r.skills) } : {}),
    ...(hasCompetencies ? { coreCompetencies: dedupeSkills(r.coreCompetencies) } : {}),
  } as T;
}
