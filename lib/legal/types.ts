/**
 * The legal pages (privacy, terms, cookies, accessibility) are data, drawn by one shared layout.
 * Text may contain links written as [label](/path or https://…) and **bold**.
 */
export type LegalBlock =
  | { p: string }
  | { h3: string }
  | { list: string[] }
  | { table: { head: string[]; rows: string[][] } }
  | { note: string };

export interface LegalSection {
  id: string;
  title: string;
  blocks: LegalBlock[];
}

export interface LegalDoc {
  slug: "privacy" | "terms" | "cookies" | "accessibility";
  /** Small label above the title. */
  kicker: string;
  title: string;
  /** One line under the title. */
  description: string;
  /** Shown in the card at the top: the plain-language version, a few short points. */
  summary: string[];
  sections: LegalSection[];
  /** Set when this page changed after the others: the day its text took effect. */
  effective?: { day: string; label: string };
}

/** The date the current versions took effect. Change it only when the text changes. */
export const LEGAL_EFFECTIVE = "2026-12-09";
export const LEGAL_EFFECTIVE_LABEL = "December 9, 2026";

/** Who runs the service. One place, so every page names the same operator. */
export const OPERATOR = {
  name: "Itwela Ibomu",
  place: "Georgia, United States",
  email: "myjobkompass@gmail.com",
} as const;

export const MAILTO = `mailto:${OPERATOR.email}`;
