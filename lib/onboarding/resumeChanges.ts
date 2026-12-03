import type { ResumeContent } from "../resume/types";

/** One line in "What changed and why". */
export interface ResumeChange {
  section: "summary" | "skills" | "experience" | "projects" | "length" | "missing";
  title: string;
  note: string;
}

/** Which parts of the page get the blue mark. */
export interface ResumeMarks {
  summary: boolean;
  skills: boolean;
  /** Indices into content.experience whose bullets changed. */
  experience: number[];
  /** Indices into content.projects whose text changed. */
  projects: number[];
}

const norm = (s: unknown) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "");
const list = (a: unknown): string[] => (Array.isArray(a) ? a.map(norm).filter(Boolean) : []);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
// Some of the same bullets, possibly reordered, none reworded or added: picked for the
// role (the length budget keeps the best-matching ones). Anything added or reworded is a rewrite.
const selectedOnly = (was: string[], now: string[]) => now.length <= was.length && now.every((b) => was.includes(b));
const skillsOf = (c: Partial<ResumeContent>) => [...list(c.skills?.technical), ...list(c.skills?.additional)];

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const itemKey = (item: any) =>
  `${String(item?.company ?? item?.name ?? "")}|${String(item?.title ?? "")}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

/** The base item with the same identity, else the one at the same index. */
function sameItem<T>(baseItems: T[], item: unknown, index: number): T | undefined {
  const k = itemKey(item);
  return baseItems.find((b) => itemKey(b) === k) ?? baseItems[index];
}

type Named = { section: "experience" | "projects"; name: string };

/** What the length budget took out, and anything missing that it did not take out. */
export interface LengthChanges {
  pages: number;
  trimmed: { items: Named[]; bullets: number };
  lost?: { items: Named[]; bullets: Array<Named & { count: number }> };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Macy's, Lowe's and 3 more" */
function someNames(names: string[], max = 3): string {
  if (names.length <= max) return joinNames(names);
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/**
 * Compares the base resume with its tailored copy and says, in plain words, what
 * moved. Derived from the two documents, never from the model, so every note is true.
 */
export function describeResumeChanges(
  base: Partial<ResumeContent>,
  tailored: Partial<ResumeContent>,
  target: { role: string; length?: LengthChanges },
): { changes: ResumeChange[]; marks: ResumeMarks } {
  const changes: ResumeChange[] = [];
  const marks: ResumeMarks = { summary: false, skills: false, experience: [], projects: [] };

  const baseSummary = norm(base.personalInfo?.summary);
  const newSummary = norm(tailored.personalInfo?.summary);
  if (newSummary && newSummary !== baseSummary) {
    marks.summary = true;
    changes.push({ section: "summary", title: "Summary", note: baseSummary ? `Rewritten for ${target.role}` : `Written for ${target.role}` });
  }

  const baseSkills = skillsOf(base);
  const newSkills = skillsOf(tailored);
  if (newSkills.length && !same(baseSkills, newSkills)) {
    marks.skills = true;
    const lead = newSkills.filter((s, i) => baseSkills.indexOf(s) !== i).slice(0, 2);
    changes.push({ section: "skills", title: "Skills", note: lead.length ? `${joinNames(lead)} moved first` : "Reordered for this role" });
  }

  const baseExp = base.experience ?? [];
  let expRewritten = false;
  // A tailored resume can leave out jobs and projects (length budget), so each item is
  // compared with the base item of the same company/name and title, not the same index.
  (tailored.experience ?? []).forEach((job, i) => {
    const before = sameItem(baseExp, job, i);
    if (!before) return;
    const was = list(before.details);
    const now = list(job.details);
    if (same(was, now)) return;
    marks.experience.push(i);
    if (!selectedOnly(was, now)) expRewritten = true;
  });
  if (marks.experience.length) {
    const companies = marks.experience.map((i) => norm(tailored.experience?.[i]?.company)).filter(Boolean).slice(0, 2);
    const note = expRewritten
      ? companies.length ? `${joinNames(companies)} bullets rewritten for ${target.role}` : `Bullets rewritten for ${target.role}`
      : companies.length ? `The most relevant ${joinNames(companies)} work on top` : "The most relevant work on top";
    changes.push({ section: "experience", title: "Experience", note });
  }

  const baseProjects = base.projects ?? [];
  let projRewritten = false;
  (tailored.projects ?? []).forEach((p, i) => {
    const before = sameItem(baseProjects, p, i);
    if (!before) return;
    const descChanged = norm(before.description) !== norm(p.description);
    const was = list(before.details);
    const now = list(p.details);
    if (!descChanged && same(was, now)) return;
    marks.projects.push(i);
    if (descChanged || !selectedOnly(was, now)) projRewritten = true;
  });
  if (marks.projects.length) {
    changes.push({ section: "projects", title: "Projects", note: projRewritten ? "Described for this role" : "The most relevant work on top" });
  }

  const length = target.length;
  if (length) {
    const roles = length.trimmed.items.filter((i) => i.section === "experience").map((i) => i.name);
    const projects = length.trimmed.items.filter((i) => i.section === "projects").map((i) => i.name);
    const parts = [
      ...(roles.length ? [`left out ${someNames(roles)} (${plural(roles.length, "role")})`] : []),
      ...(projects.length ? [`${plural(projects.length, "project")} (${someNames(projects, 2)})`] : []),
      ...(length.trimmed.bullets ? [`${plural(length.trimmed.bullets, "lower-match bullet")}`] : []),
    ];
    if (parts.length) {
      const pages = length.pages === 1 ? "one page" : `${length.pages} pages`;
      changes.push({ section: "length", title: "Trimmed for length", note: `Kept to ${pages}: ${joinNames(parts)}` });
    }
    // Never folded into the length note: a job, project or bullets nobody chose to cut.
    const lostNames = [...(length.lost?.items ?? []).map((i) => i.name), ...(length.lost?.bullets ?? []).map((b) => `${plural(b.count, "bullet")} from ${b.name}`)];
    if (lostNames.length) {
      changes.push({ section: "missing", title: "Missing from this copy", note: `Not trimmed for length, check before sending: ${joinNames(lostNames)}` });
    }
  }

  return { changes, marks };
}
