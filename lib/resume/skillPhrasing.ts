/**
 * Deterministic fixes to how the writer phrases a few skills, after the fact guard:
 * - Pinecone is written "Vector databases (Pinecone)", once, instead of "Pinecone, RAG,
 *   vector databases" or "Pinecone, RAG / vector search" spread over a line;
 * - a concept phrase that only exists as an example in the writing standard ("Generative AI
 *   RAG/search", "enterprise knowledge assistant") and that the posting never uses is taken
 *   out of the skills, core competencies and summary: the writer copied it from the prompt.
 * Removal and renaming only: nothing here adds a skill the resume does not already show.
 *
 * Relative imports only: bundled into Convex too.
 */
import { stripSkills } from "./confirmedSkills";

type AnyResume = Record<string, any>;

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** "Label: a, b (c, d), e" → label and top-level items. */
function splitLine(entry: string): { label: string; items: string[] } {
  const idx = entry.indexOf(":");
  const label = idx > 0 && entry[idx + 1] !== "/" ? entry.slice(0, idx + 1) : "";
  const body = label ? entry.slice(idx + 1) : entry;
  const items: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      items.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  items.push(cur.trim());
  return { label, items: items.filter(Boolean) };
}

const joinLine = (label: string, items: string[]) => (label ? `${label} ${items.join(", ")}` : items.join(", "));

/** The exact phrase for Pinecone in skills. */
export const VECTOR_DB_PHRASE = "Vector databases (Pinecone)";
const PINECONE = /^pinecone$/i;
/** Other ways a skills line says "vector database" (merged into VECTOR_DB_PHRASE). */
const VECTOR_ITEM = /^(?:vector\s+(?:databases?|dbs?|stores?|search|indexes?)|vector\s+databases?\s*\(pinecone\))$/i;
/** "RAG / vector search": the RAG part is kept on its own. */
const RAG_VECTOR = /^rag\s*\/\s*vector\s+(?:search|databases?|stores?)$|^vector\s+(?:search|databases?)\s*\/\s*rag$/i;

/**
 * Pinecone as "Vector databases (Pinecone)" in the skills lists, once, when the base resume
 * lists Pinecone. Other "vector database / vector search" items in the skills lines go (they
 * say the same thing); "RAG / vector search" becomes "RAG" unless RAG is already listed.
 * Core competencies that only say "vector databases" go too when a skills line has the phrase.
 */
export function vectorDatabasesPhrase(resume: AnyResume, base: AnyResume | null | undefined): AnyResume {
  const baseText = JSON.stringify(base?.skills ?? base ?? "").toLowerCase();
  if (!baseText.includes("pinecone")) return resume;
  const out = structuredClone(resume);
  const skills = out?.skills;
  if (!skills || typeof skills !== "object" || Array.isArray(skills)) return resume;
  const lists = (["technical", "additional"] as const).filter((k) => Array.isArray(skills[k]));
  const allItems = lists.flatMap((k) => (skills[k] as string[]).flatMap((e) => (typeof e === "string" ? splitLine(e).items : [])));
  const hasPinecone = allItems.some((i) => PINECONE.test(i) || /^vector databases?\s*\(pinecone\)$/i.test(i));
  const hasVector = allItems.some((i) => VECTOR_ITEM.test(i) || RAG_VECTOR.test(i));
  if (!hasPinecone && !hasVector) return resume;
  const ragListed = allItems.some((i) => /^rag$/i.test(i));
  let placed = false;
  // The phrase goes where Pinecone was, else where the first vector item was.
  const anchorIsPinecone = hasPinecone;
  for (const k of lists) {
    const next: string[] = [];
    for (const entry of skills[k] as unknown[]) {
      if (typeof entry !== "string") {
        next.push(entry as any);
        continue;
      }
      const { label, items } = splitLine(entry);
      const kept: string[] = [];
      let rag = false;
      for (const item of items) {
        const isPine = PINECONE.test(item) || /^vector databases?\s*\(pinecone\)$/i.test(item);
        const isVector = VECTOR_ITEM.test(item);
        const isRagVector = RAG_VECTOR.test(item);
        if (isRagVector && !ragListed) rag = true;
        if ((anchorIsPinecone ? isPine : isVector || isRagVector) && !placed) {
          kept.push(VECTOR_DB_PHRASE);
          placed = true;
          continue;
        }
        if (isPine || isVector || isRagVector) continue;
        kept.push(item);
      }
      if (rag && !kept.some((i) => /^rag$/i.test(i))) kept.push("RAG");
      if (!kept.length) continue;
      next.push(joinLine(label, kept));
    }
    skills[k] = next;
  }
  if (placed && Array.isArray(out.coreCompetencies)) {
    out.coreCompetencies = out.coreCompetencies.filter((c: unknown) => typeof c !== "string" || !/^vector\s+databases?$/i.test(c.trim()));
  }
  return out;
}

/**
 * Concept phrases that appear in the writing standard only as examples
 * (./writingStandard.ts). The writer copies them even when the posting never says them.
 */
export const PROMPT_EXAMPLE_PHRASES = ["Generative AI RAG/search", "enterprise knowledge assistant", "enterprise knowledge assistants", "AI chatbot/copilot", "chatbot/copilot"];

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Takes out a prompt-example concept phrase the posting does not contain, from the skills
 * lines, core competencies and the summary. One the posting uses stays.
 */
export function withoutPromptExamples(resume: AnyResume, posting: string | null | undefined): AnyResume {
  const p = norm(clean(posting));
  const banned = PROMPT_EXAMPLE_PHRASES.filter((x) => !p.includes(norm(x)));
  if (!banned.length) return resume;
  const isBanned = (item: string) => banned.some((b) => norm(item) === norm(b) || norm(item) === norm(`${b}s`));
  const text = JSON.stringify(resume ?? {}).toLowerCase();
  if (!banned.some((b) => text.includes(norm(b)))) return resume;
  const out = structuredClone(resume);
  const skills = out?.skills;
  if (skills && typeof skills === "object" && !Array.isArray(skills)) {
    for (const k of ["technical", "additional"] as const) {
      if (!Array.isArray(skills[k])) continue;
      skills[k] = (skills[k] as unknown[]).flatMap((entry) => {
        if (typeof entry !== "string") return [entry];
        const { label, items } = splitLine(entry);
        const kept = items.filter((i) => !isBanned(i));
        if (kept.length === items.length) return [entry];
        return kept.length ? [joinLine(label, kept)] : [];
      });
    }
  } else if (Array.isArray(skills)) {
    out.skills = skills.filter((s: unknown) => typeof s !== "string" || !isBanned(s));
  }
  if (Array.isArray(out.coreCompetencies)) out.coreCompetencies = out.coreCompetencies.filter((c: unknown) => typeof c !== "string" || !isBanned(c));
  const summary = out?.personalInfo?.summary;
  if (typeof summary === "string") {
    const hits = banned.filter((b) => summary.toLowerCase().includes(b.toLowerCase()));
    if (hits.length) {
      const cut = stripSkills(summary, hits);
      if (cut) out.personalInfo.summary = cut;
    }
  }
  return out;
}
