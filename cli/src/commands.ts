export type OptSpec = {
  flag: string;            // commander flag, e.g. "--id <id>"
  api: string;             // server param name
  type: "str" | "num" | "bool" | "json" | "date" | "list"; // list: comma-separated -> string[]
  required?: boolean;
  default?: string;        // commander-level default (pre-coercion)
  /** Second flag that reads this value from a UTF-8 text file, e.g. "--body-file <path>". */
  fileFlag?: string;
  desc?: string;
};

export type CommandSpec = {
  /** "noun verb" or "noun group verb": the registrar nests under each word before the last. */
  name: string;
  desc: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  opts: OptSpec[];
  /** Destructive: refuse without --yes. */
  confirm?: boolean;
  /** What a move result counts, for the pretty summary line (default "resume"). */
  itemNoun?: string;
  /** Send the global --agent/--agent-id/--model/--provider flags in the body as the key's identity. */
  identityBody?: boolean;
};

/** The key commander stores a flag's value under: "--body-file <path>" -> "bodyFile". */
export function flagKey(flag: string): string {
  return flag.split(" ")[0].replace(/^--/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/** "--ids a, b,,c" -> ["a","b","c"] (trimmed, empties and duplicates dropped). */
export function parseList(raw: string): string[] {
  return [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))];
}

const JOB_STATUS_DESC = "Interested|Applied|Follow Up|Callback|Interviewing|Offered|Rejected|Ghosted";

const jobWriteOpts: OptSpec[] = [
  { flag: "--compensation <c>", api: "compensation", type: "str" },
  { flag: "--keywords <json>", api: "keywords", type: "json", desc: '["kw1","kw2"]' },
  { flag: "--skills <json>", api: "skills", type: "json", desc: '["skill1"]' },
  { flag: "--description <text>", api: "description", type: "str" },
  { flag: "--applied <date>", api: "dateApplied", type: "str", desc: "Date applied (freeform)" },
  { flag: "--interviewed", api: "interviewed", type: "bool" },
  { flag: "--easy-apply <yn>", api: "easyApply", type: "str", desc: "Yes|No" },
  { flag: "--resume-used <name>", api: "resumeUsed", type: "str" },
  { flag: "--coverletter-used <name>", api: "coverLetterUsed", type: "str" },
  { flag: "--notes <text>", api: "notes", type: "str" },
];

const prepWriteOpts: OptSpec[] = [
  { flag: "--job-id <id>", api: "jobId", type: "str" },
  { flag: "--interviewer-name <n>", api: "interviewerName", type: "str" },
  { flag: "--interviewer-role <r>", api: "interviewerRole", type: "str" },
  { flag: "--interviewer-email <e>", api: "interviewerEmail", type: "str" },
  { flag: "--interview-date <d>", api: "interviewDate", type: "str" },
  { flag: "--meeting-link <url>", api: "meetingLink", type: "str" },
  { flag: "--phone-backup <p>", api: "phoneBackup", type: "str" },
  { flag: "--compensation-target <c>", api: "compensationTarget", type: "str" },
  { flag: "--resume-used <name>", api: "resumeUsed", type: "str" },
  { flag: "--status <s>", api: "status", type: "str", desc: "upcoming|ready|completed|archived" },
  { flag: "--elevator-pitch <text>", api: "elevatorPitch", type: "str" },
  { flag: "--role-summary <text>", api: "roleSummary", type: "str" },
  { flag: "--flashcards <json>", api: "flashcards", type: "json", desc: "JSON or @file.json; replaces the array" },
  { flag: "--stories <json>", api: "stories", type: "json", desc: "JSON or @file.json; replaces the array" },
  { flag: "--requirement-matches <json>", api: "requirementMatches", type: "json", desc: "JSON or @file.json" },
  { flag: "--questions <json>", api: "questionsToAsk", type: "json", desc: "JSON or @file.json" },
  { flag: "--traps <json>", api: "trapsAndGuardrails", type: "json", desc: "JSON or @file.json" },
  { flag: "--checklist <json>", api: "checklist", type: "json", desc: "JSON or @file.json" },
  { flag: "--call-notes <text>", api: "callNotes", type: "str" },
];

const resourceWriteOpts: OptSpec[] = [
  { flag: "--description <text>", api: "description", type: "str" },
  { flag: "--notes <text>", api: "notes", type: "str" },
  { flag: "--tags <json>", api: "tags", type: "json", desc: '["tag1"]' },
  { flag: "--category <cat>", api: "category", type: "str" },
];

// --agent, --agent-id and --model are the global identity flags, so filters carry a filter- prefix.
const activityFilterOpts: OptSpec[] = [
  { flag: "--filter-agent <name>", api: "agent", type: "str", desc: "Agent name, e.g. Summit" },
  { flag: "--filter-agent-id <id>", api: "agentId", type: "str" },
  { flag: "--filter-model <model>", api: "model", type: "str", desc: "e.g. claude-opus-5-5" },
  { flag: "--type <type>", api: "actionType", type: "str", desc: "e.g. email_sent, resumes.generate, jobs.create" },
  { flag: "--status <s>", api: "status", type: "str", desc: "success | error" },
  { flag: "--from <date>", api: "from", type: "str", desc: "ISO date/datetime or epoch ms" },
  { flag: "--to <date>", api: "to", type: "str", desc: "ISO date/datetime or epoch ms" },
];

export const commands: CommandSpec[] = [
  // jobs
  { name: "jobs list", desc: "List jobs (newest updated first)", method: "GET", path: "/agent/jobs",
    opts: [{ flag: "--status <status>", api: "status", type: "str", desc: JOB_STATUS_DESC }] },
  { name: "jobs get", desc: "Get one job, with its follow-ups", method: "GET", path: "/agent/jobs/get",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "jobs add", desc: "Add a job", method: "POST", path: "/agent/jobs",
    opts: [
      { flag: "--company <name>", api: "company", type: "str", required: true },
      { flag: "--title <title>", api: "title", type: "str", required: true },
      { flag: "--link <url>", api: "link", type: "str", required: true },
      { flag: "--status <status>", api: "status", type: "str", default: "Interested", desc: JOB_STATUS_DESC },
      ...jobWriteOpts,
    ] },
  { name: "jobs update", desc: "Update a job", method: "PATCH", path: "/agent/jobs",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--company <name>", api: "company", type: "str" },
      { flag: "--title <title>", api: "title", type: "str" },
      { flag: "--link <url>", api: "link", type: "str" },
      { flag: "--status <status>", api: "status", type: "str", desc: JOB_STATUS_DESC },
      ...jobWriteOpts,
    ] },
  { name: "jobs delete", desc: "Delete a job and its follow-up log", method: "DELETE", path: "/agent/jobs", confirm: true,
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "jobs followups add", desc: "Log a follow-up that was sent on a job (sends nothing)", method: "POST", path: "/agent/jobs/followups",
    opts: [
      { flag: "--id <jobId>", api: "jobId", type: "str", required: true },
      { flag: "--channel <channel>", api: "channel", type: "str", required: true, desc: "email|linkedin" },
      { flag: "--recipient <r>", api: "recipient", type: "str", required: true, desc: "Name, email address or LinkedIn handle" },
      { flag: "--number <n>", api: "followUpNumber", type: "num", required: true, desc: "Which follow-up this was: 1, 2, ..." },
      { flag: "--total <n>", api: "totalFollowUps", type: "num", desc: "How many are planned" },
      { flag: "--sent-at <date>", api: "sentAt", type: "str", desc: "ISO date/datetime (UTC unless it has an offset) or epoch ms (default now)" },
      { flag: "--subject <s>", api: "subject", type: "str" },
      { flag: "--summary <text>", api: "summary", type: "str", required: true, desc: "Short summary of what was said" },
      { flag: "--body <text>", api: "body", type: "str", fileFlag: "--body-file <path>", desc: "The full message" },
    ] },
  { name: "jobs followups list", desc: "List a job's follow-ups, oldest first", method: "GET", path: "/agent/jobs/followups",
    opts: [{ flag: "--id <jobId>", api: "jobId", type: "str", required: true }] },

  // resumes
  { name: "resumes list", desc: "List resumes (metadata)", method: "GET", path: "/agent/resumes", opts: [] },
  { name: "resumes get", desc: "Get a resume with content", method: "GET", path: "/agent/resumes/get",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "resumes rename", desc: "Rename a resume", method: "PATCH", path: "/agent/resumes",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--name <name>", api: "name", type: "str", required: true },
    ] },
  { name: "resumes duplicate", desc: "Duplicate a resume", method: "POST", path: "/agent/resumes/duplicate",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "resumes share", desc: "Get a public link to a resume's PDF (--off makes it private)", method: "POST", path: "/agent/resumes/share",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--off", api: "off", type: "bool" },
    ] },
  { name: "resumes delete", desc: "Delete a resume + stored file", method: "DELETE", path: "/agent/resumes", confirm: true,
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "resumes add", desc: "Generate a resume PDF (template: jake, joseph or mar) and save it", method: "POST", path: "/agent/resumes/generate",
    opts: [
      { flag: "--personal-info <json>", api: "personalInfo", type: "json", required: true,
        desc: '{"firstName","lastName","email","phone"?,"citizenship"?,"location"?,"linkedin"?,"github"?,"portfolio"?,"summary"?}' },
      { flag: "--education <json>", api: "education", type: "json", desc: "[{name,degree,field?,location?,startDate?,endDate,details?}]" },
      { flag: "--experience <json>", api: "experience", type: "json", desc: "[{company,title,location?,date,details}]" },
      { flag: "--projects <json>", api: "projects", type: "json", desc: "[{name,description,date?,technologies?,details?}]" },
      { flag: "--skills <json>", api: "skills", type: "json", desc: '{"technical":[...],"additional"?:[...]}' },
      { flag: "--certifications <json>", api: "certifications", type: "json", desc: "[{name,issuer?,date?,credentialId?}]" },
      { flag: "--internships <json>", api: "internships", type: "json", desc: "(Mar template) [{company,title,location?,date,details?}]" },
      { flag: "--core-competencies <json>", api: "coreCompetencies", type: "json", desc: '(Joseph template) ["Technical Support","Problem-Solving",...]' },
      { flag: "--early-career <json>", api: "earlyCareer", type: "json", desc: "(Joseph template) [{title,company,location?,date}]" },
      { flag: "--additional-info <json>", api: "additionalInfo", type: "json", desc: '{"languages"?:[...],"references"?}' },
      { flag: "--target-company <name>", api: "targetCompany", type: "str", desc: "Included in the saved resume's name" },
      { flag: "--template <id>", api: "template", type: "str", desc: "Template id: jake (default), joseph or mar" },
      { flag: "--job <id>", api: "jobId", type: "str", desc: "Saved job this targets: scorecard must-haves + context for --ai-questions" },
      { flag: "--ai-questions", api: "aiQuestions", type: "bool", desc: "Ask the model for sharper questions (slower). Your content is never rewritten" },
    ] },
  { name: "resumes update", desc: "Edit an existing resume's content in place and regenerate its PDF (keeps id, name, label, favorite)", method: "PATCH", path: "/agent/resumes/content",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--personal-info <json>", api: "personalInfo", type: "json",
        desc: "Only the sections you pass change; the rest carry over unchanged" },
      { flag: "--education <json>", api: "education", type: "json", desc: "[{name,degree,field?,location?,startDate?,endDate,details?}]" },
      { flag: "--experience <json>", api: "experience", type: "json", desc: "[{company,title,location?,date,details}]" },
      { flag: "--projects <json>", api: "projects", type: "json", desc: "[{name,description,date?,technologies?,details?}]" },
      { flag: "--skills <json>", api: "skills", type: "json", desc: '{"technical":[...],"additional"?:[...]}' },
      { flag: "--certifications <json>", api: "certifications", type: "json", desc: "[{name,issuer?,date?,credentialId?}]" },
      { flag: "--internships <json>", api: "internships", type: "json", desc: "(Mar template) [{company,title,location?,date,details?}]" },
      { flag: "--core-competencies <json>", api: "coreCompetencies", type: "json", desc: '(Joseph template) ["Technical Support",...]' },
      { flag: "--early-career <json>", api: "earlyCareer", type: "json", desc: "(Joseph template) [{title,company,location?,date}]" },
      { flag: "--additional-info <json>", api: "additionalInfo", type: "json", desc: '{"languages"?:[...],"references"?}' },
      { flag: "--template <id>", api: "template", type: "str", desc: "Switch template: jake, joseph or mar" },
      { flag: "--job <id>", api: "jobId", type: "str", desc: "Saved job this targets: scorecard must-haves + context for --ai-questions" },
      { flag: "--ai-questions", api: "aiQuestions", type: "bool", desc: "Ask the model for sharper questions (slower). Your content is never rewritten" },
    ] },
  { name: "resumes questions", desc: "Questions about bullets missing a number, before generating (ask your human, then 'jk resumes answer')", method: "GET", path: "/agent/resumes/questions",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--job <id>", api: "jobId", type: "str", desc: "Saved job to target" },
      { flag: "--ai", api: "ai", type: "bool", desc: "Ask the model (slower); default is built-in questions" },
    ] },
  { name: "resumes answer", desc: "Save your human's answers as facts on the base resume (reused by every later resume)", method: "POST", path: "/agent/resumes/answers",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true, desc: "Resume the questions came from (a tailored resume saves onto its base)" },
      { flag: "--answers <json>", api: "answers", type: "json", required: true,
        desc: '[{"id":"<question id>","answer":"..."}], [{"mustHave":"Kubernetes","answer":"Yes, at <job>, for ..."}] or [{"section","index","bullet","answer"}]; JSON or @file.json. A yes to a must-have question is saved as a confirmation; a no saves nothing' },
    ] },
  { name: "resumes tailor", desc: "Server-side tailoring of a resume to a saved job, using saved answers: the 3 best-matching bullets per role, 2 pages; makes a NEW resume PDF. Must-haves the base does not show come back as questions", method: "POST", path: "/agent/resumes/tailor",
    opts: [
      { flag: "--base <id>", api: "base", type: "str", required: true, desc: "Resume to tailor from (not modified)" },
      { flag: "--job <id>", api: "jobId", type: "str", required: true },
      { flag: "--template <id>", api: "template", type: "str", desc: "jake, joseph or mar (default: your default template, then the base's)" },
      { flag: "--instructions <text>", api: "instructions", type: "str", desc: "One-off instruction in your own words, added after your saved resume preferences. Plain statements about your own work (\"the billing service ran on Redis\") can be used; \"do not claim X\" keeps X out; nothing from the job posting counts" },
    ] },

  { name: "resumes move", desc: "File resumes into a folder (only the folder changes; nothing is deleted). Bulk is a dry run unless --yes", method: "POST", path: "/agent/resumes/move",
    opts: [
      { flag: "--folder <name|id>", api: "folder", type: "str", required: true, desc: "Folder id or exact name (case-insensitive); see 'jk folders list'" },
      { flag: "--ids <ids>", api: "resumeIds", type: "list", desc: "Comma-separated resume ids" },
      { flag: "--all-except-favorites", api: "allExceptFavorites", type: "bool", desc: "Every resume that is not a favorite (dry run unless --yes)" },
      { flag: "--dry-run", api: "dryRun", type: "bool", desc: "Show what would move; change nothing" },
      { flag: "--yes", api: "confirm", type: "bool", desc: "Confirm a bulk move (--all-except-favorites)" },
    ] },

  // folders
  { name: "folders list", desc: "List document folders with resume/cover letter counts", method: "GET", path: "/agent/folders", opts: [] },

  // coverletters
  { name: "coverletters list", desc: "List cover letters (metadata)", method: "GET", path: "/agent/coverletters", opts: [] },
  { name: "coverletters move", desc: "File cover letters into a folder (only the folder changes; nothing is deleted). Bulk is a dry run unless --yes", method: "POST", path: "/agent/coverletters/move", itemNoun: "cover letter",
    opts: [
      { flag: "--folder <name|id>", api: "folder", type: "str", required: true, desc: "Folder id or exact name (case-insensitive); see 'jk folders list'" },
      { flag: "--ids <ids>", api: "coverLetterIds", type: "list", desc: "Comma-separated cover letter ids" },
      { flag: "--all", api: "all", type: "bool", desc: "Every cover letter not already in the folder (dry run unless --yes)" },
      { flag: "--unfiled-only", api: "unfiledOnly", type: "bool", desc: "With --all: only cover letters in no folder yet" },
      { flag: "--dry-run", api: "dryRun", type: "bool", desc: "Show what would move; change nothing" },
      { flag: "--yes", api: "confirm", type: "bool", desc: "Confirm a bulk move (--all)" },
    ] },
  { name: "coverletters get", desc: "Get a cover letter with content", method: "GET", path: "/agent/coverletters/get",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "coverletters duplicate", desc: "Duplicate a cover letter", method: "POST", path: "/agent/coverletters/duplicate",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "coverletters delete", desc: "Delete a cover letter + stored file", method: "DELETE", path: "/agent/coverletters", confirm: true,
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "coverletters add", desc: "Generate a cover letter PDF (Jake template) and save it", method: "POST", path: "/agent/coverletters/generate",
    opts: [
      { flag: "--personal-info <json>", api: "personalInfo", type: "json", required: true, desc: '{"firstName","lastName","email","phone"?,"location"?}' },
      { flag: "--job-info <json>", api: "jobInfo", type: "json", required: true, desc: '{"company","position","hiringManagerName"?,"companyAddress"?}' },
      { flag: "--letter-content <json>", api: "letterContent", type: "json", required: true, desc: '{"openingParagraph","bodyParagraphs":[...],"closingParagraph"}' },
    ] },

  // emailtemplates
  { name: "emailtemplates list", desc: "List email templates", method: "GET", path: "/agent/emailtemplates", opts: [] },
  { name: "emailtemplates add", desc: "Create an email template", method: "POST", path: "/agent/emailtemplates",
    opts: [
      { flag: "--name <name>", api: "name", type: "str", required: true },
      { flag: "--type <type>", api: "type", type: "str", required: true, desc: "e.g. followup, cold-outreach" },
      { flag: "--content <json>", api: "content", type: "json", required: true, desc: '{"template":"...","variables":["name"]}' },
    ] },
  { name: "emailtemplates update", desc: "Update an email template", method: "PATCH", path: "/agent/emailtemplates",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--name <name>", api: "name", type: "str" },
      { flag: "--type <type>", api: "type", type: "str" },
      { flag: "--content <json>", api: "content", type: "json" },
    ] },
  { name: "emailtemplates delete", desc: "Delete an email template", method: "DELETE", path: "/agent/emailtemplates", confirm: true,
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },

  // resources
  { name: "resources list", desc: "List saved resources", method: "GET", path: "/agent/resources", opts: [] },
  { name: "resources add", desc: "Save a resource/link", method: "POST", path: "/agent/resources",
    opts: [
      { flag: "--title <title>", api: "title", type: "str", required: true },
      { flag: "--url <url>", api: "url", type: "str", required: true },
      { flag: "--type <type>", api: "type", type: "str", default: "resource" },
      ...resourceWriteOpts,
    ] },
  { name: "resources update", desc: "Update a resource", method: "PATCH", path: "/agent/resources",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--title <title>", api: "title", type: "str" },
      { flag: "--url <url>", api: "url", type: "str" },
      { flag: "--type <type>", api: "type", type: "str" },
      ...resourceWriteOpts,
    ] },
  { name: "resources delete", desc: "Delete a resource", method: "DELETE", path: "/agent/resources", confirm: true,
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },

  // interview preps
  { name: "preps list", desc: "List interview prep decks", method: "GET", path: "/agent/interviewpreps",
    opts: [{ flag: "--job-id <id>", api: "jobId", type: "str" }] },
  { name: "preps get", desc: "Get one interview prep deck in full", method: "GET", path: "/agent/interviewpreps/get",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
  { name: "preps add", desc: "Create an interview prep deck", method: "POST", path: "/agent/interviewpreps",
    opts: [
      { flag: "--company <c>", api: "company", type: "str", required: true },
      { flag: "--role <r>", api: "role", type: "str", required: true },
      ...prepWriteOpts,
    ] },
  { name: "preps update", desc: "Update an interview prep deck (array flags replace the whole array)", method: "PATCH", path: "/agent/interviewpreps",
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--company <c>", api: "company", type: "str" },
      { flag: "--role <r>", api: "role", type: "str" },
      ...prepWriteOpts,
    ] },
  { name: "preps delete", desc: "Delete an interview prep deck", method: "DELETE", path: "/agent/interviewpreps", confirm: true,
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },

  // agent activity log
  { name: "activity log", desc: "Log an action you took outside JobKompass (email sent, Slack message). Never pass the message body", method: "POST", path: "/agent/activity",
    opts: [
      { flag: "--type <type>", api: "actionType", type: "str", required: true, desc: "e.g. email_sent, slack_message, linkedin_message" },
      { flag: "--target <target>", api: "target", type: "str", desc: "Recipient, thread id or document id" },
      { flag: "--summary <text>", api: "summary", type: "str", required: true, desc: "Short description (max 280 chars; secrets are scrubbed)" },
      { flag: "--status <s>", api: "status", type: "str", desc: "success (default) | error" },
      { flag: "--error <message>", api: "errorMessage", type: "str", desc: "With --status error" },
      { flag: "--latency-ms <n>", api: "latencyMs", type: "num" },
      { flag: "--input-tokens <n>", api: "inputTokens", type: "num" },
      { flag: "--output-tokens <n>", api: "outputTokens", type: "num" },
      { flag: "--cost-usd <n>", api: "costUsd", type: "num" },
      { flag: "--body-hash <sha256>", api: "bodyHash", type: "str", desc: "sha256 hex of what you sent, instead of the content" },
    ] },
  { name: "activity list", desc: "List agent activity, newest first (API writes are logged automatically)", method: "GET", path: "/agent/activity",
    opts: [
      ...activityFilterOpts,
      { flag: "--limit <n>", api: "limit", type: "num", desc: "1-200, default 50" },
      { flag: "--cursor <cursor>", api: "cursor", type: "str", desc: "cursor from the previous page" },
    ] },
  { name: "activity summary", desc: "Counts, success rate and avg latency by model and action type", method: "GET", path: "/agent/activity/summary",
    opts: activityFilterOpts },

  // CLI keys. The key is printed once on create; a key tied to an agent cannot create keys.
  { name: "keys create", desc: "Create a CLI key. Tie it to an agent with --agent, --model, --provider [--agent-id]; activity from it always shows that agent. The key is shown once",
    method: "POST", path: "/agent/keys", identityBody: true,
    opts: [{ flag: "--name <name>", api: "name", type: "str", desc: "e.g. laptop (default cli)" }] },
  { name: "keys list", desc: "List your CLI keys: name, identity, created, last used (never the key itself)", method: "GET", path: "/agent/keys", opts: [] },
  { name: "keys revoke", desc: "Revoke one of your CLI keys", method: "DELETE", path: "/agent/keys", confirm: true,
    opts: [
      { flag: "--id <id>", api: "id", type: "str", required: true },
      { flag: "--self", api: "self", type: "bool", desc: "Allow revoking the key this CLI is using" },
    ] },

  // threads (read-only)
  { name: "threads list", desc: "List AI chat threads", method: "GET", path: "/agent/threads", opts: [] },
  { name: "threads get", desc: "Get a thread with messages", method: "GET", path: "/agent/threads/get",
    opts: [{ flag: "--id <id>", api: "id", type: "str", required: true }] },
];
