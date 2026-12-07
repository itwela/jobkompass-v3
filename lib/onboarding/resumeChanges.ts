import type { ResumeContent } from "../resume/types";

/** One line in "What changed and why". */
export interface ResumeChange {
  section: "summary" | "skills" | "experience" | "projects";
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
// Some of the same bullets, possibly reordered, none reworded or added: picked for the role
// (the selection keeps the best-matching ones). Anything added or reworded is a rewrite.
const selectedOnly = (was: string[], now: string[]) => now.length <= was.length && now.every((b) => was.includes(b));
const skillsOf = (c: Partial<ResumeContent>) => [...list(c.skills?.technical), ...list(c.skills?.additional)];

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const itemKey = (item: any) => `${norm(item?.company ?? item?.name)}|${norm(item?.title)}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

/** The base item with the same company/name and title, else the one at the same index. */
function sameItem<T>(baseItems: T[], item: unknown, index: number): T | undefined {
  const k = itemKey(item);
  return baseItems.find((b) => itemKey(b) === k) ?? baseItems[index];
}

/** "Macy's, Lowe's and 3 more" */
function someNames(names: string[], max = 3): string {
  if (names.length <= max) return joinNames(names);
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/** What the bullet selection and the page guard left out of a tailored resume. */
export interface SelectionChanges {
  perRole: number;
  pages: number;
  left: Array<{ section: "experience" | "projects"; name: string }>;
  trimmedBullets: number;
}

/**
 * Compares the base resume with its tailored copy and says, in plain words, what
 * moved. Derived from the two documents, never from the model, so every note is true.
 */
export function describeResumeChanges(
  base: Partial<ResumeContent>,
  tailored: Partial<ResumeContent>,
  target: { role: string; selection?: SelectionChanges },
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
  // A tailored resume can leave out jobs and projects, so each item is compared with the
  // base item of the same company/name and title, not the one at the same index.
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

  const sel = target.selection;
  if (sel && (sel.left.length || sel.trimmedBullets)) {
    const roles = [...new Set(sel.left.filter((l) => l.section === "experience").map((l) => l.name))];
    const projects = [...new Set(sel.left.filter((l) => l.section === "projects").map((l) => l.name))];
    const parts = [
      ...(roles.length ? [`${someNames(roles)} (${roles.length === 1 ? "1 role" : `${roles.length} roles`})`] : []),
      ...(projects.length ? [`${projects.length === 1 ? "1 project" : `${projects.length} projects`}`] : []),
      ...(sel.trimmedBullets ? [`${sel.trimmedBullets} lower-match ${sel.trimmedBullets === 1 ? "bullet" : "bullets"}`] : []),
    ];
    const note = `Kept the ${sel.perRole} bullets per role that best match ${target.role}, within ${sel.pages === 1 ? "one page" : `${sel.pages} pages`}; left out ${joinNames(parts)}`;
    const existing = changes.find((c) => c.section === "experience");
    if (existing) existing.note = `${existing.note}. ${note}`;
    else changes.push({ section: "experience", title: "Experience", note });
  }

  return { changes, marks };
}

/**
 * Notes for an answers update. The updated resume is compared with its base again, so
 * the first pass's notes are recomputed from the document as it is now (never copied
 * from the stored record), then each section whose bullets took the candidate's answers
 * says so in the same note.
 */
export function describeAnswerUpdate(
  base: Partial<ResumeContent>,
  updated: Partial<ResumeContent>,
  target: { role: string },
  applied: Array<{ section: "experience" | "projects"; index: number }>,
  addedSkills: string[] = [],
): { changes: ResumeChange[]; marks: ResumeMarks } {
  const { changes, marks } = describeResumeChanges(base, updated, target);
  const added = addedSkills.map(norm).filter(Boolean);
  if (added.length) {
    // The base comparison would call a skill the candidate confirmed "moved first". Say
    // what happened instead: the order note covers only the skills that were already there.
    const addedKeys = new Set(added.map((s) => s.toLowerCase()));
    const baseSkills = skillsOf(base);
    const kept = skillsOf(updated).filter((s) => !addedKeys.has(s.toLowerCase()));
    const lead = kept.filter((s, i) => baseSkills.indexOf(s) !== i).slice(0, 2);
    const order = kept.length && !same(baseSkills, kept) ? (lead.length ? `${joinNames(lead)} moved first` : "Reordered for this role") : "";
    const note = [order, `Added ${joinNames(added.slice(0, 2))} from your answers`].filter(Boolean).join(". ");
    marks.skills = true;
    const existing = changes.find((c) => c.section === "skills");
    if (existing) existing.note = note;
    else {
      const at = changes.findIndex((c) => c.section === "experience" || c.section === "projects");
      changes.splice(at < 0 ? changes.length : at, 0, { section: "skills", title: "Skills", note });
    }
  }
  for (const section of ["experience", "projects"] as const) {
    const hits = applied.filter((a) => a.section === section);
    if (!hits.length) continue;
    for (const { index } of hits) if (!marks[section].includes(index)) marks[section].push(index);
    marks[section].sort((a, b) => a - b);
    const names = [
      ...new Set(
        hits
          .map((a) => norm(section === "experience" ? updated.experience?.[a.index]?.company : updated.projects?.[a.index]?.name))
          .filter(Boolean),
      ),
    ].slice(0, 2);
    const count = `${hits.length} ${hits.length === 1 ? "bullet" : "bullets"}`;
    const answerNote = `Your answers added to ${count}${names.length ? ` at ${joinNames(names)}` : ""}`;
    const existing = changes.find((c) => c.section === section);
    if (existing) existing.note = `${existing.note}. ${answerNote}`;
    else changes.push({ section, title: section === "experience" ? "Experience" : "Projects", note: answerNote });
  }
  return { changes, marks };
}
