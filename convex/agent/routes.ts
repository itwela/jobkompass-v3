import { internal } from "../_generated/api";
import { FOLLOW_UP_CHANNELS, FOLLOW_UP_LIMITS } from "../jobFollowUpLog";

export type ParamType = "string" | "number" | "boolean" | "json";

export type ParamSpec = {
  name: string;
  type: ParamType;
  required?: boolean;
  default?: unknown;
  enum?: string[];
  description?: string;
};

export type AgentRoute = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fn: any; // internal.agent.fns.* reference; every fn takes an injected userId
  kind: "query" | "mutation" | "action";
  params: ParamSpec[];
  description: string;
  /** dispatch passes the caller's X-Agent-* identity as args.identity. */
  injectIdentity?: boolean;
  /** dispatch passes the calling key as args.callerKey = {id, scoped}. */
  injectCallerKey?: boolean;
  /** dispatch passes the calling key's id as args.meterKeyId, so AI spend is tied to it. */
  injectMeterKey?: boolean;
  /** dispatch rejects bodies carrying FORBIDDEN_FIELDS (body, content, token, password...). */
  rejectSecretFields?: boolean;
};

const activityFilterParams: ParamSpec[] = [
  { name: "agent", type: "string", description: "Agent name (X-Agent-Name), e.g. Summit" },
  { name: "agentId", type: "string" },
  { name: "model", type: "string", description: "e.g. claude-opus-5-5" },
  { name: "actionType", type: "string", description: "e.g. email_sent, resumes.generate, jobs.create" },
  { name: "status", type: "string", enum: ["success", "error"] },
  { name: "from", type: "string", description: "ISO date/datetime or epoch ms (inclusive)" },
  { name: "to", type: "string", description: "ISO date/datetime or epoch ms (inclusive)" },
];

/** Free text on the server: these are the names the app shows, not a closed list. */
const JOB_STATUS_DOC = "Interested|Applied|Follow Up|Callback|Interviewing|Offered|Rejected|Ghosted";

const jobWriteParams: ParamSpec[] = [
  { name: "compensation", type: "string" },
  { name: "keywords", type: "json", description: "Array of strings" },
  { name: "skills", type: "json", description: "Array of strings" },
  { name: "description", type: "string" },
  { name: "dateApplied", type: "string" },
  { name: "interviewed", type: "boolean" },
  { name: "easyApply", type: "string", description: "Yes|No" },
  { name: "resumeUsed", type: "string" },
  { name: "coverLetterUsed", type: "string" },
  { name: "notes", type: "string" },
];

const prepWriteParams: ParamSpec[] = [
  { name: "jobId", type: "string" },
  { name: "interviewerName", type: "string" },
  { name: "interviewerRole", type: "string" },
  { name: "interviewerEmail", type: "string" },
  { name: "interviewDate", type: "string" },
  { name: "meetingLink", type: "string" },
  { name: "phoneBackup", type: "string" },
  { name: "compensationTarget", type: "string" },
  { name: "resumeUsed", type: "string" },
  { name: "status", type: "string", description: "upcoming|ready|completed|archived" },
  { name: "elevatorPitch", type: "string" },
  { name: "roleSummary", type: "string" },
  { name: "flashcards", type: "json", description: "[{id,category,front,back,hint?,confidence?,starred?}]" },
  { name: "stories", type: "json", description: "[{id,title,tag,hook?,situation,action,outcome,takeaway}]" },
  { name: "requirementMatches", type: "json", description: "[{id,requirement,priority,yourProof,strength}]" },
  { name: "questionsToAsk", type: "json", description: "[{id,question,whyItMatters?,category?,asked?,answerNotes?}]" },
  { name: "trapsAndGuardrails", type: "json", description: "[{id,trap,howToHandle}]" },
  { name: "checklist", type: "json", description: "[{id,label,done}]" },
  { name: "callNotes", type: "string" },
];

export const agentRoutes: AgentRoute[] = [
  // ---- jobs ----
  {
    method: "GET", path: "/agent/jobs", fn: internal.agent.fns.jobsList, kind: "query",
    params: [{ name: "status", type: "string", description: `Filter, one of ${JOB_STATUS_DOC}` }],
    description: "List jobs (most recently updated first)",
  },
  {
    method: "GET", path: "/agent/jobs/get", fn: internal.agent.fns.jobsGetWithFollowUps, kind: "query",
    params: [{ name: "id", type: "string", required: true }],
    description: "Get one job, with its follow-up log in followUps (oldest first)",
  },
  {
    method: "POST", path: "/agent/jobs", fn: internal.agent.fns.jobsAdd, kind: "mutation",
    params: [
      { name: "company", type: "string", required: true },
      { name: "title", type: "string", required: true },
      { name: "link", type: "string", required: true },
      { name: "status", type: "string", required: true, description: JOB_STATUS_DOC },
      ...jobWriteParams,
      { name: "sourceKind", type: "string", description: "Where the job came from: gmail|outlook|email|web|extension. Optional: read from the link when left out (a Gmail/Outlook message link = email)" },
      { name: "sourceInbox", type: "string", description: "Email jobs: the inbox it arrived in, e.g. you@gmail.com" },
      { name: "sourceSender", type: "string", description: "Email jobs: who sent it, e.g. Jane Doe <jane@agency.com>" },
      { name: "sourceReceived", type: "string", description: "Email jobs: when it arrived, e.g. 2026-11-20 4:34 PM ET" },
    ],
    description: "Add a job",
  },
  {
    method: "PATCH", path: "/agent/jobs", fn: internal.agent.fns.jobsUpdate, kind: "mutation",
    params: [
      { name: "id", type: "string", required: true },
      { name: "company", type: "string" },
      { name: "title", type: "string" },
      { name: "link", type: "string" },
      { name: "status", type: "string", description: JOB_STATUS_DOC },
      ...jobWriteParams,
    ],
    description: "Update a job",
  },
  {
    method: "DELETE", path: "/agent/jobs", fn: internal.agent.fns.jobsRemove, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Delete a job (and its follow-up log)",
  },
  {
    // No rejectSecretFields here: it forbids a param named "body", and this log keeps the message on purpose.
    method: "POST", path: "/agent/jobs/followups", fn: internal.agent.fns.jobsFollowUpsAdd, kind: "mutation", injectIdentity: true,
    params: [
      { name: "jobId", type: "string", required: true },
      { name: "channel", type: "string", required: true, enum: [...FOLLOW_UP_CHANNELS] },
      { name: "recipient", type: "string", required: true, description: `Name, email address or LinkedIn handle. Max ${FOLLOW_UP_LIMITS.recipient} characters` },
      { name: "followUpNumber", type: "number", required: true, description: "Which follow-up this was: 1, 2, ..." },
      { name: "totalFollowUps", type: "number", description: "How many are planned, so the app can show 1 of 2" },
      { name: "sentAt", type: "string", description: "Epoch ms or ISO date/datetime (UTC unless it has an offset). Default: now" },
      { name: "subject", type: "string", description: `Email subject. Max ${FOLLOW_UP_LIMITS.subject} characters` },
      { name: "summary", type: "string", required: true, description: `Short summary of what was said. Max ${FOLLOW_UP_LIMITS.summary} characters` },
      { name: "body", type: "string", description: `The full message. Max ${FOLLOW_UP_LIMITS.body} characters` },
    ],
    description:
      "Log a follow-up that was sent on a job. Sends nothing and leaves the job's status alone (use PATCH /agent/jobs for that). Each call adds an entry, so don't repeat one that succeeded. Returns the entry",
  },
  {
    method: "GET", path: "/agent/jobs/followups", fn: internal.agent.fns.jobsFollowUpsList, kind: "query",
    params: [{ name: "jobId", type: "string", required: true }],
    description: "List a job's follow-ups, oldest first",
  },

  // ---- resumes ----
  { method: "GET", path: "/agent/resumes", fn: internal.agent.fns.resumesList, kind: "query", params: [], description: "List resumes (metadata only)" },
  {
    method: "GET", path: "/agent/resumes/get", fn: internal.agent.fns.resumesGet, kind: "query",
    params: [{ name: "id", type: "string", required: true }],
    description: "Get one resume with content",
  },
  {
    method: "DELETE", path: "/agent/resumes", fn: internal.agent.fns.resumesDelete, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Delete a resume (and its stored file)",
  },
  {
    method: "POST", path: "/agent/resumes/duplicate", fn: internal.agent.fns.resumesDuplicate, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Duplicate a resume",
  },
  {
    method: "POST", path: "/agent/resumes/generate", fn: internal.agent.fns.resumesGenerate, kind: "action",
    params: [
      { name: "personalInfo", type: "json", required: true, description: '{"firstName","lastName","email","phone"?,"citizenship"?,"location"?,"linkedin"?,"github"?,"portfolio"?,"summary"?}' },
      { name: "education", type: "json", description: "Array of {name,degree,field?,location?,startDate?,endDate,details?}" },
      { name: "experience", type: "json", description: "Array of {company,title,location?,date,details}" },
      { name: "projects", type: "json", description: "Array of {name,description,date?,technologies?,details?}" },
      { name: "skills", type: "json", description: '{"technical":[...],"additional"?:[...]}' },
      { name: "certifications", type: "json", description: "Array of {name,issuer?,date?,credentialId?}" },
      { name: "internships", type: "json", description: "Mar template only: Array of {company,title,location?,date,details?}" },
      { name: "coreCompetencies", type: "json", description: 'Joseph template only: ["Technical Support","Problem-Solving",...]' },
      { name: "earlyCareer", type: "json", description: "Joseph template only: Array of {title,company,location?,date}" },
      { name: "additionalInfo", type: "json", description: '{"languages"?:[...],"references"?}' },
      { name: "targetCompany", type: "string", description: "Included in the saved resume's name" },
      { name: "template", type: "string", description: 'Template id: "jake" (default), "joseph" or "mar"' },
      { name: "jobId", type: "string", description: "Saved job this resume targets: adds must-haves to the scorecard and gives --aiQuestions the posting" },
      { name: "aiQuestions", type: "boolean", description: "true asks the model for sharper questions (slower, rate-limited). Default: built-in questions. The submitted content is never rewritten" },
    ],
    description:
      "Generate a resume PDF (template: jake, joseph or mar) from the content YOU wrote and save it. Returns {id,name,fileUrl,questions,questionSource,scorecard,rule}: relay questions to your human, never invent the numbers yourself",
  },
  {
    method: "PATCH", path: "/agent/resumes", fn: internal.agent.fns.resumesRename, kind: "mutation",
    params: [
      { name: "id", type: "string", required: true },
      { name: "name", type: "string", required: true },
    ],
    description: "Rename a resume",
  },
  {
    method: "POST", path: "/agent/resumes/share", fn: internal.agent.fns.resumesShare, kind: "mutation",
    params: [
      { name: "id", type: "string", required: true },
      { name: "off", type: "boolean", description: "true makes the resume private again" },
    ],
    description: "Make a resume's PDF public at /r/<shareId> (or private with off)",
  },
  {
    method: "PATCH", path: "/agent/resumes/content", fn: internal.agent.fns.resumesUpdateContent, kind: "action",
    params: [
      { name: "id", type: "string", required: true },
      { name: "personalInfo", type: "json", description: "Only the sections you pass are changed; the rest carry over" },
      { name: "education", type: "json", description: "Array of {name,degree,field?,location?,startDate?,endDate,details?}" },
      { name: "experience", type: "json", description: "Array of {company,title,location?,date,details}" },
      { name: "projects", type: "json", description: "Array of {name,description,date?,technologies?,details?}" },
      { name: "skills", type: "json", description: '{"technical":[...],"additional"?:[...]}' },
      { name: "certifications", type: "json", description: "Array of {name,issuer?,date?,credentialId?}" },
      { name: "internships", type: "json", description: "Mar template only: Array of {company,title,location?,date,details?}" },
      { name: "coreCompetencies", type: "json", description: 'Joseph template only: ["Technical Support",...]' },
      { name: "earlyCareer", type: "json", description: "Joseph template only: Array of {title,company,location?,date}" },
      { name: "additionalInfo", type: "json", description: '{"languages"?:[...],"references"?}' },
      { name: "template", type: "string", description: 'Switch template: "jake", "joseph" or "mar"' },
      { name: "jobId", type: "string", description: "Saved job this resume targets: adds must-haves to the scorecard and gives --aiQuestions the posting" },
      { name: "aiQuestions", type: "boolean", description: "true asks the model for sharper questions (slower, rate-limited). Default: built-in questions. The submitted content is never rewritten" },
    ],
    description:
      "Update an existing resume's content in place and regenerate its PDF, keeping the same id, name, label and favorite flag. Returns the same questions/scorecard block as generate",
  },

  {
    method: "POST", path: "/agent/resumes/move", fn: internal.agent.fns.resumesMove, kind: "mutation",
    params: [
      { name: "folder", type: "string", required: true, description: "Target folder: id, or exact name (case-insensitive). An ambiguous or unknown name is an error. GET /agent/folders lists them" },
      { name: "resumeIds", type: "json", description: "Array of resume ids to move. Ids that aren't yours come back in skipped as not_found" },
      { name: "allExceptFavorites", type: "boolean", description: "true selects every resume that is NOT a favorite (isFavorite). Use instead of resumeIds" },
      { name: "dryRun", type: "boolean", description: "true returns what WOULD move without changing anything" },
      { name: "confirm", type: "boolean", description: "Must be true for allExceptFavorites to actually move; without it the bulk move is a dry run" },
    ],
    description:
      "File resumes into one of your folders. Only folderId changes: never content, never deletes; base and tailored resumes alike. Returns {dryRun,folder:{id,name},moved:[{id,name}],skipped:[{id,name?,reason}],alreadyInFolder:[{id,name}],counts:{moved,skipped,alreadyInFolder,total},hint?}. On a dry run, moved lists what would move",
  },
  {
    method: "GET", path: "/agent/resumes/questions", fn: internal.agent.fns.resumesQuestions, kind: "action", injectMeterKey: true,
    params: [
      { name: "id", type: "string", required: true },
      { name: "jobId", type: "string", description: "Saved job to target (defaults to the job a tailored resume came from)" },
      { name: "ai", type: "boolean", description: "true asks the model (slower, rate-limited); default is built-in questions" },
    ],
    description:
      "Questions about bullets that lack a number, BEFORE generating. Returns {resumeId,questions:[{id,section,index,bullet,question,example?}],questionSource,scorecard,answers,answersOn,rule}. Ask your human, then POST /agent/resumes/answers",
  },
  {
    method: "POST", path: "/agent/resumes/answers", fn: internal.agent.fns.resumesAnswer, kind: "action",
    params: [
      { name: "id", type: "string", required: true, description: "Resume the questions were asked about. A tailored resume's answers are saved on its base" },
      { name: "answers", type: "json", required: true, description: '[{"id":"<question id>","answer":"..."}], [{"mustHave":"Kubernetes","answer":"Yes, at <job or project>, for ..."}] or [{"section":"experience|projects","index":0,"bullet":"...","answer":"..."}]' },
    ],
    description:
      "Save the human's answers as facts on the base resume (bulletAnswers). Every later generate/tailor reuses them. Only save what the human actually said. A tailored resume's indexes are moved to its base's. Must-have questions (bullet \"#term\", from tailor): a yes is saved as a \"#\" confirmation under the job or project the human named, so later tailors can use it in that item's bullets; a yes that names no place is saved as a skill (index -1, item \"skills\") and goes in the skills section only, never in a bullet; a no saves nothing. Returns {savedTo,saved,unresolved,bulletAnswers,confirmed:[{term,section,index,item}],declined:[term]}",
  },
  {
    method: "POST", path: "/agent/resumes/tailor", fn: internal.agent.tailor.resumesTailor, kind: "action", injectMeterKey: true,
    params: [
      { name: "base", type: "string", required: true, description: "Resume to tailor from (usually the base resume); it is not modified" },
      { name: "jobId", type: "string", required: true, description: "Saved job (its company, title and description drive the tailoring)" },
      { name: "template", type: "string", description: "jake, joseph or mar (defaults to the account's default template, then the base resume's, then jake). A template above the plan is not an error: jake is used and the response carries a notice" },
      { name: "instructions", type: "string", description: "One-off instruction for this resume, e.g. 'lead with the data work'. Wording and emphasis only, never new facts" },
      { name: "preferences", type: "json", description: "Array of strings; replaces the account's saved resume preferences for this call (default: the saved ones, as in the app)" },
    ],
    description:
      "Server-side tailoring, same as the in-app tailor: picks the 3 bullets per role that best match the job (must-haves first, then posting keywords), leaves out jobs and projects that match nothing (never the current role), rewrites only those using the user's saved answers and resume preferences (no invented facts), keeps the rendered PDF to 2 pages (\"one page\" or \"4 bullets per role\" in the preferences or instructions change that) and fills the last page back up with the strongest trimmed bullets, renders a NEW resume PDF, records what changed and sets the job's resumeUsed. mustHaves are scored on the final resume. questions (at most 5) list must-have questions (bullet \"#term\") for requirements the base resume does not show first, then number questions: relay them and answer with POST /agent/resumes/answers. An already-tailored resume as base is resolved to the original base it came from. Returns {id,name,fileName,fileUrl,template,notice?,baseResumeId,requestedBase,resume,questions,scorecard,baseScorecard,changes,marks,mustHaves,pages,selection?,model,answersUsed,instructionsUsed,rule}; selection says what was kept, left out, trimmed to fit and put back (pageGuard.refilled, pageGuard.lastPageFill); template is the one actually used, and notice is set when the requested template is above the plan so jake was used instead. Slow (up to a few minutes); costs one document",
  },
  // ---- folders ----
  { method: "GET", path: "/agent/folders", fn: internal.agent.fns.foldersList, kind: "query", params: [], description: "List document folders: [{id,name,resumeCount,coverLetterCount}] sorted by name" },

  // ---- cover letters ----
  {
    method: "POST", path: "/agent/coverletters/move", fn: internal.agent.fns.coverLettersMove, kind: "mutation",
    params: [
      { name: "folder", type: "string", required: true, description: "Target folder: id, or exact name (case-insensitive). An ambiguous or unknown name is an error. GET /agent/folders lists them" },
      { name: "coverLetterIds", type: "json", description: "Array of cover letter ids to move. Ids that aren't yours come back in skipped as not_found" },
      { name: "all", type: "boolean", description: "true selects every cover letter not already in the target folder. Use instead of coverLetterIds" },
      { name: "unfiledOnly", type: "boolean", description: "With all: only cover letters in no folder yet; ones filed in another folder come back in skipped as in_other_folder" },
      { name: "dryRun", type: "boolean", description: "true returns what WOULD move without changing anything (ids or bulk)" },
      { name: "confirm", type: "boolean", description: "Must be true for all to actually move; without it the bulk move is a dry run" },
    ],
    description:
      "File cover letters into one of your folders. Only folderId changes: never content, never updatedAt, never deletes. Returns {dryRun,folder:{id,name},moved:[{id,name}],skipped:[{id,name?,reason}],alreadyInFolder:[{id,name}],counts:{moved,skipped,alreadyInFolder,total},hint?}. On a dry run, moved lists what would move",
  },
  { method: "GET", path: "/agent/coverletters", fn: internal.agent.fns.coverLettersList, kind: "query", params: [], description: "List cover letters (metadata only)" },
  {
    method: "GET", path: "/agent/coverletters/get", fn: internal.agent.fns.coverLettersGet, kind: "query",
    params: [{ name: "id", type: "string", required: true }],
    description: "Get one cover letter with content",
  },
  {
    method: "DELETE", path: "/agent/coverletters", fn: internal.agent.fns.coverLettersDelete, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Delete a cover letter (and its stored file)",
  },
  {
    method: "POST", path: "/agent/coverletters/duplicate", fn: internal.agent.fns.coverLettersDuplicate, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Duplicate a cover letter",
  },
  {
    method: "POST", path: "/agent/coverletters/generate", fn: internal.agent.fns.coverLettersGenerate, kind: "action",
    params: [
      { name: "personalInfo", type: "json", required: true, description: '{"firstName","lastName","email","phone"?,"location"?}' },
      { name: "jobInfo", type: "json", required: true, description: '{"company","position","hiringManagerName"?,"companyAddress"?}' },
      { name: "letterContent", type: "json", required: true, description: '{"openingParagraph","bodyParagraphs":[...],"closingParagraph"}' },
    ],
    description: "Generate a cover letter PDF using the Jake template and save it to the user's documents",
  },

  // ---- email templates ----
  { method: "GET", path: "/agent/emailtemplates", fn: internal.agent.fns.emailTemplatesList, kind: "query", params: [], description: "List email templates" },
  {
    method: "POST", path: "/agent/emailtemplates", fn: internal.agent.fns.emailTemplatesSave, kind: "mutation",
    params: [
      { name: "name", type: "string", required: true },
      { name: "type", type: "string", required: true },
      { name: "content", type: "json", required: true, description: '{"template": "...", "variables": ["..."], "defaultValues"?: {...}}' },
    ],
    description: "Create an email template",
  },
  {
    method: "PATCH", path: "/agent/emailtemplates", fn: internal.agent.fns.emailTemplatesUpdate, kind: "mutation",
    params: [
      { name: "id", type: "string", required: true },
      { name: "name", type: "string" },
      { name: "type", type: "string" },
      { name: "content", type: "json" },
    ],
    description: "Update an email template",
  },
  {
    method: "DELETE", path: "/agent/emailtemplates", fn: internal.agent.fns.emailTemplatesDelete, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Delete an email template",
  },

  // ---- resources ----
  { method: "GET", path: "/agent/resources", fn: internal.agent.fns.resourcesList, kind: "query", params: [], description: "List saved resources" },
  {
    method: "POST", path: "/agent/resources", fn: internal.agent.fns.resourcesAdd, kind: "mutation",
    params: [
      { name: "title", type: "string", required: true },
      { name: "url", type: "string", required: true },
      { name: "type", type: "string", default: "resource" },
      { name: "description", type: "string" },
      { name: "notes", type: "string" },
      { name: "tags", type: "json", description: "Array of strings" },
      { name: "category", type: "string" },
    ],
    description: "Save a resource/link",
  },
  {
    method: "PATCH", path: "/agent/resources", fn: internal.agent.fns.resourcesUpdate, kind: "mutation",
    params: [
      { name: "id", type: "string", required: true },
      { name: "title", type: "string" },
      { name: "url", type: "string" },
      { name: "type", type: "string" },
      { name: "description", type: "string" },
      { name: "notes", type: "string" },
      { name: "tags", type: "json" },
      { name: "category", type: "string" },
    ],
    description: "Update a resource",
  },
  {
    method: "DELETE", path: "/agent/resources", fn: internal.agent.fns.resourcesRemove, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Delete a resource",
  },

  // ---- interview preps ----
  {
    method: "GET", path: "/agent/interviewpreps", fn: internal.agent.fns.interviewPrepsList, kind: "query",
    params: [{ name: "jobId", type: "string", description: "Only preps linked to this job" }],
    description: "List interview prep decks (summary: counts, no card bodies)",
  },
  {
    method: "GET", path: "/agent/interviewpreps/get", fn: internal.agent.fns.interviewPrepsGet, kind: "query",
    params: [{ name: "id", type: "string", required: true }],
    description: "Get one interview prep deck with all flashcards, stories, questions, traps and checklist",
  },
  {
    method: "POST", path: "/agent/interviewpreps", fn: internal.agent.fns.interviewPrepsAdd, kind: "mutation",
    params: [
      { name: "company", type: "string", required: true },
      { name: "role", type: "string", required: true },
      ...prepWriteParams,
    ],
    description: "Create an interview prep deck",
  },
  {
    method: "PATCH", path: "/agent/interviewpreps", fn: internal.agent.fns.interviewPrepsUpdate, kind: "mutation",
    params: [
      { name: "id", type: "string", required: true },
      { name: "company", type: "string" },
      { name: "role", type: "string" },
      ...prepWriteParams,
    ],
    description: "Update an interview prep deck. Array fields (flashcards, stories, ...) REPLACE the whole array: get, edit, send back",
  },
  {
    method: "DELETE", path: "/agent/interviewpreps", fn: internal.agent.fns.interviewPrepsRemove, kind: "mutation",
    params: [{ name: "id", type: "string", required: true }],
    description: "Delete an interview prep deck",
  },

  // ---- agent activity log ----
  {
    method: "POST", path: "/agent/activity", fn: internal.agent.fns.activityLog, kind: "mutation",
    injectIdentity: true, rejectSecretFields: true,
    params: [
      { name: "actionType", type: "string", required: true, description: "What you did, e.g. email_sent, slack_message, linkedin_message (a-z 0-9 _ . -)" },
      { name: "summary", type: "string", required: true, description: "Short description (max 280 chars, secrets scrubbed). Never the message body" },
      { name: "target", type: "string", description: "Recipient, thread id or document id (max 200 chars)" },
      { name: "status", type: "string", enum: ["success", "error"], description: "Default success" },
      { name: "errorMessage", type: "string", description: "With status=error" },
      { name: "latencyMs", type: "number" },
      { name: "inputTokens", type: "number" },
      { name: "outputTokens", type: "number" },
      { name: "costUsd", type: "number" },
      { name: "bodyHash", type: "string", description: "sha256 hex of the body you sent, instead of the body" },
      { name: "model", type: "string", description: "Model you ran on. Used only when the key and X-Agent-Model name none" },
    ],
    description:
      "Log an action you took OUTSIDE JobKompass (email sent, Slack message). Identity comes from X-Agent-Name/X-Agent-Id/X-Agent-Model/X-Agent-Provider (\"unknown\" if absent). Fields named body/content/token/password are rejected. Returns {id,timestamp,agentName,agentId,model,provider,actionType,status}",
  },
  {
    method: "GET", path: "/agent/activity", fn: internal.agent.fns.activityList, kind: "query",
    params: [
      ...activityFilterParams,
      { name: "limit", type: "number", description: "1-200, default 50" },
      { name: "cursor", type: "string", description: "cursor from the previous page" },
    ],
    description: "List agent activity newest first. Every API write is logged automatically. Returns {items,cursor,isDone}",
  },
  {
    method: "GET", path: "/agent/activity/summary", fn: internal.agent.fns.activitySummary, kind: "query",
    params: activityFilterParams,
    description:
      "Counts, success rate and avg latency grouped by model, by action type, and by model x action type. Returns {total,truncated,byModel,byActionType,byModelAndAction}",
  },

  // ---- CLI keys ----
  {
    method: "POST", path: "/agent/keys", fn: internal.agent.keys.createFromAgent, kind: "action", injectCallerKey: true,
    params: [
      { name: "name", type: "string", description: "Key name, e.g. laptop (default cli)" },
      { name: "agentName", type: "string", description: "Tie the key to an agent, e.g. Claude Code. Activity from the key always shows it" },
      { name: "agentId", type: "string" },
      { name: "model", type: "string", description: "e.g. claude-opus-5-5" },
      { name: "provider", type: "string", description: "e.g. anthropic" },
    ],
    description:
      "Create a CLI key, optionally tied to an agent. Returns {id,key,name,identity}; the key is shown once and never stored. A key tied to an agent cannot create keys (403)",
  },
  {
    method: "GET", path: "/agent/keys", fn: internal.agent.keys.listFromAgent, kind: "query", injectCallerKey: true, params: [],
    description: "List your active CLI keys: id, name, identity, created, last used, current (the key making this call). Never the key itself",
  },
  {
    method: "DELETE", path: "/agent/keys", fn: internal.agent.keys.revokeFromAgent, kind: "mutation", injectCallerKey: true,
    params: [
      { name: "id", type: "string", required: true },
      { name: "self", type: "boolean", description: "Required to revoke the key making this call" },
    ],
    description: "Revoke one of your CLI keys",
  },

  // ---- threads (read-only) ----
  { method: "GET", path: "/agent/threads", fn: internal.agent.fns.threadsList, kind: "query", params: [], description: "List AI chat threads" },
  {
    method: "GET", path: "/agent/threads/get", fn: internal.agent.fns.threadsGet, kind: "query",
    params: [{ name: "id", type: "string", required: true }],
    description: "Get a thread with its messages",
  },
];
