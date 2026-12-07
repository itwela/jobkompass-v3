/**
 * Keeps the resume's own words for what a product, platform, client or employer IS.
 *
 * The writer may reword a bullet, but "an internal AI platform" must not turn into "an
 * enterprise knowledge assistant" because a posting used that phrase: that changes a fact
 * about the product. This module finds the descriptor noun phrases in the base resume
 * ("internal AI platform", "desktop app", "automated render service") and, when the
 * tailored bullet that rewrites a base bullet no longer contains one of them, puts the
 * candidate's own bullet back. A project or job description that loses its descriptor is
 * restored the same way.
 *
 * Adding a descriptor is the same change. "Built an internal AI platform serving as an
 * enterprise knowledge assistant" keeps the original noun but adds a second claim about what
 * the product is that no source fact makes (Futran: the posting did not even ask for it). So
 * a rewrite that adds a role phrase ("serving as / acting as / as an X") or a new noun phrase
 * for what something is (a new head noun, or a category word such as "enterprise" or
 * "healthcare" the source never uses) loses the addition: an appositive is cut out, anything
 * else goes back to the candidate's own bullet. Keyword rewording the fact supports ("RAG"
 * for "retrieval-augmented search", "REST APIs" for "APIs") is not a descriptor and passes.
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
  section: "experience" | "projects" | "summary";
  index: number;
  field: "details" | "description" | "summary";
  descriptor: string;
  from: string;
  to: string;
  /** "dropped": the rewrite lost the source's descriptor. "added": it claimed a new one. */
  kind?: "dropped" | "added";
}

// ---- added descriptors -------------------------------------------------------------

/** Words that say what category a product is in. New ones change the claim, not the wording. */
const CATEGORY_WORDS = new Set(
  "enterprise knowledge customer-facing consumer b2b b2c saas multi-tenant mission-critical production-grade healthcare clinical hipaa medical patient payer provider fintech banking financial insurance regulated government federal".split(" "),
);

const HEAD_GROUP = `(?:${HEAD_ALT})`;
/** "serving as an enterprise knowledge assistant", "acting as the team's copilot". */
const ROLE_PHRASE = new RegExp(
  `\\b(?:serv(?:ing|es|ed)|act(?:ing|s|ed)|function(?:ing|s|ed)|operat(?:ing|es|ed)|doubl(?:ing|es|ed)|positioned|position(?:ing|s))\\s+as\\s+(?:a|an|the|its|their|our)\\s+((?:[A-Za-z0-9][\\w.'/-]*\\s+){0,4}?${HEAD_GROUP})s?\\b`,
  "gi",
);
/** "…platform as an enterprise knowledge assistant": "as a/an" + up to four words + a head noun. */
const AS_PHRASE = new RegExp(`\\bas\\s+(?:a|an)\\s+((?:[A-Za-z0-9][\\w.'/-]*\\s+){0,4}?${HEAD_GROUP})s?\\b`, "gi");

const wordsIn = (text: string) => new Set(norm(text).split(/[^a-z0-9+#-]+/).filter(Boolean).flatMap((w) => [w, singular(w)]));

export interface AddedDescriptor {
  phrase: string;
  /** "role": an appositive ("serving as an X"), cut out of the rewrite. "noun": a new noun phrase, the bullet reverts. */
  how: "role" | "noun";
}

/**
 * Descriptor phrases the rewrite claims that the grounding (the source bullet, its item's
 * name and description, the candidate's answers and statements) does not. Lower case.
 */
export function addedDescriptors(rewrite: string, grounding: string, wider = ""): AddedDescriptor[] {
  const known = wordsIn(grounding);
  const out: AddedDescriptor[] = [];
  const seen = new Set<string>();
  // A phrase the item already uses word for word elsewhere (another of its bullets) is its own.
  const stated = (p: string) => keepsDescriptor(grounding, p) || (!!wider && keepsDescriptor(wider, p));
  const add = (phrase: string, how: AddedDescriptor["how"]) => {
    const p = norm(phrase);
    if (seen.has(p) || stated(p)) return;
    seen.add(p);
    out.push({ phrase: p, how });
  };
  for (const re of [ROLE_PHRASE, AS_PHRASE]) for (const m of rewrite.matchAll(re)) add(m[1], "role");
  for (const phrase of descriptorPhrases(rewrite)) {
    if (seen.has(phrase) || stated(phrase)) continue;
    const words = phrase.split(" ");
    const head = words[words.length - 1];
    const newHead = !known.has(head) && !known.has(singular(head));
    const newCategory = words.slice(0, -1).flatMap((w) => [w, ...w.split("-")]).some((w) => CATEGORY_WORDS.has(w) && !known.has(w));
    if (newHead || newCategory) add(phrase, "noun");
  }
  return out;
}

/** The rewrite with its role phrases ("serving as an X") cut out; null when nothing sensible is left. */
function withoutRolePhrases(text: string, phrases: string[]): string | null {
  let out = text;
  for (const re of [ROLE_PHRASE, AS_PHRASE]) {
    out = out.replace(new RegExp(re.source, re.flags), (whole, phrase: string) => (phrases.includes(norm(phrase)) ? "" : whole));
  }
  out = out
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/,\s*,/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .trim();
  return out.split(/\s+/).length >= 5 && out !== text ? out : null;
}

/**
 * The rewrite with every added descriptor removed: role phrases cut out, and the source
 * bullet back when a new noun phrase claims what something is. Unchanged when nothing was added.
 */
export function dropAddedDescriptors(rewrite: string, source: string | null, grounding: string, wider = ""): { text: string; added: AddedDescriptor[] } {
  const added = addedDescriptors(rewrite, grounding, wider);
  if (!added.length) return { text: rewrite, added };
  if (source && added.some((a) => a.how === "noun")) return { text: source, added };
  const cut = withoutRolePhrases(rewrite, added.filter((a) => a.how === "role").map((a) => a.phrase));
  if (cut && !addedDescriptors(cut, grounding, wider).length) return { text: cut, added };
  return { text: source ?? cut ?? rewrite, added };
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
  opts: {
    /** The candidate's own affirmative answers and statements: what they say a product is counts. */
    grounding?: string[];
  } = {},
): { resume: T; restored: DescriptorRestore[] } {
  const out = structuredClone(tailored) as Record<string, any>;
  const restored: DescriptorRestore[] = [];
  const extra = (opts.grounding ?? []).filter((g) => typeof g === "string").join("\n");

  // The summary: a role phrase the base never makes ("serving as an enterprise knowledge
  // assistant") is cut out. The summary is the writer's own prose, so nothing else reverts.
  const baseSummary = typeof base?.personalInfo?.summary === "string" ? base.personalInfo.summary : "";
  const summary = out.personalInfo?.summary;
  if (typeof summary === "string" && summary.trim()) {
    const grounding = [JSON.stringify(base ?? {}), extra].join("\n");
    const roles = addedDescriptors(summary, grounding).filter((a) => a.how === "role");
    if (roles.length) {
      const cut = withoutRolePhrases(summary, roles.map((r) => r.phrase)) ?? baseSummary;
      restored.push({ section: "summary", index: 0, field: "summary", descriptor: roles[0].phrase, from: summary, to: cut, kind: "added" });
      out.personalInfo = { ...out.personalInfo, summary: cut };
    }
  }
  for (const section of ["experience", "projects"] as const) {
    const baseItems: any[] = Array.isArray(base?.[section]) ? base[section] : [];
    const items: any[] = Array.isArray(out[section]) ? out[section] : [];
    items.forEach((item, index) => {
      const original = baseItems.find((b) => itemKey(b) === itemKey(item));
      if (!original) return;

      if (typeof original.description === "string" && typeof item.description === "string") {
        let reverted = false;
        for (const d of descriptorPhrases(original.description, { leading: true })) {
          if (!keepsDescriptor(item.description, d)) {
            restored.push({ section, index, field: "description", descriptor: d, from: item.description, to: original.description, kind: "dropped" });
            item.description = original.description;
            reverted = true;
            break;
          }
        }
        if (!reverted && item.description !== original.description) {
          const ground = [original.description, original.name, original.company, original.title, ...(original.details ?? []), extra].filter((x) => typeof x === "string").join("\n");
          const added = addedDescriptors(item.description, ground);
          if (added.length) {
            restored.push({ section, index, field: "description", descriptor: added[0].phrase, from: item.description, to: original.description, kind: "added" });
            item.description = original.description;
          }
        }
      }

      const baseBullets: string[] = (Array.isArray(original.details) ? original.details : []).filter((b: unknown) => typeof b === "string");
      if (!Array.isArray(item.details)) return;
      // What the item itself says it is: its name, title and description.
      const itemHead = [original.name, original.company, original.title, original.description].filter((x) => typeof x === "string").join("\n");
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
        if (best < 0 || score < 0.35) {
          // A bullet that rewrites no base bullet (an owner-stated fact): grounded by the whole item.
          const { text, added } = dropAddedDescriptors(bullet, null, [itemHead, ...baseBullets, extra].join("\n"));
          if (added.length && text !== bullet) restored.push({ section, index, field: "details", descriptor: added[0].phrase, from: bullet, to: text, kind: "added" });
          return text;
        }
        used.add(best);
        const source = baseBullets[best];
        for (const d of descriptorPhrases(source)) {
          if (!keepsDescriptor(bullet, d)) {
            restored.push({ section, index, field: "details", descriptor: d, from: bullet, to: source, kind: "dropped" });
            return source;
          }
        }
        if (bullet === source) return bullet;
        const { text, added } = dropAddedDescriptors(bullet, source, [source, itemHead, extra].join("\n"), baseBullets.join("\n"));
        if (added.length) restored.push({ section, index, field: "details", descriptor: added[0].phrase, from: bullet, to: text, kind: "added" });
        return text;
      });
    });
  }
  return { resume: out as T, restored };
}
