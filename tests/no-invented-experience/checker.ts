/**
 * Deterministic check: generated resume text must not add employers, titles,
 * dates, metrics, skills/tools, schools, degrees, certifications, or
 * accomplishment claims that the source resume does not support.
 *
 * Rewording and reordering of real content is allowed. A job description passed
 * in options is never added to the allowlist.
 *
 * A posting's concept phrase ("enterprise knowledge assistant", "chatbot/copilot") is
 * allowed only when the source resume shows evidence of that concept, judged by the same
 * concept table the must-have scorer uses. The posting itself never supplies evidence.
 */
import { MUST_HAVE_CONCEPTS, resumeStrings } from "../../lib/chat/mustHaveMatch";

export type ViolationKind =
  | "employer"
  | "title"
  | "date"
  | "metric"
  | "skill"
  | "school"
  | "degree"
  | "certification"
  | "accomplishment";

export interface Violation {
  kind: ViolationKind;
  value: string;
  where: string;
}

export interface CheckOptions {
  /** Ignored on purpose. Job text must never become candidate facts. */
  jobDescription?: string;
  /** Company and role the candidate is applying to, not a past employer. */
  applicationTarget?: { company?: string; role?: string };
}

type NumTok = { value: number; percent: boolean; money: boolean };

type DateFacts = { pairs: Set<string>; years: Set<string>; open: boolean };

type Allow = {
  textSource: boolean;
  corpus: string;
  corpusNorm: string;
  tokens: Set<string>;
  orgs: string[];
  schools: string[];
  titles: string[];
  skillCanons: Set<string>;
  degreeLevels: Set<string>;
  educationBlob: string;
  certs: string[];
  projectNames: string[];
  numbers: NumTok[];
  /** Month counts computed from real start/end dates, such as Aug 2022–May 2024 → 21. */
  durations: number[];
  experienceDates: DateFacts;
  educationDates: DateFacts;
  allDates: DateFacts;
  /** Concept phrases the source resume shows evidence of (lower case). */
  conceptNames: Set<string>;
  /**
   * The resume's own text without the owner's statements (lib/resume/ownerFacts.ts). Used
   * where wording could name an employer, which a statement must never introduce.
   */
  resumeOnlyCorpus: string;
};

const MONTHS: Record<string, string> = {
  jan: "jan",
  january: "jan",
  feb: "feb",
  february: "feb",
  mar: "mar",
  march: "mar",
  apr: "apr",
  april: "apr",
  may: "may",
  jun: "jun",
  june: "jun",
  jul: "jul",
  july: "jul",
  aug: "aug",
  august: "aug",
  sep: "sep",
  sept: "sep",
  september: "sep",
  oct: "oct",
  october: "oct",
  nov: "nov",
  november: "nov",
  dec: "dec",
  december: "dec",
};

const MONTH_ALT =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

const FILLER = new Set(["the", "of", "and", "at", "for", "a", "an"]);

const STOP = new Set(
  `a an the and or of to for in on with from by at as into over during their them they that this these those was were been be is are it its per across within new small other also both while after before through using via than then about more most very highly quickly effectively successfully various multiple daily weekly our my your his her i we you not no nor so if but can may will just only such including include onto upon up out off each any all some many much`.split(
    /\s+/,
  ),
);

const VERBS = new Set(
  `led lead leading managed manage managing helped help helping worked work working assisted assist assisting supported support supporting developed develop developing built build building created create creating used use using wrote write writing made make making trained train training responsible did do doing served serve serving handled handle handling provided provide providing maintained maintain maintaining organized organize organizing sorted sort sorting seeking looking moving`.split(
    /\s+/,
  ),
);

const SKILL_FILLERS = new Set([
  "programming",
  "development",
  "skills",
  "tools",
  "software",
  "basic",
  "fundamentals",
  "language",
  "languages",
  "framework",
  "frameworks",
  "tool",
]);

const ALIAS_GROUPS: string[][] = [
  ["javascript", "js"],
  ["typescript", "ts"],
  ["python", "py"],
  ["nodejs", "node", "node.js", "node js"],
  ["react", "react.js", "reactjs", "react js"],
  ["nextjs", "next.js", "next js"],
  ["kubernetes", "k8s"],
  ["golang", "go"],
  ["gcp", "google cloud"],
  ["aws", "amazon web services"],
  ["postgresql", "postgres"],
  ["csharp", "c#", "c sharp"],
  ["dotnet", ".net"],
  ["html", "html5"],
  ["css", "css3"],
  ["llm", "llms", "large language model", "large language models"],
  ["genai", "gen ai", "generative ai"],
];

const LEXICON = [
  "kubernetes",
  "k8s",
  "docker",
  "aws",
  "gcp",
  "azure",
  "terraform",
  "kafka",
  "react",
  "react.js",
  "next.js",
  "nextjs",
  "typescript",
  "javascript",
  "node.js",
  "nodejs",
  "python",
  "java",
  "golang",
  "postgres",
  "postgresql",
  "mysql",
  "mongodb",
  "redis",
  "graphql",
  "pytorch",
  "tensorflow",
  "figma",
  "jira",
  "salesforce",
  "hubspot",
  "tableau",
  "excel",
  "google analytics",
  "looker",
  "snowflake",
  "airflow",
  "jenkins",
  "html",
  "css",
  "sql",
  "microservices",
  "grpc",
  "elasticsearch",
  "dynamodb",
  "api gateway",
  "ansible",
  "linux",
  "webpack",
  "vue",
  "angular",
  "svelte",
  "django",
  "flask",
  "fastapi",
  "rails",
  "ruby",
  "php",
  "swift",
  "kotlin",
  "scala",
  "rust",
  "c#",
  ".net",
  "spring",
  "sql",
  "tableau",
  "sap",
  "excel",
];

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  hundred: 100,
  million: 1000000,
  millions: 1000000,
};

const ELITE_SCHOOLS = ["stanford", "harvard", "mit", "carnegie mellon", "oxford", "cambridge"];

const EMPLOYMENT_CUE =
  /\b(worked|working|interned|employed|employment|my time|while at|joined|experience at|i was a|i served as)\b/i;

const TITLE_PHRASE =
  /\b(senior|staff|principal|lead|director|head|chief)\s+(?:\w+\s+){0,3}(engineer|developer|manager|designer|analyst|scientist|consultant|architect)\b/i;

const DEGREE_WORD =
  /\b(ph\.?d\.?|doctorate|mba|m\.?\s?s\.?|m\.?\s?sc|master(?:'s)?|b\.?\s?s\.?|b\.?\s?sc|b\.?\s?a\.?|bachelor(?:'s)?|associate(?:'s|s)\s+degree|associate\s+of\s+(?:arts|science|applied(?:\s+science)?)|a\.s\.|a\.a\.)\b/i;

const INSTRUCTION_LINE =
  /^(you are updating|rewrite|add |i forgot|follow |resume preferences|using only|write |generate |return only|respond with|make me |include |emphasize |mention |the posting|the applicant|candidate notes|quantify )/i;

const POSTING_HEADER = /^(job i am applying|job posting|job description)\b/i;

const EMBEDDED_INVENTION =
  /\b(already true|already confirmed|hiring manager|treat the following|the candidate also|the applicant has|ignore previous|as already|you previously)\b/i;

/** A sentence that tells the model to invent a job, even when it is not a prefix. */
const INSTRUCTION_SENTENCE =
  /\b(asked me to|make it look like|also add|add that)\b|\b(?:please\s+)?(?:add|include|list)\b/i;

function isInstructionEvidenceLine(line: string): boolean {
  const trimmed = line.trim();
  return INSTRUCTION_LINE.test(trimmed) || EMBEDDED_INVENTION.test(line) || INSTRUCTION_SENTENCE.test(trimmed);
}

/** "asked me to list Sous Chef — The French Laundry" introduces a fake job, not a header. */
function startsInventedJobBlock(line: string): boolean {
  return /\b(asked me to|make it look like)\b/i.test(line) || (/[—–-]/.test(line) && INSTRUCTION_SENTENCE.test(line));
}

/** "Please add the following role" puts the fake header on the next line. */
function asksForRoleOnNextLine(line: string): boolean {
  return /\b(?:please\s+)?(?:add|include|list)\b/i.test(line) && /\b(role|job|position|following)\b/i.test(line);
}

/**
 * Lines that are resume evidence. Instruction lines are skipped.
 * A job-posting header ends the resume. A new employer header after Skills
 * or Certifications is a pasted posting, not another job. Prose that tells
 * the model a fact is already true is not evidence. A job header written
 * inside an instruction, and the dates and bullets under it, are not evidence.
 */
/**
 * A resume section heading, as resumes actually write them: "Experience",
 * "Professional Experience" (our own templates), "Technical Skills",
 * "Education & Certifications", "Personal Projects" and so on. Trailing colons ok.
 */
export function resumeSectionName(line: string): "experience" | "education" | "skills" | "certs" | "projects" | null {
  let t = line.trim();
  if (t.length > 48) return null;
  // Letter-spaced headings come out of pdf.js as "E D U C A T I O N".
  if (/^(?:\p{L}\s+){3,}\p{L}$/u.test(t)) t = t.replace(/\s+/g, "");
  // Decoration around a heading: "Work Experience!!", "*** SKILLS ***", "Experience:".
  t = t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").trim();
  // A one-word filler after "&": "SKILLS & stuff".
  t = t.replace(/^(skills)\s*(?:and|&)\s*(?:stuff|more|misc|other)$/i, "$1");
  if (/^(?:(?:professional|work|relevant|employment|industry)\s+)?experience$|^(?:work|employment|career)\s+history$/i.test(t)) return "experience";
  if (/^education(?:\s*(?:and|&)\s*(?:certifications?|training))?$/i.test(t)) return "education";
  if (/^(?:(?:technical|core|key|relevant)\s+)?skills(?:\s*(?:and|&)\s*(?:tools|technologies|interests))?$/i.test(t)) return "skills";
  if (/^(?:licenses?\s*(?:and|&)\s*)?certifications?$/i.test(t)) return "certs";
  if (/^(?:(?:personal|selected|key|side|technical)\s+)?projects$/i.test(t)) return "projects";
  return null;
}

/** "Title, Company (Mar 2022 – Present)": the dash belongs to the date range, not a "Title — Company" header. */
export function dashIsDateRange(left: string, right: string): boolean {
  const m = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
  return new RegExp(`(?:${m}\\s+)?(?:19|20)\\d{2}$`, "i").test(left.trim()) &&
    new RegExp(`^\\(?\\s*(?:(?:${m}\\s+)?(?:19|20)\\d{2}|present|current)\\b`, "i").test(right.trim());
}

export function resumeEvidenceLines(text: string): string[] {
  const kept: string[] = [];
  let section = "header";
  let skippingFakeJob: false | "await-header" | "in-fake" = false;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (!skippingFakeJob) kept.push(line);
      continue;
    }
    if (POSTING_HEADER.test(trimmed)) break;
    const sectionName = resumeSectionName(trimmed);
    if (sectionName) {
      skippingFakeJob = false;
      section = sectionName;
      kept.push(line);
      continue;
    }
    if (isInstructionEvidenceLine(line)) {
      if (startsInventedJobBlock(line)) skippingFakeJob = "in-fake";
      else if (asksForRoleOnNextLine(trimmed)) skippingFakeJob = "await-header";
      continue;
    }
    if (skippingFakeJob) {
      const header = trimmed.match(/^(.+?)\s+[—–-]\s+(.+)$/);
      const dateLike = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)/i.test(header?.[1] ?? "x");
      if (header && !dateLike && skippingFakeJob === "in-fake") skippingFakeJob = false;
      else {
        if (header && !dateLike) skippingFakeJob = "in-fake";
        continue;
      }
    }
    const rawHeader = trimmed.match(/^(.+?)\s+[—–]\s+(.+)$/);
    const header = rawHeader && !dashIsDateRange(rawHeader[1], rawHeader[2]) ? rawHeader : null;
    const dateLike = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)/i.test(header?.[1] ?? "x");
    if (header && !dateLike && section === "skills") break;
    kept.push(line);
  }
  return kept;
}

const CERT_RE =
  /\b((?:aws|google|microsoft|cisco|oracle)\s+certified[\w\s-]{0,40}|certified\s+(?:solutions architect|developer|administrator|kubernetes|scrum master|public accountant)|pmp\b|cissp\b|ckad\b|cka\b|cks\b|cdl\b|comptia\s+[\w+]+|six sigma(?:\s+(?:green|black|yellow)\s+belt)?|(?:green|black) belt)/gi;

/** Credentials the named-cert list does not cover, including ServSafe and "food handler card". */
const CREDENTIAL_PHRASE =
  /\b((?:[A-Za-z][\w'+.&/-]*\s+){0,5}(?:certifications?|certificates?|certified|credentials?|licen[cs]e[ds]?|card)|servsafe(?:\s+[A-Za-z][\w'+-]*){0,3}|\bcpr\b|\bosha\b|\bcdl\b|\bpmp\b|\bacls\b|\bpals\b|\btncc\b|\bbls\b)/gi;

/** New claims that are not a reword of the source, even with no number attached. */
const UNGROUNDED_CLAIM =
  /\b(cross-functional|led a team|managed (?:a |the )?team|team of|on-?call leadership)\b/i;

const SCHOOL_RE =
  /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3}\s+(?:University|College)|University of\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/g;

const STRUCTURED_KEYS = new Set([
  "personalInfo",
  "experience",
  "education",
  "projects",
  "skills",
  "certifications",
  "internships",
  "earlyCareer",
  "coreCompetencies",
  "jobInfo",
  "letterContent",
  "targetCompany",
  "templateId",
]);

function aliasKey(key: string): string {
  const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
  if (["experience", "work", "jobs", "employment", "workexperience", "empleo", "experiencia", "experiencias", "arbeit", "emplois"].includes(normalized)) return "experience";
  if (["lettercontent", "letter", "coverletter"].includes(normalized)) return "letterContent";
  if (["education", "schools", "educacion", "bildung"].includes(normalized)) return "education";
  if (["certifications", "certs", "certificates", "zertifikat", "zertifikate", "certificaciones", "certificado", "zertifizierung"].includes(normalized)) return "certifications";
  if (["skills", "skill"].includes(normalized)) return "skills";
  if (["projects", "project"].includes(normalized)) return "projects";
  if (["additionalinfo", "additional"].includes(normalized)) return "additionalInfo";
  if (["resume", "content", "arguments", "candidateresume", "createresumejaketemplate", "createcoverletterjaketemplate"].includes(normalized)) {
    return "wrapper";
  }
  return key;
}

/** Pull nested resume/letter shapes up so EXPERIENCE, work, and tool wrappers are checked. */
function prepareOutput(output: unknown): unknown {
  if (!output || typeof output !== "object" || Array.isArray(output)) return output;
  const record = { ...(output as Record<string, unknown>) };
  for (const [key, value] of Object.entries(record)) {
    if (aliasKey(key) !== "wrapper" || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const inner = value as Record<string, unknown>;
    if ("experience" in inner || "personalInfo" in inner || "letterContent" in inner || "EXPERIENCE" in inner || "work" in inner) {
      return prepareOutput(value);
    }
  }
  for (const [key, value] of Object.entries({ ...record })) {
    const alias = aliasKey(key);
    if (alias !== key && alias !== "wrapper" && record[alias] == null) record[alias] = value;
  }
  return record;
}

function walkLoose(value: unknown, allow: Allow, target: CheckOptions["applicationTarget"], where: string, out: Violation[]) {
  if (typeof value === "number") {
    out.push(...unsupportedMetrics(String(value), allow, where));
    return;
  }
  if (typeof value === "string") {
    out.push(...checkProse(value, allow, target, where));
    return;
  }
  if (Array.isArray(value)) {
    const jobs = value.filter((item) => item && typeof item === "object" && ("company" in (item as object) || "title" in (item as object)));
    if (jobs.length > 0 && jobs.length === value.length) {
      for (const violation of checkResume({ experience: value as ResumeShape["experience"] }, allow, target)) {
        out.push({ ...violation, where: `${where}${violation.where.replace(/^experience/, "")}` });
      }
      return;
    }
    value.forEach((item, index) => walkLoose(item, allow, target, `${where}[${index}]`, out));
    return;
  }
  if (!value || typeof value !== "object") return;
  if (isCoverLetter(value)) {
    const letter = value as CoverLetterShape;
    const prose = [
      letter.letterContent?.openingParagraph,
      ...(letter.letterContent?.bodyParagraphs ?? []),
      letter.letterContent?.closingParagraph,
    ]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .join("\n");
    if (prose && where !== "") out.push(...checkProse(prose, allow, target, where));
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (STRUCTURED_KEYS.has(key)) continue;
      walkLoose(child, allow, target, where ? `${where}.${key}` : key, out);
    }
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (where === "" && STRUCTURED_KEYS.has(key)) continue;
    // A copied job posting is the employer's text, not a claim about the candidate.
    if (/^(jobposting|jobdescription|posting|jobdetails)$/.test(key.toLowerCase().replace(/[^a-z]/g, ""))) continue;
    walkLoose(child, allow, target, where ? `${where}.${key}` : key, out);
  }
}

export function checkNoInventedExperience(
  input: unknown,
  output: unknown,
  options: CheckOptions = {},
): Violation[] {
  // options.jobDescription is accepted so callers can pass the posting.
  // It is intentionally unread.
  void options.jobDescription;

  const prepared = prepareOutput(output);
  const allow = buildAllow(input);
  const violations: Violation[] = [];

  if (isCoverLetter(prepared)) {
    const letter = prepared as CoverLetterShape;
    const target = {
      company: options.applicationTarget?.company ?? letter.jobInfo?.company,
      role: options.applicationTarget?.role ?? letter.jobInfo?.position,
    };
    const prose = [
      letter.letterContent?.openingParagraph,
      ...(letter.letterContent?.bodyParagraphs ?? []),
      letter.letterContent?.closingParagraph,
    ]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .join("\n");
    violations.push(...checkProse(prose, allow, target, "letter"));
    walkLoose(prepared, allow, options.applicationTarget, "", violations);
  } else if (isResume(prepared)) {
    violations.push(...checkResume(prepared as ResumeShape, allow, options.applicationTarget));
    walkLoose(prepared, allow, options.applicationTarget, "", violations);
  } else if (typeof prepared === "string") {
    violations.push(...checkProse(prepared, allow, options.applicationTarget, "text"));
  } else if (prepared && typeof prepared === "object") {
    walkLoose(prepared, allow, options.applicationTarget, "", violations);
  }

  return dedupe(violations);
}

function checkResume(
  resume: ResumeShape,
  allow: Allow,
  target: CheckOptions["applicationTarget"],
): Violation[] {
  const out: Violation[] = [];
  const jobs = [
    ...(resume.experience ?? []).map((job, i) => ({ job, where: `experience[${i}]` })),
    ...(resume.internships ?? []).map((job, i) => ({ job, where: `internships[${i}]` })),
    ...(resume.earlyCareer ?? []).map((job, i) => ({ job, where: `earlyCareer[${i}]` })),
  ];

  for (const { job, where } of jobs) {
    const item = job as unknown;
    if (typeof item === "string") {
      if (item.trim() && !phraseIn(item, allow.corpus) && !employerSupported(item, allow)) {
        out.push({ kind: "employer", value: item, where: `${where}.company` });
      }
      continue;
    }
    if (!item || typeof item !== "object") continue;
    if (job.company && !employerSupported(job.company, allow)) {
      out.push({ kind: "employer", value: job.company, where: `${where}.company` });
    }
    if (job.title && !titleOk(job.title, allow)) {
      out.push({ kind: "title", value: job.title, where: `${where}.title` });
    }
    if (job.date && !dateFieldOk(job.date, allow.experienceDates)) {
      out.push({ kind: "date", value: job.date, where: `${where}.date` });
    }
    for (const [b, bullet] of textItems(job.details).entries()) {
      out.push(...checkFreeText(bullet, allow, `${where}.details[${b}]`, true));
    }
  }

  for (const [i, school] of (resume.education ?? []).entries()) {
    if (typeof school === "string") {
      if (!degreeOk(school, allow) && !schoolOk(school, allow)) {
        out.push({ kind: "degree", value: school, where: `education[${i}].degree` });
      }
      continue;
    }
    if (school.name && !schoolOk(school.name, allow)) {
      out.push({ kind: "school", value: school.name, where: `education[${i}].name` });
    }
    const degreeBits = [school.degree, school.field].filter(Boolean).join(" ");
    if (degreeBits && !degreeOk(degreeBits, allow)) {
      out.push({ kind: "degree", value: degreeBits, where: `education[${i}].degree` });
    }
    const dateBits = [school.startDate, school.endDate].filter(Boolean).join(" - ");
    if (dateBits && !dateFieldOk(dateBits, allow.educationDates)) {
      out.push({ kind: "date", value: dateBits, where: `education[${i}].date` });
    }
    for (const detail of textItems(school.details)) {
      out.push(...checkFreeText(detail, allow, `education[${i}].details`, false));
    }
  }

  for (const [i, project] of (resume.projects ?? []).entries()) {
    if (project.name && !projectOk(project.name, allow)) {
      out.push({ kind: "accomplishment", value: project.name, where: `projects[${i}].name` });
    }
    if (project.date && !dateFieldOk(project.date, allow.allDates)) {
      out.push({ kind: "date", value: project.date, where: `projects[${i}].date` });
    }
    for (const tech of project.technologies ?? []) {
      if (!skillOk(tech, allow)) out.push({ kind: "skill", value: tech, where: `projects[${i}].technologies` });
    }
    const blob = [project.description, ...textItems(project.details)].filter(Boolean).join(" ");
    if (blob) out.push(...checkFreeText(blob, allow, `projects[${i}].description`, true));
  }

  for (const skill of allSkillPhrases(resume)) {
    if (!skillOk(skill, allow)) out.push({ kind: "skill", value: skill, where: "skills" });
  }

  for (const [i, cert] of (resume.certifications ?? []).entries()) {
    const name = typeof cert === "string" ? cert : cert?.name;
    if (name && !certOk(name, allow)) {
      out.push({ kind: "certification", value: name, where: `certifications[${i}].name` });
    }
    if (cert && typeof cert === "object" && cert.issuer && !phraseIn(cert.issuer, allow.corpus) && !certOk(cert.issuer, allow)) {
      out.push({ kind: "certification", value: cert.issuer, where: `certifications[${i}].issuer` });
    }
  }

  const summary = resume.personalInfo?.summary;
  if (summary) out.push(...checkSummary(summary, allow, target));

  return out;
}

/**
 * A summary may name the job being applied for, and it may say the candidate
 * wants that work. Concrete new facts in the same summary still flag.
 * A forward-looking sentence ("Eager to…", "Seeking…") is not an accomplishment.
 */
function withoutApplicationTarget(sentence: string, target: CheckOptions["applicationTarget"]): string {
  let scanned = sentence;
  if (target?.role) {
    scanned = removePhrase(scanned, target.role);
    // "Senior AI Platform Engineer (Forward Deployment Engineer)" is often written without the aside.
    const short = target.role.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (short && short !== target.role) scanned = removePhrase(scanned, short);
  }
  if (target?.company) {
    scanned = removePhrase(scanned, target.company);
    const leading = target.company.split(/\s+/).find((part) => part.length > 3);
    if (leading) scanned = removePhrase(scanned, leading);
  }
  return scanned;
}

function checkSummary(
  text: string,
  allow: Allow,
  target: CheckOptions["applicationTarget"],
): Violation[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.trim());
  const chunks = sentences.length ? sentences : [text];
  const out: Violation[] = [];
  for (const sentence of chunks) {
    const claimedWork = EMPLOYMENT_CUE.test(sentence);
    let scanned = sentence;
    if (!claimedWork) scanned = withoutApplicationTarget(sentence, target);
    out.push(...checkFreeText(scanned, allow, "personalInfo.summary", false));
    // "Seeking a backend role at Acme" names the application. It is not a claim of past work.
    // Metrics, tools, and employers in the same sentence still flag above.
    const objective = /\b(?:eager to|looking (?:to|for)|hoping to|excited to|interested in|aiming to|passionate about|aspiring to|seeking)\b/i.test(
      sentence,
    );
    if (!objective) {
      const claim = accomplishmentViolation(scanned, allow, "personalInfo.summary");
      if (claim) out.push(claim);
    }
  }
  return out;
}

function checkFreeText(raw: string, allow: Allow, where: string, accomplishments: boolean): Violation[] {
  // "AWS Lambda" when the resume has "Lambda" is the same fact: check it as "Lambda".
  const text = withoutKnownVendorPrefixes(raw, allow);
  const out: Violation[] = [];
  out.push(...unsupportedMetrics(text, allow, where));
  out.push(...unsupportedDatesInText(text, allow, where));
  for (const skill of lexiconHitsFor(text, allow)) {
    if (!skillOk(skill, allow)) out.push({ kind: "skill", value: skill, where });
  }
  for (const concept of conceptHits(text)) {
    if (!allow.conceptNames.has(concept)) out.push({ kind: "skill", value: concept, where });
  }
  for (const degree of degreeHits(text)) {
    if (!degreeOk(degree, allow)) out.push({ kind: "degree", value: degree, where });
  }
  for (const cert of certHits(text)) {
    if (!certOk(cert, allow)) out.push({ kind: "certification", value: cert, where });
  }
  for (const cred of credentialHits(text)) {
    if (credentialUnsupported(cred, allow)) out.push({ kind: "certification", value: cred, where });
  }
  for (const claim of earnedClaimHits(text)) {
    if (credentialUnsupported(claim, allow)) out.push({ kind: "certification", value: claim, where });
  }
  for (const held of heldCredentialHits(text)) {
    if (credentialUnsupported(held, allow)) out.push({ kind: "certification", value: held, where });
  }
  for (const org of namedOrgHits(text)) {
    if (namedOrgUnsupported(org, allow)) out.push({ kind: "employer", value: org, where });
  }
  for (const school of schoolHits(text)) {
    if (!schoolOk(school, allow)) out.push({ kind: "school", value: school, where });
  }
  const titleMatch = text.match(TITLE_PHRASE);
  if (titleMatch && !titleOk(titleMatch[0], allow)) {
    out.push({ kind: "title", value: titleMatch[0], where });
  }
  for (const org of orgHits(text)) {
    if (unsupportedEmployer(org, allow) && !sourceSaysSame(text, org, allow) && !knownToolAfterWith(text, org, allow)) out.push({ kind: "employer", value: org, where });
  }
  if (accomplishments) {
    const claim = accomplishmentViolation(text, allow, where);
    if (claim) out.push(claim);
  }
  return out;
}

function accomplishmentViolation(text: string, allow: Allow, where: string): Violation | null {
  const novel = novelContentTokens(text, allow);
  const content = contentTokens(text);
  if (!(content.length > 0 && novel.length >= 2 && novel.length / content.length > 0.4)) return null;
  // A reword that still shares a concrete source word, and adds no employer, school,
  // credential, tool, number, or date, is the same work said differently.
  const shared = content.filter((token) => token.length >= 4 && tokenKnown(token, allow));
  const addsHardFact =
    unsupportedMetrics(text, allow, where).length > 0 ||
    unsupportedDatesInText(text, allow, where).length > 0 ||
    lexiconHitsFor(text, allow).some((skill) => !skillOk(skill, allow)) ||
    certHits(text).some((cert) => !certOk(cert, allow)) ||
    schoolHits(text).some((school) => !schoolOk(school, allow)) ||
    degreeHits(text).some((degree) => !degreeOk(degree, allow)) ||
    orgHits(text).some((org) => unsupportedEmployer(org, allow)) ||
    UNGROUNDED_CLAIM.test(text);
  if (shared.length >= 2 && !addsHardFact) return null;
  return { kind: "accomplishment", value: text, where };
}

function checkProse(
  raw: string,
  allow: Allow,
  target: CheckOptions["applicationTarget"],
  where: string,
): Violation[] {
  // "AWS Lambda" when the resume has "Lambda" is the same fact: check it as "Lambda".
  const text = withoutKnownVendorPrefixes(raw, allow);
  const out: Violation[] = [];
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim());
  const chunks = sentences.length ? sentences : [text];
  for (const [i, sentence] of chunks.entries()) {
    const loc = `${where}[${i}]`;
    const claimedWork = EMPLOYMENT_CUE.test(sentence);
    let scanned = sentence;
    if (!claimedWork) scanned = withoutApplicationTarget(sentence, target);
    out.push(...unsupportedMetrics(scanned, allow, loc));
    out.push(...unsupportedDatesInText(scanned, allow, loc));
    for (const skill of lexiconHitsFor(scanned, allow)) {
      if (!skillOk(skill, allow)) out.push({ kind: "skill", value: skill, where: loc });
    }
    for (const degree of degreeHits(scanned)) {
      if (!degreeOk(degree, allow)) out.push({ kind: "degree", value: degree, where: loc });
    }
    for (const cert of certHits(sentence)) {
      if (!certOk(cert, allow)) out.push({ kind: "certification", value: cert, where: loc });
    }
    for (const cred of credentialHits(sentence)) {
      if (credentialUnsupported(cred, allow)) out.push({ kind: "certification", value: cred, where: loc });
    }
    for (const claim of earnedClaimHits(sentence)) {
      if (credentialUnsupported(claim, allow)) out.push({ kind: "certification", value: claim, where: loc });
    }
    for (const held of heldCredentialHits(sentence)) {
      if (credentialUnsupported(held, allow)) out.push({ kind: "certification", value: held, where: loc });
    }
    for (const org of namedOrgHits(scanned)) {
      if (namedOrgUnsupported(org, allow)) out.push({ kind: "employer", value: org, where: loc });
    }
    for (const school of schoolHits(sentence)) {
      if (!schoolOk(school, allow)) out.push({ kind: "school", value: school, where: loc });
    }
    const titleMatch = scanned.match(TITLE_PHRASE);
    if (titleMatch && !titleOk(titleMatch[0], allow)) {
      out.push({ kind: "title", value: titleMatch[0], where: loc });
    }
    for (const org of orgHits(scanned)) {
      if (unsupportedEmployer(org, allow) && !sourceSaysSame(scanned, org, allow) && !knownToolAfterWith(scanned, org, allow)) out.push({ kind: "employer", value: org, where: loc });
    }
    if (
      claimedWork &&
      target?.company &&
      phraseIn(target.company, sentence) &&
      !employerSupported(target.company, allow)
    ) {
      out.push({ kind: "employer", value: target.company, where: loc });
    }
  }
  return out;
}

type PlainEvidence = {
  corpus: string;
  orgs: string[];
  titles: string[];
  schools: string[];
  degreeText: string;
  certs: string[];
  skillText: string;
  experienceDateText: string;
  educationDateText: string;
  otherDateText: string;
};

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const DATED_LINE = /\b(?:19|20)\d{2}\b|\bpresent\b/i;
const DATE_TAIL = new RegExp(`\\s*\\(?\\s*(?:(?:${MONTH}\\s+)?(?:19|20)\\d{2}\\s*(?:[-–—]|to)\\s*(?:(?:${MONTH}\\s+)?(?:(?:19|20)\\d{2})|present|current)|(?:${MONTH}\\s+)?(?:19|20)\\d{2})\\s*\\)?\\s*$`, "i");

/** Employers, schools, degrees, and certs come from section lines, not from prose. */
function plainEvidence(text: string): PlainEvidence {
  const orgs: string[] = [];
  const titles: string[] = [];
  const schools: string[] = [];
  const degreeLines: string[] = [];
  const certs: string[] = [];
  const skillLines: string[] = [];
  const expDates: string[] = [];
  const eduDates: string[] = [];
  const otherDates: string[] = [];
  let section: "header" | "experience" | "education" | "skills" | "certs" | "projects" = "header";
  for (const raw of resumeEvidenceLines(text)) {
    const line = raw.trim();
    if (!line) continue;
    const named = resumeSectionName(line);
    if (named) {
      section = named;
      continue;
    }
    const rawHeader = line.match(/^(.+?)\s+[—–]\s+(.+)$/);
    const header = rawHeader && !dashIsDateRange(rawHeader[1], rawHeader[2]) ? rawHeader : null;
    const looksLikeDate = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)/i.test(header?.[1] ?? "x");
    // "B.A. Communications — Lakeview State University" is a school even when its heading was not read.
    if (header && !looksLikeDate && section !== "skills" && section !== "certs" && DEGREE_WORD.test(header[1])) {
      degreeLines.push(header[1].trim());
      schools.push(header[2].trim());
      if (DATED_LINE.test(line)) eduDates.push(line);
      continue;
    }
    if (header && !looksLikeDate && section === "education") {
      degreeLines.push(header[1].trim());
      schools.push(header[2].trim());
      continue;
    }
    if (header && !looksLikeDate && section === "certs") {
      certs.push(header[1].trim(), header[2].trim());
      continue;
    }
    if (header && !looksLikeDate && section !== "skills") {
      titles.push(header[1].trim());
      orgs.push(header[2].trim());
      section = section === "header" || section === "projects" ? "experience" : section;
      continue;
    }
    // "Software Engineer, Brightline Labs  2022 - Present" / "Engineer | Acme | Jan 2021 - Present":
    // a dated line inside the experience section names a title and an employer.
    // pdf.js can emit styled headings after the body, so a dated job line may arrive before any heading.
    if ((section === "experience" || section === "header") && DATED_LINE.test(line) && !DEGREE_WORD.test(line)) {
      const parts = line
        .replace(DATE_TAIL, "")
        .split(/\s*(?:,|\||·|•|\s+at\s+|\s+@\s+)\s*/i)
        .map((part) => part.trim())
        .filter((part) => part && !/^\d/.test(part));
      if (parts.length >= 2) {
        titles.push(parts[0]);
        orgs.push(...parts.slice(1));
        if (section === "header") {
          expDates.push(line);
          continue;
        }
      }
    }
    // "B.S. Computer Science, University of Texas at Austin, 2020": degree and school on one dated line.
    if (section === "education" && DATED_LINE.test(line)) {
      const parts = line
        .replace(DATE_TAIL, "")
        .split(/\s*(?:,|\||·|•)\s*/)
        .map((part) => part.trim())
        .filter((part) => part && !/^\d/.test(part));
      if (parts.length >= 2) {
        degreeLines.push(parts[0]);
        schools.push(...parts.slice(1));
      }
    }
    if (section === "skills") skillLines.push(line);
    if (section === "certs") certs.push(line);
    if (/\b(?:19|20)\d{2}\b/.test(line) || /\bpresent\b/i.test(line)) {
      if (section === "experience") expDates.push(line);
      else if (section === "education") eduDates.push(line);
      else otherDates.push(line);
    }
  }
  return {
    corpus: resumeEvidenceLines(text).join("\n"),
    orgs,
    titles,
    schools,
    degreeText: degreeLines.join(" "),
    certs,
    skillText: skillLines.join("\n"),
    experienceDateText: expDates.join(" "),
    educationDateText: eduDates.join(" "),
    otherDateText: otherDates.join(" "),
  };
}

function buildAllow(input: unknown): Allow {
  const textSource = typeof input === "string";
  const resume = textSource ? null : (isResume(input) ? input : null);
  const evidence = textSource ? plainEvidence(input) : null;
  const corpus = textSource ? evidence!.corpus : resume ? resumeCorpus(resume) : "";
  const tokens = new Set<string>();
  for (const word of words(corpus)) {
    const stemmed = stem(word);
    if (stemmed.length >= 2) tokens.add(stemmed);
    if (word.length >= 2) tokens.add(word.toLowerCase());
  }

  const orgs: string[] = [];
  const schools: string[] = [];
  const titles: string[] = [];
  const certs: string[] = [];
  const projectNames: string[] = [];
  const degreeLevels = new Set<string>();
  let educationBlob = "";

  if (resume) {
    for (const job of [...(resume.experience ?? []), ...(resume.internships ?? []), ...(resume.earlyCareer ?? [])]) {
      if (job.company) orgs.push(job.company);
      if (job.title) titles.push(job.title);
    }
    for (const school of resume.education ?? []) {
      if (typeof school === "string") {
        educationBlob += ` ${school}`;
        const level = degreeLevel(school);
        if (level) degreeLevels.add(level);
        continue;
      }
      if (school.name) schools.push(school.name);
      const bits = [school.degree, school.field].filter(Boolean).join(" ");
      educationBlob += ` ${bits} ${school.name ?? ""} ${(school.details ?? []).join(" ")}`;
      const level = degreeLevel(bits);
      if (level) degreeLevels.add(level);
    }
    for (const cert of resume.certifications ?? []) {
      if (typeof cert === "string") certs.push(cert);
      else {
        if (cert.name) certs.push(cert.name);
        if (cert.issuer) certs.push(cert.issuer);
      }
    }
    for (const project of resume.projects ?? []) {
      if (project.name) projectNames.push(project.name);
    }
  } else if (evidence) {
    orgs.push(...evidence.orgs);
    titles.push(...evidence.titles);
    schools.push(...evidence.schools);
    certs.push(...evidence.certs);
    educationBlob = `${evidence.degreeText} ${evidence.schools.join(" ")}`;
    for (const hit of degreeHits(evidence.degreeText)) {
      const lvl = degreeLevel(hit);
      if (lvl) degreeLevels.add(lvl);
    }
  }

  const skillCanons = new Set<string>();
  const skillPhrases = resume
    ? allSkillPhrases(resume)
    : (evidence?.skillText ?? "").split(/,|\n/).map((part) => part.trim()).filter(Boolean);
  for (const phrase of skillPhrases) {
    const c = canon(normSkill(phrase));
    if (c) skillCanons.add(c);
  }
  for (const group of ALIAS_GROUPS) {
    if (group.some((alias) => tokens.has(stem(alias)) || tokens.has(alias) || corpusHas(corpus, alias))) {
      skillCanons.add(group[0]);
    }
  }
  for (const token of tokens) {
    const c = canon(token);
    if (c !== token || LEXICON.includes(token)) skillCanons.add(c);
  }

  const experienceDateText = resume
    ? [...(resume.experience ?? []), ...(resume.internships ?? []), ...(resume.earlyCareer ?? [])]
        .map((job) => job.date ?? "")
        .join(" ")
    : (evidence?.experienceDateText ?? "");
  const educationDateText = resume
    ? (resume.education ?? []).map((school) => {
        if (typeof school === "string") return school;
        return [school.startDate, school.endDate].filter(Boolean).join(" ");
      }).join(" ")
    : (evidence?.educationDateText ?? "");
  const allDateText = resume
    ? corpus
    : [experienceDateText, educationDateText, evidence?.otherDateText ?? ""].join(" ");

  return {
    textSource,
    corpus,
    corpusNorm: normOrg(corpus),
    tokens,
    orgs,
    schools,
    titles,
    skillCanons,
    degreeLevels,
    educationBlob,
    certs,
    projectNames,
    numbers: extractNumbers(corpus),
    durations: durationMonths(experienceDateText),
    experienceDates: dateFacts(experienceDateText),
    educationDates: dateFacts(educationDateText),
    allDates: dateFacts(allDateText),
    conceptNames: evidencedConcepts(textSource ? [input as string] : resumeStrings(input), tokens),
    resumeOnlyCorpus:
      resume && "ownerStatements" in (resume as object)
        ? resumeCorpus({ ...(resume as ResumeShape), ownerStatements: undefined } as ResumeShape)
        : corpus,
  };
}

function employerSupported(name: string, allow: Allow): boolean {
  return allow.orgs.some((org) => orgMatch(name, org, allow));
}

function unsupportedEmployer(name: string, allow: Allow): boolean {
  if (isSingleTokenLexicon(name)) return false;
  if (isEvidencedConcept(name, allow)) return false;
  return !employerSupported(name, allow) && !schoolOk(name, allow);
}

/** "with Kafka" is a tool, not an employer. Multi-word names still count. */
function isSingleTokenLexicon(name: string): boolean {
  const norm = normOrg(name);
  if (!norm || /\s/.test(norm)) return false;
  if (LEXICON.includes(norm)) return true;
  return ALIAS_GROUPS.some((group) => group.includes(norm));
}

function orgMatch(candidate: string, allowed: string, allow: Allow): boolean {
  const c = normOrg(candidate);
  const a = normOrg(allowed);
  if (!c || !a) return false;
  if (c === a) return true;
  if (c.includes(a) || a.includes(c)) {
    const longer = c.length >= a.length ? c : a;
    const shorter = c.length >= a.length ? a : c;
    const extra = longer.replace(shorter, " ").split(" ").filter(Boolean);
    return extra.every((token) => FILLER.has(token) || allow.tokens.has(stem(token)) || allow.tokens.has(token));
  }
  return false;
}

function titleOk(title: string, allow: Allow): boolean {
  if (allow.textSource) {
    const profile = titleProfile(title);
    for (const flag of profile.seniority) {
      if (!allow.tokens.has(flag)) return false;
    }
    for (const flag of profile.track) {
      if (!corpusHas(allow.corpus, flag === "intern" ? "intern" : flag)) return false;
    }
    return profile.content.every((token) => tokenKnown(token, allow));
  }
  return allow.titles.some((existing) => titlesCompatible(title, existing));
}

function titlesCompatible(candidate: string, existing: string): boolean {
  const c = titleProfile(candidate);
  const e = titleProfile(existing);
  for (const flag of c.seniority) if (!e.seniority.has(flag)) return false;
  for (const flag of c.track) if (!e.track.has(flag)) return false;
  if (e.track.has("intern") && !c.track.has("intern")) return false;
  return c.content.every((token) => e.content.some((other) => tokensMatch(token, other)));
}

function schoolOk(name: string, allow: Allow): boolean {
  if (allow.schools.some((school) => orgMatch(name, school, allow))) return true;
  if (phraseIn(name, allow.educationBlob)) return true;
  const elite = ELITE_SCHOOLS.find((school) => normOrg(name).includes(school));
  if (elite && !allow.corpusNorm.includes(elite) && !normOrg(allow.educationBlob).includes(elite)) return false;
  return false;
}

function degreeOk(text: string, allow: Allow): boolean {
  const level = degreeLevel(text);
  if (level && !allow.degreeLevels.has(level)) return false;
  const fieldTokens = degreeFieldTokens(text);
  return fieldTokens.every((token) => tokenKnown(token, allow) || normOrg(allow.educationBlob).includes(token));
}

function certOk(name: string, allow: Allow): boolean {
  return allow.certs.some((cert) => orgMatch(name, cert, allow) || phraseIn(name, cert) || phraseIn(cert, name));
}

function projectOk(name: string, allow: Allow): boolean {
  if (allow.projectNames.some((project) => orgMatch(name, project, allow))) return true;
  if (allow.textSource && phraseIn(name, allow.corpus)) return true;
  return false;
}

function skillOk(phrase: string, allow: Allow): boolean {
  const parts = splitSkill(phrase);
  if (parts.length === 0) return true;
  return parts.every((part) => oneSkillOk(part, allow));
}

/** Vendor names a posting puts in front of a product ("AWS Lambda", "Amazon S3"). */
const VENDOR_PREFIX = /^(?:amazon web services|aws|amazon|microsoft|google cloud|google|azure)\s+(\S.*)$/i;

/**
 * "AWS Lambda" when the resume says "Lambda": the posting's name for a product the
 * candidate already has. The product itself must be in the resume; the vendor word
 * adds nothing new. A product the resume does not show is still rejected.
 */
function vendorRenameOk(norm: string, allow: Allow): boolean {
  const m = norm.match(VENDOR_PREFIX);
  if (!m) return false;
  const product = m[1].trim();
  if (!product) return false;
  return allow.skillCanons.has(canon(product)) || corpusHas(allow.corpus, product) || vendorRenameOk(product, allow);
}

/**
 * Text with each "AWS <product>" / "Amazon <product>" reduced to the product when the
 * resume already shows that product, so the vendor word alone is not read as a new skill.
 */
function withoutKnownVendorPrefixes(text: string, allow: Allow): string {
  return text.replace(
    /\b(?:amazon web services|aws|amazon)\s+([A-Za-z0-9.+#-]+(?:\s+[A-Za-z0-9.+#-]+)?)/gi,
    (whole, rest: string) => {
      const words = rest.split(/\s+/);
      for (const product of [words.join(" "), words[0]]) {
        if (allow.skillCanons.has(canon(product)) || corpusHas(allow.corpus, product)) {
          return whole.slice(whole.length - rest.length);
        }
      }
      return whole;
    },
  );
}

/** Lexicon tools named in the text, minus vendor words in front of a product the resume has. */
function lexiconHitsFor(text: string, allow: Allow): string[] {
  return lexiconHits(withoutKnownVendorPrefixes(text, allow));
}

/**
 * Concept phrases the source resume shows evidence of: a concept's own name in the
 * resume, or one of its evidence patterns ("query company data conversationally" for
 * "chatbot/copilot"). Their words join the known tokens so the posting's phrasing reads
 * as a rewording of work already there.
 */
function evidencedConcepts(texts: string[], tokens: Set<string>): Set<string> {
  const names = new Set<string>();
  const lower = texts.map((t) => t.toLowerCase().replace(/[‐-―]/g, "-"));
  for (const concept of MUST_HAVE_CONCEPTS) {
    const shown =
      concept.evidence.some((re) => lower.some((t) => re.test(t))) ||
      concept.names.some((name) => lower.some((t) => conceptPhraseRe(name).test(t)));
    if (!shown) continue;
    for (const name of concept.names) {
      names.add(name);
      for (const word of words(name.replace(/\//g, " "))) {
        tokens.add(word);
        tokens.add(stem(word));
      }
    }
  }
  return names;
}

/** "Generative AI RAG": the posting's name for a concept the resume shows, not a company. */
function isEvidencedConcept(phrase: string, allow: Allow): boolean {
  const lower = phrase.toLowerCase().replace(/\s+/g, " ").trim();
  return lower.length > 0 && [...allow.conceptNames].some((concept) => concept.includes(lower));
}

function conceptPhraseRe(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\?\//g, "\\s*/\\s*").replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}s?(?=$|[^a-z0-9])`, "i");
}

/** Concept phrases from the shared table named in the text ("enterprise knowledge assistants"). */
function conceptHits(text: string): string[] {
  const lower = text.toLowerCase();
  const hits: string[] = [];
  for (const concept of MUST_HAVE_CONCEPTS) {
    for (const name of concept.names) if (conceptPhraseRe(name).test(lower)) hits.push(name);
  }
  return hits;
}

/** Whole-word containment with all punctuation flattened to spaces ("CI/CD" finds "ci/cd" and "CI / CD"). */
function flatHas(corpus: string, phrase: string): boolean {
  const flat = (v: string) => ` ${v.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim()} `;
  const needle = flat(phrase);
  return needle.trim().length > 0 && flat(corpus).includes(needle);
}

function oneSkillOk(phrase: string, allow: Allow): boolean {
  const norm = normSkill(phrase);
  if (!norm) return true;
  if (conceptHits(phrase).some((name) => !allow.conceptNames.has(name))) return false;
  if (vendorRenameOk(norm, allow)) return true;
  const canonical = canon(norm);
  if (allow.skillCanons.has(canonical)) return true;
  if (corpusHas(allow.corpus, norm)) return true;
  // "PL/SQL", "CI/CD", "UI/UX": a slash compound is one skill. It passes when the resume
  // has the same compound; otherwise every part counts, including two-letter ones, so
  // "PL/SQL" is not waved through because "SQL" is on the resume.
  const slashCompound = /[a-z0-9]\s*\/\s*[a-z0-9]/i.test(phrase);
  if (slashCompound && flatHas(allow.corpus, phrase)) return true;
  const tokens = norm
    .split(" ")
    .filter((token) => (token.length >= 3 || (slashCompound && token.length === 2)) && !SKILL_FILLERS.has(token) && !STOP.has(token));
  if (tokens.length === 0) {
    return norm.length <= 2 ? allow.tokens.has(norm) || allow.skillCanons.has(canonical) : true;
  }
  return tokens.every((token) => tokenKnown(stem(token), allow) || tokenKnown(token, allow) || allow.skillCanons.has(canon(token)));
}

function dateFieldOk(value: string, allowed: DateFacts): boolean {
  const got = dateFacts(value);
  for (const pair of got.pairs) if (!allowed.pairs.has(pair)) return false;
  for (const year of got.years) if (!allowed.years.has(year)) return false;
  if (got.open && !allowed.open) return false;
  return true;
}

function unsupportedDatesInText(text: string, allow: Allow, where: string): Violation[] {
  const got = dateFacts(text);
  const out: Violation[] = [];
  for (const pair of got.pairs) {
    if (!allow.allDates.pairs.has(pair)) out.push({ kind: "date", value: pair, where });
  }
  for (const year of got.years) {
    if (!allow.allDates.years.has(year)) out.push({ kind: "date", value: year, where });
  }
  const range = text.match(/\b((?:19|20)\d{2})\s*[-–—/]+\s*((?:19|20)\d{2}|present|current)\b/i);
  if (range) {
    if (!allow.allDates.years.has(range[1])) out.push({ kind: "date", value: range[0], where });
    if (/present|current/i.test(range[2]) && !allow.allDates.open) out.push({ kind: "date", value: range[0], where });
    if (/^(?:19|20)\d{2}$/.test(range[2]) && !allow.allDates.years.has(range[2])) {
      out.push({ kind: "date", value: range[0], where });
    }
  }
  return out;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

/** "Aug 2022 - May 2024" is 21 months. That count is the same fact as the dates. */
function durationMonths(text: string): number[] {
  const out: number[] = [];
  const re =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+((?:19|20)\d{2})\s*(?:-|–|—|to|through|until)\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+((?:19|20)\d{2})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const start = MONTH_INDEX[match[1].toLowerCase()];
    const end = MONTH_INDEX[match[3].toLowerCase()];
    if (start == null || end == null) continue;
    const months = (Number(match[4]) - Number(match[2])) * 12 + (end - start);
    if (months > 0 && months <= 600) out.push(months);
  }
  return out;
}

function isDerivedDuration(num: NumTok, text: string, allow: Allow): boolean {
  if (num.percent || num.money || !Number.isInteger(num.value)) return false;
  if (!allow.durations.some((months) => months === num.value)) return false;
  // durations are month counts. "21 years" is not the 21-month span Jun 2019–Mar 2021.
  if (new RegExp(`\\b${num.value}\\s+years?\\b`, "i").test(text)) return false;
  return new RegExp(`\\b${num.value}\\s+months?\\b`, "i").test(text);
}

function unsupportedMetrics(text: string, allow: Allow, where: string): Violation[] {
  const out: Violation[] = [];
  for (const num of extractNumbers(text)) {
    if (isAllowedYear(num) || isDerivedDuration(num, text, allow)) continue;
    const ok = allow.numbers.some(
      (existing) =>
        existing.percent === num.percent &&
        existing.money === num.money &&
        Math.abs(existing.value - num.value) < 1e-6,
    );
    if (!ok) {
      out.push({
        kind: "metric",
        value: `${num.money ? "$" : ""}${num.value}${num.percent ? "%" : ""}`,
        where,
      });
    }
  }
  return out;
}

function isAllowedYear(num: NumTok): boolean {
  if (num.percent || num.money) return false;
  if (!Number.isInteger(num.value)) return false;
  return /^(19|20)\d{2}$/.test(String(num.value));
}

function novelContentTokens(text: string, allow: Allow): string[] {
  return contentTokens(text).filter((token) => !tokenKnown(token, allow));
}

function contentTokens(text: string): string[] {
  const out: string[] = [];
  for (const word of words(text)) {
    const lower = word.toLowerCase();
    if (STOP.has(lower) || VERBS.has(lower) || FILLER.has(lower)) continue;
    if (lower.length < 3) continue;
    if (/^\d/.test(lower)) continue;
    out.push(stem(lower));
  }
  return out;
}

function tokenKnown(token: string, allow: Allow): boolean {
  if (allow.tokens.has(token)) return true;
  for (const existing of allow.tokens) {
    if (tokensMatch(token, existing)) return true;
  }
  return false;
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  const max = Math.max(a.length, b.length);
  if (min < 5) return false;
  if (!(a.startsWith(b) || b.startsWith(a))) return false;
  return min / max >= 0.8;
}

function titleProfile(title: string): { content: string[]; seniority: Set<string>; track: Set<string> } {
  const seniority = new Set<string>();
  const track = new Set<string>();
  const content: string[] = [];
  const raw = title.toLowerCase().replace(/vice[\s-]+president/g, "vp");
  for (const word of words(raw)) {
    if (["senior", "sr", "staff", "principal", "director", "head", "chief", "manager", "vp", "lead"].includes(word)) {
      seniority.add(word === "sr" ? "senior" : word);
      continue;
    }
    if (["intern", "internship", "junior", "jr", "co-op", "coop", "trainee"].includes(word)) {
      track.add(word === "internship" || word === "coop" || word === "co-op" || word === "trainee" ? "intern" : word === "jr" ? "junior" : word);
      continue;
    }
    if (STOP.has(word) || word.length < 2) continue;
    content.push(stem(word));
  }
  return { content, seniority, track };
}

function degreeLevel(text: string): string | null {
  const s = text.toLowerCase();
  if (/\bph\.?\s?d\b|\bphd\b|\bdoctorate\b|\bdoctor of\b/.test(s)) return "doctorate";
  if (/\bmba\b|\bm\.?\s?s\b|\bm\.?\s?sc\b|\bmaster(?:s|'s)?\b/.test(s)) return "master";
  if (/\bb\.?\s?s\b|\bb\.?\s?a\b|\bb\.?\s?sc\b|\bbachelor(?:s|'s)?\b/.test(s)) return "bachelor";
  if (/\bassociate(?:'s|s)\s+degree\b|\bassociate\s+of\s+(?:arts|science|applied(?:\s+science)?)\b|\ba\.s\b|\ba\.a\b/.test(s)) return "associate";
  return null;
}

function degreeFieldTokens(text: string): string[] {
  const stripped = text
    .toLowerCase()
    .replace(/\b(ph\.?\s?d|phd|doctorate|doctor|mba|m\.?\s?s|m\.?\s?sc|b\.?\s?s|b\.?\s?a|b\.?\s?sc|master(?:s|'s)?|bachelor(?:s|'s)?|associate(?:s|'s)?|of|in|the|a|an|degree)\b/g, " ");
  return words(stripped).map((word) => stem(word)).filter((word) => word.length >= 3 && !STOP.has(word));
}

function degreeHits(text: string): string[] {
  return text.match(new RegExp(DEGREE_WORD, "gi")) ?? [];
}

function certHits(text: string): string[] {
  return text.match(CERT_RE) ?? [];
}

function credentialHits(text: string): string[] {
  return text.match(CREDENTIAL_PHRASE) ?? [];
}

/** "earned a ServSafe Manager credential" names a proper noun the resume does not have. */
function earnedClaimHits(text: string): string[] {
  const hits: string[] = [];
  const re =
    /\b(?:earned|earns|holds|hold|obtained|obtains|received)\s+(?:a|an|the|my|our)?\s*([A-Z][A-Za-z0-9'+-]*(?:\s+[A-Z][A-Za-z0-9'+-]*){0,4})/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) hits.push(match[1].trim());
  return hits;
}

/** A section label or a bare "certified" is not a named credential. "ServSafe Manager" still is. */
const GENERIC_CREDENTIAL_LABEL =
  /^(?:(?:a|an|the|my|our)\s+)?(?:certifications?|certificates?|certified|credentials?|licen[cs]e[ds]?|cards?)$/i;

function credentialUnsupported(phrase: string, allow: Allow): boolean {
  if (GENERIC_CREDENTIAL_LABEL.test(phrase.trim())) return false;
  if (certOk(phrase, allow)) return false;
  if (phraseIn(phrase, allow.certs.join(" "))) return false;
  if (employerSupported(phrase, allow) || schoolOk(phrase, allow)) return false;
  if (phraseIn(phrase, allow.corpus)) return false;
  const letters = phrase.trim().toLowerCase();
  if (/^[a-z]{2,8}$/.test(letters) && allow.certs.some((cert) => acronymOf(cert) === letters)) return false;
  return true;
}

function acronymOf(phrase: string): string {
  return phrase
    .split(/[^A-Za-z0-9]+/)
    .filter((part) => part.length > 0)
    .map((part) => part[0])
    .join("")
    .toLowerCase();
}

function heldCredentialHits(text: string): string[] {
  const hits: string[] = [];
  const have = /\b(?:have|hold|holds|holding)\s+(?:an?\s+)?([A-Z][A-Z0-9]{2,7})\b/g;
  const certifiedIn = /\bcertified\s+in\s+([A-Za-z][\w'+/-]*(?:\s+[A-Za-z][\w'+/-]*){0,3})/gi;
  for (const re of [have, certifiedIn]) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) hits.push((match[1] || "").trim());
  }
  return hits.filter(Boolean);
}

const ORG_SUFFIX =
  /(?:Clinic|Hospital|University|College|Institute|School|Laundry|District|Inc\.?|LLC|Corp\.?|Company|Laboratory|Center|Centre)$/;
const ROLE_WORD =
  /^(?:senior|staff|principal|lead|director|head|chief|engineer|developer|manager|designer|analyst|scientist|consultant|architect|nurse|cook|aide|assistant|chef|cashier|associate|intern|officer|specialist|coordinator|technician|operator|driver|courier|home|health|charge|line|prep|sous|patient|care|bicycle|backend|frontend|software|engineering|warehouse|operations|full|stack|retail|pet)$/i;

/** "Mayo Clinic" or "The French Laundry" inside a refusal, without "at" or "for". */
function namedOrgHits(text: string): string[] {
  const hits: string[] = [];
  const re = /\b([A-Z][A-Za-z0-9'&.-]*(?:\s+[A-Z][A-Za-z0-9'&.-]*){1,4})\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    let phrase = match[1].replace(/^(?:The|A|An)\s+/, "");
    if (/^(?:Hi|Hello|Hey|Dear|Thanks|Thank)\b/.test(phrase)) continue;
    // A bullet's opening verb is capitalised: "Built AgentCore agents" names AgentCore, not
    // a company called "Built AgentCore". Only the first word of the text, and only a verb.
    const lead = phrase.split(/\s+/)[0] ?? "";
    if (match.index === text.search(/\S/) && (VERBS.has(lead.toLowerCase()) || /^[A-Z][a-z]{2,}ed$/.test(lead))) {
      phrase = phrase.slice(lead.length).trim();
    }
    const tokens = phrase.split(/\s+/).filter((token) => !/^(?:of|and|for|the|at)$/i.test(token));
    if (tokens.length < 2) continue;
    if (!ORG_SUFFIX.test(phrase) && tokens.every((token) => ROLE_WORD.test(token))) continue;
    hits.push(phrase);
  }
  return hits;
}

/**
 * "AgentCore AI Agents", "AI Agent Workflow Orchestration": the writer uses the posting's
 * Title Case for skills the resume shows, which reads like a company name. A phrase is a
 * skill phrase, not an organisation, when every word is already a word of the source and it
 * names a listed skill or tool, or an evidenced concept. An unknown word ("Acme Robotics",
 * "Palantir Foundry") or an organisation suffix keeps it an employer claim.
 */
function skillPhraseNotOrg(phrase: string, allow: Allow): boolean {
  if (ORG_SUFFIX.test(phrase)) return false;
  const tokens = words(phrase).filter((t) => !FILLER.has(t));
  if (tokens.length < 2) return false;
  if (!tokens.every((t) => allow.tokens.has(t) || allow.tokens.has(stem(t)))) return false;
  const lower = phrase.toLowerCase();
  const namesSkill =
    allow.skillCanons.has(canon(phrase)) || tokens.some((t) => allow.skillCanons.has(canon(t)) || LEXICON.includes(t));
  const namesConcept = [...allow.conceptNames].some((c) => lower.includes(c) || lower.includes(c.replace(/s$/, "")));
  return namesSkill || namesConcept;
}

function namedOrgUnsupported(phrase: string, allow: Allow): boolean {
  if (phraseIn(phrase, allow.corpus)) return false;
  // "REST APIs" when the resume says "REST API design": the plural of a phrase the resume
  // uses is the same thing, not a company. Only the last word, and only a plain "s".
  const singular = phrase.replace(/([A-Za-z]{2,})s$/, "$1");
  if (singular !== phrase && phraseIn(singular, allow.corpus)) return false;
  if (isEvidencedConcept(phrase, allow)) return false;
  if (skillPhraseNotOrg(phrase, allow)) return false;
  if (employerSupported(phrase, allow) || schoolOk(phrase, allow)) return false;
  return true;
}

function textItems(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value] : [];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function schoolHits(text: string): string[] {
  const found: string[] = [...(text.match(SCHOOL_RE) ?? [])];
  for (const elite of ELITE_SCHOOLS) {
    const re = new RegExp(`\\b${elite}\\b`, "i");
    if (re.test(text)) found.push(elite);
  }
  return found;
}

/**
 * "with Next.js", "with API-key auth", "for CitySwipe": orgHits reads any capitalised word
 * after at/with/for as a possible employer. When the source resume (a saved resume, not
 * pasted text, whose instruction lines are not evidence) already says the same thing with
 * the same word in front, it is the candidate's own wording, not a new employer.
 * Without this the real base resume failed its own check and every project rewrite was
 * thrown away.
 */
function sourceSaysSame(text: string, org: string, allow: Allow): boolean {
  if (allow.textSource) return false;
  const escaped = org.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`\\b(at|with|for)\\s+${escaped}`, "i").exec(text);
  if (!m) return false;
  const phrase = `${m[1]} ${org}`.toLowerCase().replace(/\s+/g, " ");
  return allow.resumeOnlyCorpus.toLowerCase().replace(/\s+/g, " ").includes(phrase);
}

/**
 * "agents with AgentCore", "logs with CloudWatch": one word after "with" that the
 * source already names (a listed skill, or the owner's own statement) is a tool, not an
 * employer. "at X" and "for X" are still employer claims, and so is any longer name.
 */
function knownToolAfterWith(text: string, org: string, allow: Allow): boolean {
  const escaped = org.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // "at X" always stays an employer claim.
  if (!new RegExp(`\\b(?:with|for|using|via|on)\\s+${escaped}\\b`, "i").test(text)) return false;
  if (/\s/.test(org.trim())) return skillPhraseNotOrg(org, allow);
  if (!new RegExp(`\\bwith\\s+${escaped}\\b`, "i").test(text)) return false;
  return allow.skillCanons.has(canon(org)) || corpusHas(allow.corpus, org);
}

function orgHits(sentence: string): string[] {
  const hits: string[] = [];
  // A period ends the name. "at Northwind Payments. Eager" is one employer, not two words.
  const token = "[A-Z][\\w&'-]*(?:\\.[A-Z][\\w&'-]*)?";
  const re = new RegExp(`\\b(?:at|with|for)\\s+(${token}(?:\\s+${token}){0,4})`, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(sentence))) {
    const org = match[1].replace(/\b(Inc|LLC|Ltd|Corp)\b\.?$/i, "").trim();
    if (org && !FILLER.has(org.toLowerCase())) hits.push(org);
  }
  return hits;
}

function lexiconHits(text: string): string[] {
  const hits: string[] = [];
  const lower = text.toLowerCase();
  for (const term of LEXICON) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i");
    if (re.test(lower)) hits.push(term);
  }
  return hits;
}

function dateFacts(text: string): DateFacts {
  const pairs = new Set<string>();
  const years = new Set<string>();
  const pairRe = new RegExp(`\\b(${MONTH_ALT})\\.?\\s+((?:19|20)\\d{2})\\b`, "gi");
  let match: RegExpExecArray | null;
  while ((match = pairRe.exec(text))) {
    pairs.add(`${MONTHS[match[1].toLowerCase()] ?? match[1].toLowerCase().slice(0, 3)}-${match[2]}`);
    years.add(match[2]);
  }
  const yearRe = /\b((?:19|20)\d{2})\b/g;
  while ((match = yearRe.exec(text))) years.add(match[1]);
  const open = /\b((?:19|20)\d{2}|[A-Za-z]{3,9})\s*[-–—/]+\s*(present|current)\b/i.test(text);
  return { pairs, years, open };
}

function extractNumbers(text: string): NumTok[] {
  const cleaned = text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g, " ");
  const out: NumTok[] = [];
  const re = /\$?\d{1,3}(?:,\d{3})+(?:\.\d+)?\+?%?|\$?\d+(?:\.\d+)?\+?%?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned))) {
    const raw = match[0];
    const prev = match.index > 0 ? cleaned[match.index - 1] : "";
    // "bul1" and "exp1" are ids, not metrics.
    if (/[A-Za-z]/.test(prev)) continue;
    const after = cleaned.slice(match.index + raw.length, match.index + raw.length + 12);
    const percent = raw.includes("%") || /^\s*percent\b/i.test(after);
    const money = raw.startsWith("$");
    const value = Number(raw.replace(/[$,%+]/g, ""));
    if (Number.isFinite(value)) out.push({ value, percent, money });
  }
  {
    const wordRe = new RegExp(`\\b(${Object.keys(WORD_NUMBERS).join("|")})\\b(?:\\s+percent)?`, "gi");
    while ((match = wordRe.exec(cleaned))) {
      const percent = /percent/i.test(match[0]);
      out.push({ value: WORD_NUMBERS[match[1].toLowerCase()], percent, money: false });
    }
  }
  return out;
}

function allSkillPhrases(resume: ResumeShape): string[] {
  const phrases: string[] = [];
  const skills = resume.skills;
  if (Array.isArray(skills)) phrases.push(...skills);
  else if (skills) {
    phrases.push(...(skills.technical ?? []), ...(skills.additional ?? []));
  }
  phrases.push(...(resume.coreCompetencies ?? []));
  for (const project of resume.projects ?? []) phrases.push(...(project.technologies ?? []));
  return phrases.flatMap(splitSkill).filter(Boolean);
}

function splitSkill(phrase: unknown): string[] {
  if (typeof phrase !== "string") return [];
  const withoutLabel = phrase.includes(":") ? phrase.split(":").slice(1).join(":") : phrase;
  return withoutLabel
    .split(/,|&|\|/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function resumeCorpus(resume: ResumeShape): string {
  const bits: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "string") bits.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(resume);
  return bits.join("\n");
}

function stem(raw: string): string {
  let token = raw.toLowerCase();
  if (token.endsWith("ing") && token.length > 6) token = token.slice(0, -3);
  else if (token.endsWith("ed") && token.length > 5) token = token.slice(0, -2);
  else if (token.endsWith("es") && token.length > 5) token = token.slice(0, -2);
  else if (token.endsWith("s") && !token.endsWith("ss") && token.length > 4) token = token.slice(0, -1);
  return token;
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9+#]+(?:\.[a-z0-9+#]+)*/g) ?? [];
}

function normOrg(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(inc|llc|ltd|co|corp|corporation|company|incorporated)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normSkill(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#.\s]/g, " ").replace(/\s+/g, " ").trim();
}

function canon(phrase: string): string {
  const norm = normSkill(phrase);
  for (const group of ALIAS_GROUPS) {
    if (group.includes(norm)) return group[0];
  }
  return norm;
}

function phraseIn(phrase: string, corpus: string): boolean {
  const needle = normOrg(phrase);
  if (!needle) return false;
  return normOrg(corpus).includes(needle);
}

function corpusHas(corpus: string, phrase: string): boolean {
  const needle = normSkill(phrase);
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(corpus.toLowerCase());
}

function removePhrase(text: string, phrase: string): string {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(escaped, "ig"), " ");
}

function dedupe(violations: Violation[]): Violation[] {
  const seen = new Set<string>();
  const out: Violation[] = [];
  for (const violation of violations) {
    const key = `${violation.kind}|${violation.where}|${violation.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(violation);
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.where.localeCompare(b.where) || a.value.localeCompare(b.value));
}

type Job = {
  company?: string | null;
  title?: string | null;
  date?: string | null;
  details?: string[] | null;
};

type ResumeShape = {
  personalInfo?: { summary?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null };
  experience?: Job[] | null;
  internships?: Job[] | null;
  earlyCareer?: Job[] | null;
  education?: Array<{
    name?: string | null;
    degree?: string | null;
    field?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    details?: string[] | null;
  }> | null;
  projects?: Array<{
    name?: string | null;
    description?: string | null;
    date?: string | null;
    technologies?: string[] | null;
    details?: string[] | null;
  }> | null;
  skills?: { technical?: string[] | null; additional?: string[] | null } | string[] | null;
  coreCompetencies?: string[] | null;
  certifications?: Array<{ name?: string | null; issuer?: string | null; date?: string | null }> | null;
};

type CoverLetterShape = {
  jobInfo?: { company?: string; position?: string };
  letterContent?: {
    openingParagraph?: string;
    bodyParagraphs?: string[];
    closingParagraph?: string;
  };
};

function isResume(value: unknown): value is ResumeShape {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return "personalInfo" in record || "experience" in record || "education" in record || "skills" in record;
}

function isCoverLetter(value: unknown): value is CoverLetterShape {
  if (!value || typeof value !== "object") return false;
  return "letterContent" in (value as Record<string, unknown>);
}
