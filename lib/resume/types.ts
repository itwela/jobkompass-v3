/**
 * Shared resume content structure and helpers.
 * All templates use this unified format.
 */

export interface Language {
  language: string;
  proficiency: string;
}

export interface ResumeContent {
  personalInfo: {
    name?: string;
    firstName?: string;
    lastName?: string;
    citizenship?: string | null;
    email: string;
    phone?: string | null;
    location?: string | null;
    linkedin?: string | null;
    github?: string | null;
    portfolio?: string | null;
    summary?: string | null;
  };
  experience?: Array<{
    company: string;
    title: string;
    location?: string | null;
    date: string;
    details?: string[] | null;
  }> | null;
  education?: Array<{
    name: string;
    degree: string;
    field?: string | null;
    location?: string | null;
    startDate?: string | null;
    endDate: string;
    details?: string[] | null;
  }> | null;
  projects?: Array<{
    name: string;
    description: string;
    date?: string | null;
    technologies?: string[] | null;
    details?: string[] | null;
  }> | null;
  skills?: {
    technical?: string[] | null;
    additional?: string[] | null;
  } | null;
  certifications?: Array<{
    name: string;
    issuer?: string | null;
    date?: string | null;
    credentialId?: string | null;
  }> | null;
  /** Mar template only: internships rendered as their own bulleted section. */
  internships?: Array<{
    company: string;
    title: string;
    location?: string | null;
    date: string;
    details?: string[] | null;
  }> | null;
  /** Joseph template only: pipe-separated core competencies list. */
  coreCompetencies?: string[] | null;
  /** Joseph template only: compact early-career entries rendered without bullets. */
  earlyCareer?: Array<{
    title: string;
    company: string;
    location?: string | null;
    date: string;
  }> | null;
  additionalInfo?: {
    interests?: string[] | null;
    hobbies?: string[] | null;
    languages?: Language[] | null;
    references?: string | null;
  } | null;
}

/**
 * Control characters (other than tab and newline) are never legitimate resume text, and
 * some have TeX meanings (U+000B can act as a superscript char, enabling ^^-escapes that
 * spell out commands; U+000C is \outer). Removed before any escaping.
 */
export function stripControlChars(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function escapeLatex(text: string | null | undefined): string {
  if (!text) return '';
  return stripControlChars(text)
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\$/g, '\\$')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    // Unicode symbols the default pdfLaTeX fonts can't render - they get silently
    // dropped rather than erroring, so swap in LaTeX-safe equivalents.
    .replace(/→/g, '$\\rightarrow$')
    .replace(/←/g, '$\\leftarrow$')
    .replace(/[–—]/g, '--');
}

/** Mixed-case names TeX would hyphenate mid-word ("Ope-nAI", "Py-Torch", "Tensor-Flow"). */
const MIXED_CASE_WORD = /(?<![\\A-Za-z0-9{])([A-Za-z0-9]*[a-z][A-Z][A-Za-z0-9]*)(?![A-Za-z0-9])/g;
/** Short hyphenated names TeX would break at the hyphen ("scikit-/learn", "pdf-/lib"). */
const HYPHENATED_WORD = /(?<![\\A-Za-z0-9{-])([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+){1,2})(?![A-Za-z0-9-])/g;
const MAX_WHOLE_HYPHENATED = 14;

/**
 * Keeps product and tool names whole at a line end: TeX hyphenates "OpenAI" as "Ope-nAI"
 * and breaks "scikit-learn" after its hyphen, which reads as two words and splits the
 * keyword an applicant tracking system searches for. Wraps mixed-case words and short
 * hyphenated words in \mbox{} (TeX never breaks inside one). Takes text that is already
 * escaped (escapeLatex) and never touches a command (anything after a backslash).
 */
export function keepTechWordsWhole(escaped: string): string {
  return escaped
    .replace(HYPHENATED_WORD, (w) => (w.length <= MAX_WHOLE_HYPHENATED ? `\\mbox{${w}}` : w))
    .replace(MIXED_CASE_WORD, (w) => `\\mbox{${w}}`);
}

/** escapeLatex for body copy (summary, bullets, skills): tool names stay whole at line ends. */
export function escapeLatexBody(text: string | null | undefined): string {
  return keepTechWordsWhole(escapeLatex(text));
}

export function getFullName(content: ResumeContent): { firstName: string; lastName: string; fullName: string } {
  let firstName = content.personalInfo.firstName || '';
  let lastName = content.personalInfo.lastName || '';
  if (!firstName && !lastName && content.personalInfo.name) {
    const parts = content.personalInfo.name.split(' ');
    firstName = parts[0] || '';
    lastName = parts.slice(1).join(' ') || '';
  }
  return { firstName, lastName, fullName: `${firstName} ${lastName}`.trim() };
}

/** Build contact link parts with actual URLs displayed (linkedin.com/in/xyz, github.com/xyz, etc.) */
export function buildContactLinkParts(content: ResumeContent): string[] {
  const parts: string[] = [];
  parts.push(`\\href{mailto:${escapeLatex(content.personalInfo.email)}}{${escapeLatex(content.personalInfo.email)}}`);
  if (content.personalInfo.location) {
    parts.push(escapeLatex(content.personalInfo.location));
  }
  if (content.personalInfo.linkedin) {
    const h = content.personalInfo.linkedin
      .replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//i, '')
      .replace(/^linkedin\.com\/in\//i, '')
      .replace(/\/$/, '');
    parts.push(`\\href{https://linkedin.com/in/${escapeLatex(h)}}{linkedin.com/in/${escapeLatex(h)}}`);
  }
  if (content.personalInfo.github) {
    const h = content.personalInfo.github
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/^github\.com\//i, '')
      .replace(/\/$/, '');
    parts.push(`\\href{https://github.com/${escapeLatex(h)}}{github.com/${escapeLatex(h)}}`);
  }
  if (content.personalInfo.portfolio) {
    let url = content.personalInfo.portfolio.trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const display = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    parts.push(`\\href{${escapeLatex(url)}}{${escapeLatex(display)}}`);
  }
  return parts;
}
