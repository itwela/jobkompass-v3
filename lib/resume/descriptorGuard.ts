/**
 * Keeps the resume's own words for what a product, platform, client or employer IS.
 *
 * The writer may reword a bullet, but "an internal AI platform" must not turn into "an
 * enterprise knowledge assistant" because a posting used that phrase: that changes a fact
 * about the product. This module finds the descriptor noun phrases in the base resume
 * ("internal AI platform", "desktop app", "automated render service") and, when the
 * tailored bullet that rewrites a base bullet no longer contains one of them, puts the
 * candidate's own bullet back. A project or job description that loses its descriptor is
 * restored the same way. Posting wording may still sit next to the original noun.
 *
 * Pure: no network, no model.
 */
import { bulletSimilarity } from "./bulletQuestions";

/** Nouns that say what a thing is. A phrase ending in one of these is a descriptor. */
const HEADS = [
  "platform", "platforms", "app", "apps", "application", "applications", "assistant", "assistants",
  "tool", "tools", "system", "systems", "service", "services", "engine", "pipeline", "pipelines",
  "store", "storefront", "site", "website", "marketplace", "extension", "cli", "chatbot", "copilot",
  "bot", "dashboard", "agency", "studio", "startup", "company", "server", "workspace", "archive",
  "generator", "planner", "microservice", "library", "sdk", "portal", "network", "brand", "business",
];

const HEAD_ALT = HEADS.join("|");
// "an internal AI platform", "the agent-first CLI", "a live AI career platform"; up to four modifiers.
const WITH_ARTICLE = new RegExp(`\\b(?:a|an|the)\\s+((?:[A-Za-z0-9][\\w.'/-]*\\s+){1,4}?(?:${HEAD_ALT}))\\b`, "gi");
// A description field often starts without an article: "Live multi-tenant AI career platform with real users".
const LEADING = new RegExp(`^\\s*((?:[A-Za-z0-9][\\w.'/-]*\\s+){0,5}?(?:${HEAD_ALT}))\\b`, "i");

const norm = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();
const singular = (s: string) => s.replace(/(?:ies)$/, "y").replace(/(?<!s)s$/, "");

/** Descriptor noun phrases in one piece of text, lower case. */
export function descriptorPhrases(text: string, opts: { leading?: boolean } = {}): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(WITH_ARTICLE)) {
    const phrase = norm(m[1]);
    // A bare "the tool" or "a system" says nothing; a descriptor needs a modifier.
    if (phrase.split(" ").length >= 2) out.add(phrase);
  }
  if (opts.leading) {
    const m = LEADING.exec(text);
    if (m && norm(m[1]).split(" ").length >= 2) out.add(norm(m[1]));
  }
  return [...out];
}

/** True when the text still carries the phrase (case, spacing and a plural ending ignored). */
export function keepsDescriptor(text: string, phrase: string): boolean {
  const t = norm(text);
  const p = norm(phrase);
  if (t.includes(p)) return true;
  const words = p.split(" ");
  const head = words.pop() ?? "";
  const stem = [...words, singular(head)].join(" ");
  return t.includes(stem);
}

export interface DescriptorRestore {
  section: "experience" | "projects";
  index: number;
  field: "details" | "description";
  descriptor: string;
  from: string;
  to: string;
}

const itemKey = (item: any) =>
  `${norm(String(item?.company ?? item?.name ?? ""))}|${norm(String(item?.title ?? ""))}`.replace(/[^a-z0-9|]/g, "");

/**
 * Restores every rewritten bullet or description that dropped one of the base resume's
 * descriptor phrases. Items are matched by company/name and title, bullets by wording,
 * so the check still works after bullets were reordered or trimmed.
 */
export function preserveDescriptors<T extends Record<string, any>>(
  base: Record<string, any>,
  tailored: T,
): { resume: T; restored: DescriptorRestore[] } {
  const out = structuredClone(tailored) as Record<string, any>;
  const restored: DescriptorRestore[] = [];
  for (const section of ["experience", "projects"] as const) {
    const baseItems: any[] = Array.isArray(base?.[section]) ? base[section] : [];
    const items: any[] = Array.isArray(out[section]) ? out[section] : [];
    items.forEach((item, index) => {
      const original = baseItems.find((b) => itemKey(b) === itemKey(item));
      if (!original) return;

      if (typeof original.description === "string" && typeof item.description === "string") {
        for (const d of descriptorPhrases(original.description, { leading: true })) {
          if (!keepsDescriptor(item.description, d)) {
            restored.push({ section, index, field: "description", descriptor: d, from: item.description, to: original.description });
            item.description = original.description;
            break;
          }
        }
      }

      const baseBullets: string[] = (Array.isArray(original.details) ? original.details : []).filter((b: unknown) => typeof b === "string");
      if (!Array.isArray(item.details)) return;
      const used = new Set<number>();
      item.details = item.details.map((bullet: unknown) => {
        if (typeof bullet !== "string") return bullet;
        // The base bullet this one rewrites: the closest by shared words.
        let best = -1;
        let score = 0;
        baseBullets.forEach((b, i) => {
          if (used.has(i)) return;
          const s = bulletSimilarity(b, bullet);
          if (s > score) {
            best = i;
            score = s;
          }
        });
        if (best < 0 || score < 0.35) return bullet;
        used.add(best);
        const source = baseBullets[best];
        for (const d of descriptorPhrases(source)) {
          if (!keepsDescriptor(bullet, d)) {
            restored.push({ section, index, field: "details", descriptor: d, from: bullet, to: source });
            return source;
          }
        }
        return bullet;
      });
    });
  }
  return { resume: out as T, restored };
}
