/**
 * Chat tools that manage what the user already has: jobs, documents, folders,
 * email templates, links and interview prep. Each one calls the same signed-in
 * Convex function the app's own screens use, so ownership checks, status history
 * and limits stay in one place.
 */
import { tool } from "@openai/agents";
import { z } from "zod";
import type { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

const JOB_STATUSES = ["Interested", "Applied", "Follow Up", "Callback", "Interviewing", "Offered", "Rejected"] as const;

type Result = Record<string, unknown> & { success: boolean; message: string };

/** Runs one Convex call and turns a thrown error into a plain failure the model can relay. */
async function attempt(action: string, fn: () => Promise<Result>): Promise<Result> {
  try {
    return await fn();
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    console.error(`[chat-tool] ${action} failed:`, raw);
    const lower = raw.toLowerCase();
    const message = lower.includes("not authenticated")
      ? "Please sign in first."
      : lower.includes("not authorized") || lower.includes("not found")
        ? `Could not ${action}: that item was not found in this account.`
        : `Could not ${action}. ${raw.replace(/^[\s\S]*Uncaught Error:\s*/, "").split("\n")[0]}`;
    return { success: false, message, error: raw };
  }
}

/** Drops keys the model left empty so a partial update never blanks a field. */
type Present<T> = { [K in keyof T]?: Exclude<T[K], null> };

function present<T extends Record<string, unknown>>(input: T): Present<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;
    out[key] = value;
  }
  return out as Present<T>;
}

const iso = (ms: unknown) => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : undefined);

// ---------------------------------------------------------------- Jobs

export const createUpdateJobTool = (convex: ConvexHttpClient) =>
  tool({
    name: "updateJob",
    description:
      "Change a job in the user's tracker: move its status (Interested, Applied, Follow Up, Callback, Interviewing, Offered, Rejected), set the date applied, or edit company, title, link, pay, notes, or which resume/cover letter was used. Get the job id from getUserJobs or getJobById first. Only the fields you pass change. Follow Up means applied, being followed up, no reply yet. When a job moves to Applied and no date is given, pass today's date as dateApplied (YYYY-MM-DD).",
    parameters: z.object({
      jobId: z.string().describe("The job's id."),
      status: z.enum(JOB_STATUSES).optional().nullable(),
      dateApplied: z.string().optional().nullable().describe("YYYY-MM-DD"),
      company: z.string().optional().nullable(),
      title: z.string().optional().nullable(),
      link: z.string().optional().nullable(),
      compensation: z.string().optional().nullable(),
      notes: z.string().optional().nullable().describe("Replaces the job's notes. Include the old notes if you are adding to them."),
      interviewed: z.boolean().optional().nullable(),
      resumeUsed: z.string().optional().nullable(),
      coverLetterUsed: z.string().optional().nullable(),
    }),
    execute: ({ jobId, ...fields }) =>
      attempt("update the job", async () => {
        const changes = present(fields);
        if (Object.keys(changes).length === 0) return { success: false, message: "Nothing to change was given." };
        await convex.mutation(api.jobs.update, { id: jobId as Id<"jobs">, ...changes });
        const job = await convex.query(api.jobs.get, { id: jobId as Id<"jobs"> });
        return {
          success: true,
          message: `Updated ${job ? `${job.title} at ${job.company}` : "the job"}.`,
          changed: Object.keys(changes),
          job: job ? { id: job._id, company: job.company, title: job.title, status: job.status, dateApplied: job.dateApplied } : undefined,
        };
      }),
  });

export const createDeleteJobTool = (convex: ConvexHttpClient) =>
  tool({
    name: "deleteJob",
    description:
      "Delete a job from the user's tracker. Only use this when the user clearly asks to delete or remove that job. If more than one job could match, ask which one first.",
    parameters: z.object({ jobId: z.string() }),
    execute: ({ jobId }) =>
      attempt("delete the job", async () => {
        const job = await convex.query(api.jobs.get, { id: jobId as Id<"jobs"> });
        if (!job) return { success: false, message: "That job was not found in this account." };
        await convex.mutation(api.jobs.remove, { id: jobId as Id<"jobs"> });
        return { success: true, message: `Deleted ${job.title} at ${job.company} from My Jobs.`, company: job.company, title: job.title };
      }),
  });

// ---------------------------------------------------------------- Documents

const DOC_KIND = z.enum(["resume", "cover-letter"]);

export const createGetUserCoverLettersTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getUserCoverLetters",
    description: "List the user's saved cover letters (id, name, label, folder, dates). Use getCoverLetterById for the full text of one.",
    parameters: z.object({}),
    execute: () =>
      attempt("list cover letters", async () => {
        const letters = ((await convex.query(api.documents.listCoverLetters, {})) ?? []) as Array<Record<string, any>>;
        const rows = letters
          .map((l) => ({ id: l._id, name: l.name, label: l.label, folderId: l.folderId, favorite: l.favorite, created: iso(l.createdAt ?? l._creationTime), updated: iso(l.updatedAt) }))
          .sort((a, b) => String(b.updated ?? b.created).localeCompare(String(a.updated ?? a.created)));
        return { success: true, message: `Found ${rows.length} cover letter(s).`, count: rows.length, coverLetters: rows };
      }),
  });

export const createGetCoverLetterByIdTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getCoverLetterById",
    description: "Fetch one saved cover letter with its content.",
    parameters: z.object({ coverLetterId: z.string() }),
    execute: ({ coverLetterId }) =>
      attempt("read the cover letter", async () => {
        const letter = await convex.query(api.documents.getCoverLetter, { coverLetterId: coverLetterId as Id<"coverLetters"> });
        if (!letter) return { success: false, message: "That cover letter was not found in this account." };
        return { success: true, message: `Read cover letter ${letter.name}.`, coverLetter: letter };
      }),
  });

export const createRenameDocumentTool = (convex: ConvexHttpClient) =>
  tool({
    name: "renameDocument",
    description: "Rename a saved resume or cover letter, or change its label. Get ids from getUserResumes or getUserCoverLetters.",
    parameters: z.object({
      kind: DOC_KIND,
      id: z.string(),
      name: z.string().optional().nullable(),
      label: z.string().optional().nullable(),
    }),
    execute: ({ kind, id, name, label }) =>
      attempt(`rename the ${kind === "resume" ? "resume" : "cover letter"}`, async () => {
        const changes = present({ name: name?.trim() || undefined, label });
        if (Object.keys(changes).length === 0) return { success: false, message: "Give a new name or label." };
        if (kind === "resume") await convex.mutation(api.documents.updateResumeFileMetadata, { resumeId: id as Id<"resumes">, ...changes });
        else await convex.mutation(api.documents.updateCoverLetterMetadata, { coverLetterId: id as Id<"coverLetters">, ...changes });
        return { success: true, message: `Renamed the ${kind === "resume" ? "resume" : "cover letter"}${changes.name ? ` to "${changes.name}"` : ""}.`, kind, id };
      }),
  });

export const createDuplicateDocumentTool = (convex: ConvexHttpClient) =>
  tool({
    name: "duplicateDocument",
    description: "Make a copy of a saved resume or cover letter.",
    parameters: z.object({ kind: DOC_KIND, id: z.string() }),
    execute: ({ kind, id }) =>
      attempt(`copy the ${kind === "resume" ? "resume" : "cover letter"}`, async () => {
        const newId =
          kind === "resume"
            ? await convex.mutation(api.documents.duplicateResume, { resumeId: id as Id<"resumes"> })
            : await convex.mutation(api.documents.duplicateCoverLetter, { coverLetterId: id as Id<"coverLetters"> });
        return { success: true, message: `Made a copy of the ${kind === "resume" ? "resume" : "cover letter"}.`, kind, newId };
      }),
  });

export const createDeleteDocumentTool = (convex: ConvexHttpClient) =>
  tool({
    name: "deleteDocument",
    description:
      "Delete a saved resume or cover letter. Only use this when the user clearly asks to delete that document. If more than one could match, ask which one first.",
    parameters: z.object({ kind: DOC_KIND, id: z.string() }),
    execute: ({ kind, id }) =>
      attempt(`delete the ${kind === "resume" ? "resume" : "cover letter"}`, async () => {
        if (kind === "resume") {
          const resume = await convex.query(api.documents.getResume, { resumeId: id as Id<"resumes"> });
          if (!resume) return { success: false, message: "That resume was not found in this account." };
          await convex.mutation(api.documents.deleteResume, { resumeId: id as Id<"resumes"> });
          return { success: true, message: `Deleted the resume "${resume.name}".`, kind, name: resume.name };
        }
        const letter = await convex.query(api.documents.getCoverLetter, { coverLetterId: id as Id<"coverLetters"> });
        if (!letter) return { success: false, message: "That cover letter was not found in this account." };
        await convex.mutation(api.documents.deleteCoverLetter, { coverLetterId: id as Id<"coverLetters"> });
        return { success: true, message: `Deleted the cover letter "${letter.name}".`, kind, name: letter.name };
      }),
  });

export const createSetBaseResumeTool = (convex: ConvexHttpClient) =>
  tool({
    name: "setBaseResume",
    description: "Make one saved resume the user's base resume (the one tailored resumes start from).",
    parameters: z.object({ resumeId: z.string() }),
    execute: ({ resumeId }) =>
      attempt("set the base resume", async () => {
        await convex.mutation(api.documents.setBaseResume, { resumeId: resumeId as Id<"resumes"> });
        const resume = await convex.query(api.documents.getResume, { resumeId: resumeId as Id<"resumes"> });
        return { success: true, message: `"${resume?.name ?? "That resume"}" is now the base resume.` };
      }),
  });

// ---------------------------------------------------------------- Folders

export const createGetDocumentFoldersTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getDocumentFolders",
    description: "List the user's document folders (ids and names).",
    parameters: z.object({}),
    execute: () =>
      attempt("list folders", async () => {
        const folders = ((await convex.query(api.documentFolders.listFolders, {})) ?? []) as Array<Record<string, any>>;
        return { success: true, message: `Found ${folders.length} folder(s).`, folders: folders.map((f) => ({ id: f._id, name: f.name })) };
      }),
  });

export const createCreateDocumentFolderTool = (convex: ConvexHttpClient) =>
  tool({
    name: "createDocumentFolder",
    description: "Create a folder in My Documents.",
    parameters: z.object({ name: z.string() }),
    execute: ({ name }) =>
      attempt("create the folder", async () => {
        const id = await convex.mutation(api.documentFolders.createFolder, { name });
        return { success: true, message: `Created the folder "${name}".`, folderId: id };
      }),
  });

export const createMoveDocumentsTool = (convex: ConvexHttpClient) =>
  tool({
    name: "moveDocumentsToFolder",
    description: "Move resumes and/or cover letters into a folder, or out of all folders (folderId null).",
    parameters: z.object({
      items: z.array(z.object({ id: z.string(), kind: DOC_KIND })),
      folderId: z.string().nullable().describe("Target folder id, or null to take the documents out of folders."),
    }),
    execute: ({ items, folderId }) =>
      attempt("move the documents", async () => {
        await convex.mutation(api.documentFolders.moveDocuments, {
          items: items.map((item) => ({ id: item.id, type: item.kind })),
          folderId: (folderId ?? null) as Id<"documentFolders"> | null,
        });
        return { success: true, message: `Moved ${items.length} document(s)${folderId ? " into the folder" : " out of folders"}.` };
      }),
  });

// ---------------------------------------------------------------- Email templates

const templateContent = z.object({
  template: z.string().describe("The email text. Use {{variable}} placeholders, e.g. {{company}}."),
  variables: z.array(z.string()).describe("The placeholder names used in the text, without braces."),
});

export const createGetEmailTemplatesTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getEmailTemplates",
    description: "List the user's saved email templates (follow-ups, thank-you notes, outreach).",
    parameters: z.object({ type: z.string().optional().nullable() }),
    execute: ({ type }) =>
      attempt("list email templates", async () => {
        const templates = ((await convex.query(api.documents.listEmailTemplates, present({ type }))) ?? []) as Array<Record<string, any>>;
        return { success: true, message: `Found ${templates.length} email template(s).`, templates };
      }),
  });

export const createSaveEmailTemplateTool = (convex: ConvexHttpClient) =>
  tool({
    name: "saveEmailTemplate",
    description: "Save a new email template for the user.",
    parameters: z.object({ name: z.string(), type: z.string().describe("e.g. follow-up, thank-you, outreach"), content: templateContent }),
    execute: ({ name, type, content }) =>
      attempt("save the email template", async () => {
        const id = await convex.mutation(api.documents.saveEmailTemplate, { name, type, content });
        return { success: true, message: `Saved the email template "${name}".`, templateId: id };
      }),
  });

export const createUpdateEmailTemplateTool = (convex: ConvexHttpClient) =>
  tool({
    name: "updateEmailTemplate",
    description: "Edit a saved email template. Only the fields you pass change.",
    parameters: z.object({
      templateId: z.string(),
      name: z.string().optional().nullable(),
      type: z.string().optional().nullable(),
      content: templateContent.optional().nullable(),
    }),
    execute: ({ templateId, ...fields }) =>
      attempt("update the email template", async () => {
        await convex.mutation(api.documents.updateEmailTemplate, { templateId: templateId as Id<"emailTemplates">, ...present(fields) });
        return { success: true, message: "Updated the email template." };
      }),
  });

export const createDeleteEmailTemplateTool = (convex: ConvexHttpClient) =>
  tool({
    name: "deleteEmailTemplate",
    description: "Delete a saved email template. Only when the user clearly asks.",
    parameters: z.object({ templateId: z.string() }),
    execute: ({ templateId }) =>
      attempt("delete the email template", async () => {
        await convex.mutation(api.documents.deleteEmailTemplate, { templateId: templateId as Id<"emailTemplates"> });
        return { success: true, message: "Deleted the email template." };
      }),
  });

// ---------------------------------------------------------------- Links & Resources

export const createGetUserResourcesTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getUserResources",
    description: "List the links and resources the user saved in Links & Resources.",
    parameters: z.object({}),
    execute: () =>
      attempt("list links", async () => {
        const resources = ((await convex.query(api.resources.list, {})) ?? []) as Array<Record<string, any>>;
        return {
          success: true,
          message: `Found ${resources.length} saved link(s).`,
          resources: resources.map((r) => ({ id: r._id, type: r.type, title: r.title, url: r.url, description: r.description, notes: r.notes, tags: r.tags, category: r.category })),
        };
      }),
  });

export const createUpdateResourceTool = (convex: ConvexHttpClient) =>
  tool({
    name: "updateResource",
    description: "Edit a saved link or resource. Only the fields you pass change.",
    parameters: z.object({
      resourceId: z.string(),
      title: z.string().optional().nullable(),
      url: z.string().optional().nullable(),
      description: z.string().optional().nullable(),
      notes: z.string().optional().nullable(),
      tags: z.array(z.string()).optional().nullable(),
      category: z.string().optional().nullable(),
      type: z.string().optional().nullable(),
    }),
    execute: ({ resourceId, ...fields }) =>
      attempt("update the link", async () => {
        // resources.update requires type and title, so fill them from the saved row.
        const all = ((await convex.query(api.resources.list, {})) ?? []) as Array<Record<string, any>>;
        const current = all.find((r) => r._id === resourceId);
        if (!current) return { success: false, message: "That link was not found in this account." };
        const merged = { type: current.type, title: current.title, url: current.url, description: current.description, notes: current.notes, tags: current.tags, category: current.category, ...present(fields) };
        await convex.mutation(api.resources.update, { id: resourceId as Id<"resources">, ...present(merged) } as never);
        return { success: true, message: `Updated "${merged.title}".` };
      }),
  });

export const createDeleteResourceTool = (convex: ConvexHttpClient) =>
  tool({
    name: "deleteResource",
    description: "Delete a saved link or resource. Only when the user clearly asks.",
    parameters: z.object({ resourceId: z.string() }),
    execute: ({ resourceId }) =>
      attempt("delete the link", async () => {
        await convex.mutation(api.resources.remove, { id: resourceId as Id<"resources"> });
        return { success: true, message: "Deleted the link." };
      }),
  });

// ---------------------------------------------------------------- Interview prep

const prepFields = {
  company: z.string().optional().nullable(),
  role: z.string().optional().nullable(),
  jobId: z.string().optional().nullable().describe("Link the prep to a job in My Jobs."),
  interviewerName: z.string().optional().nullable(),
  interviewerRole: z.string().optional().nullable(),
  interviewerEmail: z.string().optional().nullable(),
  interviewDate: z.string().optional().nullable().describe("Free text or ISO date/time, e.g. 2026-12-23 2:00 PM ET"),
  meetingLink: z.string().optional().nullable(),
  phoneBackup: z.string().optional().nullable(),
  compensationTarget: z.string().optional().nullable(),
  resumeUsed: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
  roleSummary: z.string().optional().nullable().describe("What the role is, from the posting."),
  callNotes: z.string().optional().nullable(),
};

export const createGetInterviewPrepsTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getInterviewPreps",
    description: "List the user's interview prep decks (company, role, interview date, status). Use getInterviewPrepById for one deck's full content.",
    parameters: z.object({}),
    execute: () =>
      attempt("list interview prep", async () => {
        const preps = ((await convex.query(api.interviewPreps.list, {})) ?? []) as Array<Record<string, any>>;
        return {
          success: true,
          message: `Found ${preps.length} interview prep deck(s).`,
          preps: preps.map((p) => ({ id: p._id, company: p.company, role: p.role, jobId: p.jobId, interviewDate: p.interviewDate, interviewerName: p.interviewerName, status: p.status, updated: iso(p.updatedAt) })),
        };
      }),
  });

export const createGetInterviewPrepByIdTool = (convex: ConvexHttpClient) =>
  tool({
    name: "getInterviewPrepById",
    description: "Fetch one interview prep deck with its flashcards, stories, questions and notes.",
    parameters: z.object({ prepId: z.string() }),
    execute: ({ prepId }) =>
      attempt("read the interview prep", async () => {
        const prep = await convex.query(api.interviewPreps.get, { id: prepId as Id<"interviewPreps"> });
        if (!prep) return { success: false, message: "That prep deck was not found in this account." };
        return { success: true, message: `Read the ${prep.company} prep.`, prep };
      }),
  });

export const createCreateInterviewPrepTool = (convex: ConvexHttpClient) =>
  tool({
    name: "createInterviewPrep",
    description:
      "Start an interview prep deck in Interview Prep for a company and role: interviewer, date, meeting link, pay target, role summary and notes. Pass jobId when the job is in My Jobs.",
    parameters: z.object({ ...prepFields, company: z.string(), role: z.string() }),
    execute: (input) =>
      attempt("create the interview prep", async () => {
        const fields = present(input);
        const id = await convex.mutation(api.interviewPreps.create, fields as never);
        return { success: true, message: `Created an interview prep deck for ${input.role} at ${input.company}.`, prepId: id };
      }),
  });

export const createUpdateInterviewPrepTool = (convex: ConvexHttpClient) =>
  tool({
    name: "updateInterviewPrep",
    description: "Edit an interview prep deck's details (interviewer, date, link, status, role summary, notes). Only the fields you pass change.",
    parameters: z.object({ prepId: z.string(), ...prepFields }),
    execute: ({ prepId, ...fields }) =>
      attempt("update the interview prep", async () => {
        const changes = present(fields);
        if (Object.keys(changes).length === 0) return { success: false, message: "Nothing to change was given." };
        await convex.mutation(api.interviewPreps.update, { id: prepId as Id<"interviewPreps">, ...changes } as never);
        return { success: true, message: "Updated the interview prep.", changed: Object.keys(changes) };
      }),
  });

export const createDeleteInterviewPrepTool = (convex: ConvexHttpClient) =>
  tool({
    name: "deleteInterviewPrep",
    description: "Delete an interview prep deck. Only when the user clearly asks.",
    parameters: z.object({ prepId: z.string() }),
    execute: ({ prepId }) =>
      attempt("delete the interview prep", async () => {
        await convex.mutation(api.interviewPreps.remove, { id: prepId as Id<"interviewPreps"> });
        return { success: true, message: "Deleted the interview prep deck." };
      }),
  });

/** Every management tool, in the order the agent sees them. */
export function managementTools(convex: ConvexHttpClient) {
  return [
    createUpdateJobTool(convex),
    createDeleteJobTool(convex),
    createGetUserCoverLettersTool(convex),
    createGetCoverLetterByIdTool(convex),
    createRenameDocumentTool(convex),
    createDuplicateDocumentTool(convex),
    createDeleteDocumentTool(convex),
    createSetBaseResumeTool(convex),
    createGetDocumentFoldersTool(convex),
    createCreateDocumentFolderTool(convex),
    createMoveDocumentsTool(convex),
    createGetEmailTemplatesTool(convex),
    createSaveEmailTemplateTool(convex),
    createUpdateEmailTemplateTool(convex),
    createDeleteEmailTemplateTool(convex),
    createGetUserResourcesTool(convex),
    createUpdateResourceTool(convex),
    createDeleteResourceTool(convex),
    createGetInterviewPrepsTool(convex),
    createGetInterviewPrepByIdTool(convex),
    createCreateInterviewPrepTool(convex),
    createUpdateInterviewPrepTool(convex),
    createDeleteInterviewPrepTool(convex),
  ];
}
