import {
  Agent,
  AgentInputItem,
  run,
  tool,
  user,
  assistant,
  withTrace,
} from '@openai/agents';
import { z } from "zod";
import path from "path";
import fs from "fs";
import os from "os";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { generateResumeLatex } from "@/lib/resume/generators";
import { canUseResumeTemplate, resumeTemplateMinRank } from "@/lib/templates";
import { effectivePlanId, jobLimitFor, planLimits, requiredPlanLabel, type PlanRank } from "@/convex/plans";
import { applyFactGuard, type FactGuard } from "@/lib/resume/noInventedFacts";
import { describeResumeChanges } from "@/lib/onboarding/resumeChanges";
import { mustHavesForJob, scoreMustHaves, countPdfPages, lastPageFill, type MustHaves } from "@/lib/chat/mustHaves";
import { escapeLatex, type ResumeContent } from "@/lib/resume/types";
import { latexServiceHeaders } from "@/lib/security/latexService";
import { isDocumentLimitError } from "@/convex/documentCount";
import type { Id } from "@/convex/_generated/dataModel";
import { finishWritten, tailorResume } from "@/lib/resume/tailorResume";
import { dedupeSkillsSection } from "@/lib/resume/skills";
import { scoreResume } from "@/lib/resume/scorecard";
import { matchBullet, type BulletQuestion } from "@/lib/resume/bulletQuestions";
import { fitToPages, type SelectionJob } from "@/lib/resume/bulletSelection";
import { mergeQuestions, mustHaveQuestions } from "@/lib/resume/mustHaveConfirm";
import { documentGateResult, type DocumentGateCheck } from "@/lib/chat/documentLimit";

/**
 * What this chat turn knows beyond the model's arguments: the job and base resume the
 * person attached or the model fetched. The resume tool uses it to say what changed,
 * score must-haves and link the resume to the job.
 */
export type ChatTurnContext = {
  jobIds?: string[];
  job?: { _id: string; title?: string; company?: string; description?: string; skills?: string[]; keywords?: string[] } | null;
  baseResume?: { id?: string; name?: string } | null;
};


// LaTeX escaping is the shared one (lib/resume/types.ts escapeLatex): it also strips
// control characters, which TeX can read as commands.

/** What a document save refused at the monthly limit carries (convex/documentUsage.ts). */
function limitCheckFromError(error: unknown): DocumentGateCheck | null {
  if (!isDocumentLimitError(error)) return null;
  const data = (error as { data?: { used?: number; limit?: number; planId?: string } }).data ?? {};
  return { allowed: false, reason: 'Document limit reached', used: data.used, limit: data.limit, planId: data.planId };
}

/** Gives back a held document slot. Best effort: an expired hold stops counting anyway. */
async function releaseSlot(convexClient: ConvexHttpClient, reservationId: Id<"documentUsage"> | undefined) {
  if (!reservationId) return;
  await convexClient.mutation(api.usage.releaseDocument, { reservationId }).catch(() => undefined);
}

// Helper function to format URLs
function formatUrl(url: string | null | undefined) {
    if (!url) return '';
    // Add https:// if no protocol is specified
    const formattedUrl = url.startsWith('http') ? url : `https://${url}`;
    return formattedUrl;
};
 
// Helper function to get the current time in a human readable format
function getFormattedTime() {
  const now = new Date();
  const date = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${date} ${time}`;
}

const jakeCoverLetterTemplatePath = path.join(process.cwd(), 'templates/coverletter/jakeCoverLetter.tex');

 const createResumeJakeTemplateTool = (convexClient: ConvexHttpClient, factGuard?: FactGuard, turn: ChatTurnContext = {}) => tool({
   name: 'createResumeJakeTemplate',
   description: 'Generate a professional resume. Three templates are available: "jake" (default, tech-focused), "joseph" (Calibri-style, competencies-forward) and "mar" (Times serif, centered header, categorized skills, separate internships section). Pass templateId to choose; default to the value in RESUME_TEMPLATE_PREFERENCE and do not ask the user to open a selector. Automatically saves the resume to the user\'s documents. When the resume is for a job saved in My Jobs, pass its jobId: the resume is then linked to that job. The result has `changes` (what moved, per section) and `mustHaves` (met/missing counts). After it succeeds, reply in one or two plain sentences that start with "Done." and say what you moved to the top, naming only skills and work already on the resume. Do not mention numbers, counts, must-haves, where the file is saved, or tools named only in the job posting: the app shows the file, the changes and the must-haves under your reply. The result may carry `questions` about bullets missing a number: the app shows them as a card, so do not repeat or answer them.',
   parameters: z.object({
    personalInfo: z.object({
      firstName: z.string().describe('First name of the person'),
      lastName: z.string().describe('Last name of the person'),
      email: z.string().email("Must be a valid email").describe('Email address'),
      phone: z.string().optional().nullable().describe('Phone number'),
      citizenship: z.string().optional().nullable().describe('Citizenship or work authorization'),
      location: z.string().optional().nullable().describe('Current location (city, state, country)'),
      linkedin: z.string().optional().nullable().describe('LinkedIn profile URL'),
      github: z.string().optional().nullable().describe('GitHub profile URL'),
      portfolio: z.string().optional().nullable().describe('Portfolio website URL'),
      summary: z.string().optional().nullable().describe('Professional summary/objective - 3-5 sentences rendered in a dedicated Professional Summary section at the top of the resume, right under the header'),
    }),
    experience: z.array(z.object({
      company: z.string().describe('Company name'),
      title: z.string().describe('Job title'),
      location: z.string().optional().nullable().describe('Job location'),
      date: z.string().describe('Employment dates (e.g., "Jan 2020 - Present")'),
      details: z.array(z.string()).describe('List of job responsibilities and achievements'),
    })).optional().nullable().default([]),
    education: z.array(z.object({
      name: z.string().describe('School/University name'),
      degree: z.string().describe('Degree type and field'),
      field: z.string().optional().nullable().describe('Field of study'),
      location: z.string().optional().nullable().describe('School location'),
      startDate: z.string().optional().nullable().describe('Start date'),
      endDate: z.string().describe('Graduation date or "Present"'),
      details: z.array(z.string()).optional().nullable().describe('Additional details like GPA, honors, etc.'),
    })).optional().nullable().default([]),
    projects: z.array(z.object({
      name: z.string().describe('Project name'),
      description: z.string().describe('Project description'),
      date: z.string().optional().nullable().describe('Project completion date'),
      technologies: z.array(z.string()).optional().nullable().describe('Technologies used'),
      details: z.array(z.string()).optional().nullable().describe('Additional project details'),
    })).optional().nullable().default([]),
    skills: z.object({
      technical: z.array(z.string()).optional().nullable().describe('Technical skills'),
      additional: z.array(z.string()).optional().nullable().describe('Additional skills'),
    }).optional().nullable(),
    certifications: z.array(z.object({
      name: z.string().describe('Certification name'),
      issuer: z.string().optional().nullable().describe('Issuing organization'),
      date: z.string().optional().nullable().describe('Date issued'),
      credentialId: z.string().optional().nullable().describe('Credential ID, if any'),
    })).optional().nullable().default([]).describe('Certifications - rendered in a dedicated Certifications section'),
    internships: z.array(z.object({
      company: z.string().describe('Company name'),
      title: z.string().describe('Internship title'),
      location: z.string().optional().nullable().describe('Internship location'),
      date: z.string().describe('Internship dates (e.g., "Jan 2025 - Apr 2025")'),
      details: z.array(z.string()).optional().nullable().describe('Responsibilities and achievements'),
    })).optional().nullable().describe('Mar template only: internships rendered in their own bulleted Internships section, separate from Professional Experience'),
    coreCompetencies: z.array(z.string()).optional().nullable().describe('Joseph template only: pipe-separated core competencies shown under the Core Competencies heading'),
    earlyCareer: z.array(z.object({
      title: z.string().describe('Job title'),
      company: z.string().describe('Company name'),
      location: z.string().optional().nullable().describe('Job location'),
      date: z.string().describe('Employment dates'),
    })).optional().nullable().describe('Joseph template only: compact early-career entries rendered without bullet points'),
    additionalInfo: z.object({
      interests: z.array(z.string()).optional().nullable().describe('Professional interests'),
      hobbies: z.array(z.string()).optional().nullable().describe('Relevant hobbies'),
      languages: z.array(z.string()).optional().nullable().describe('Languages spoken'),
      references: z.array(z.string()).optional().nullable().describe('References'),
    }).optional().nullable(),
    targetCompany: z.string().optional().nullable().describe('Target company name for this resume (will be included in document name)'),
    jobId: z.string().optional().nullable().describe('Convex id of the saved job (My Jobs) this resume is tailored to, when there is one'),
    templateId: z.enum(['jake', 'joseph', 'mar']).default('jake').describe('Template to use: "jake" (default, tech-focused), "joseph" (Calibri-style, competencies-forward with Core Competencies and Early Career sections) or "mar" (Times serif, centered header repeated on every page, categorized technical skills, merged Education & Certifications, separate Internships section). Use the template from RESUME_TEMPLATE_PREFERENCE.'),
  }),
  execute: async (rawInput) => {
    const input = applyFactGuard(factGuard, rawInput);
    const toolExecutionId = `tool_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const startTime = Date.now();
    // The document slot held for this generation. Confirmed by the save; given back otherwise.
    let reservationId: Id<"documentUsage"> | undefined;
    let slotConfirmed = false;
    
    try {
      // An explicit URL wins, so local dev can point at the deployed compile service
      // (same rule as lib/onboarding/server.ts).
      const LATEX_SERVICE_URL =
        process.env.LATEX_SERVICE_URL ||
        (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:8080' : undefined);
      if (!LATEX_SERVICE_URL) {
        return {
          success: false,
          error: 'LaTeX service not configured',
          message: 'LATEX_SERVICE_URL environment variable is not set.',
        };
      }

      // Hold one document slot before any AI or LaTeX work: the check and the hold are one
      // transaction, so parallel requests cannot all pass. The save confirms it.
      console.log(`[${toolExecutionId}] [RESUME_TOOL] Checking document generation limits...`);
      const canGenerate = await convexClient.mutation(api.usage.reserveDocument, { kind: 'resume' });
      reservationId = canGenerate?.reservationId;
      console.log(`[${toolExecutionId}] [RESUME_TOOL] Generation limit check`, {
        allowed: canGenerate?.allowed,
        limit: canGenerate?.limit,
        used: canGenerate?.used
      });
      
      // A limit comes back as { limitReached, used, limit, planId }: the chat route ends the
      // turn on it and the chat window shows the Upgrade button (lib/chat/documentLimit.ts).
      const blocked = documentGateResult(canGenerate, 'resume');
      if (blocked) {
        console.warn(`[${toolExecutionId}] [RESUME_TOOL] Document generation blocked`, blocked.error);
        return blocked;
      }

      const formattedTime = getFormattedTime();
      const requestedTemplateId = input.templateId || 'jake';

      // This chat tool compiles LaTeX directly and never calls
      // /api/resume/export, so the export route's tier gate does NOT cover this
      // path. This check IS the enforcement point here — removing it would open
      // every template to every tier through chat.
      //
      // It downgrades rather than refuses because in chat the model picks the
      // template, not the user: a hard failure would be a dead end for someone
      // who never asked for Mar in the first place.
      const userRank = await convexClient.query(api.usage.currentPlanRank, {});
      let templateDowngraded:
        | { requested: string; used: string; requiredPlan: string }
        | undefined;
      let templateId = requestedTemplateId;
      if (!canUseResumeTemplate(templateId, userRank as PlanRank)) {
        templateDowngraded = {
          requested: templateId,
          used: 'jake',
          requiredPlan: requiredPlanLabel(resumeTemplateMinRank(templateId)),
        };
        console.log(`[${toolExecutionId}] [RESUME_TOOL] Template over tier, falling back to jake`, templateDowngraded);
        templateId = 'jake';
      }

      /// SECTION ONE WRITER: the shared resume writer, when there is a base resume and a job
      // With a base resume and a posting, the bullets come from tailorResume (the same
      // writer and standard as onboarding and My Jobs), not from the chat model's draft.
      // It also returns questions about bullets that are missing a number. Anything it
      // returns passes through the same fact guard as the model's arguments. If it fails,
      // the chat model's own (already guarded) draft is used, as before.
      let questions: BulletQuestion[] = [];
      const writerJob = await (async () => {
        let job = turn.job ?? null;
        const wanted = input.jobId || turn.jobIds?.[0];
        if (wanted && job?._id !== wanted) {
          job = await convexClient.query(api.jobs.get, { id: wanted as any }).catch(() => null) as any;
        }
        return job;
      })().catch(() => null);
      const writerBase = factGuard?.source && typeof factGuard.source === 'object' ? (factGuard.source as Record<string, any>) : null;
      // The job's must-haves, extracted once and stored on the job. The shared writer ranks
      // bullets by them, and the summary below scores the final page against them.
      let mustHaveTerms: string[] | null = null;
      const termsFor = async (job: any): Promise<string[]> => {
        if (mustHaveTerms) return mustHaveTerms;
        mustHaveTerms = await mustHavesForJob(job, job?._id
          ? (list, key) => convexClient.mutation(api.jobs.setMustHaves, { id: job._id as any, mustHaves: list, mustHavesKey: key })
          : undefined).catch(() => [] as string[]);
        return mustHaveTerms;
      };
      // Set when the shared writer tailored this resume: the selection it ranked against.
      let selectJob: SelectionJob | null = null;
      let pageLimit = 2;
      if (writerBase && writerJob?.description?.trim()) {
        try {
          // The same selection as every other tailor path (lib/resume/bulletSelection.ts):
          // the writer gets the 3 best bullets per role and only the jobs and projects that match.
          const select: SelectionJob = {
            title: writerJob.title,
            description: writerJob.description,
            skills: writerJob.skills,
            keywords: writerJob.keywords,
            mustHaves: await termsFor(writerJob),
          };
          const tailored = await tailorResume({
            baseContent: writerBase,
            company: writerJob.company || input.targetCompany || '',
            role: writerJob.title || '',
            jobDescription: writerJob.description,
            premium: (userRank as number) >= 1,
            select,
          });
          if (tailored?.resume && typeof tailored.resume === 'object') {
            // The chat's own guard pass rebuilds jobs from the full base (every job, and base
            // bullets past the writer's count), so the result is scoped back to what the writer
            // was given, deduped and capped exactly as the tailor path does (finishWritten).
            const reguarded = applyFactGuard(factGuard, { ...tailored.resume } as any) as Record<string, any>;
            const written = finishWritten({
              baseContent: writerBase,
              writerContent: tailored.selection?.active ? tailored.selection.content : writerBase,
              written: tailored.resume,
              guarded: reguarded,
              selection: tailored.selection,
              confirmedSkills: tailored.confirmedSkills,
              posting: writerJob.description,
            }).resume as Record<string, any>;
            const personalInfo = { ...(input.personalInfo ?? {}), ...(written.personalInfo ?? {}) };
            if (personalInfo.firstName && personalInfo.lastName) {
              Object.assign(input, written, {
                personalInfo,
                jobId: input.jobId ?? writerJob._id,
                targetCompany: input.targetCompany ?? writerJob.company,
                templateId: input.templateId,
              });
              questions = tailored.questions ?? [];
              selectJob = select;
              pageLimit = tailored.selection?.pages ?? 2;
            }
          }
        } catch (e) {
          console.error(`[${toolExecutionId}] [RESUME_TOOL] shared writer failed, using the chat draft`, e instanceof Error ? e.message.slice(0, 160) : e);
        }
      }

      // The chat model's own draft gets the same skills cleanup as the shared writer's output.
      if ((input as any).skills) (input as any).skills = dedupeSkillsSection((input as any).skills);

      /// SECTION PDF GENERATION (LaTeX service)

      // One compile. A failure carries the tool result to return.
      let compileFailure: Record<string, unknown> | null = null;
      const compile = async (content: Record<string, any>): Promise<Uint8Array> => {
        const uniqueId = Date.now().toString(36) + Math.random().toString(36).slice(2);
        console.log(`[${toolExecutionId}] [RESUME_TOOL] Calling LaTeX compilation service...`);
        const compileResponse = await fetch(`${LATEX_SERVICE_URL}/compile`, {
          method: 'POST',
          headers: latexServiceHeaders(),
          body: JSON.stringify({
            latex: generateResumeLatex(content as any, templateId),
            filename: `resume-${uniqueId}`,
          }),
        });

        if (!compileResponse.ok) {
          const errorData = await compileResponse.json().catch(() => ({}));
          const log = typeof errorData.log === 'string' ? errorData.log : '';
          // The compiler log stays in the server log: it can echo the template and input.
          console.error(`[${toolExecutionId}] [RESUME_TOOL] LaTeX service error`, {
            status: compileResponse.status,
            error: typeof errorData.error === 'string' ? errorData.error.slice(0, 300) : undefined,
            log: log.slice(-2000),
          });
          compileFailure = {
            success: false,
            error: 'LaTeX compilation failed',
            message: 'LaTeX compilation failed. The PDF could not be generated.',
          };
          throw new Error('compile failed');
        }

        const { pdfBase64 } = await compileResponse.json();
        if (!pdfBase64) {
          compileFailure = {
            success: false,
            error: 'LaTeX service did not return a PDF',
            message: 'LaTeX compilation succeeded but no PDF was returned.',
          };
          throw new Error('no pdf');
        }
        return new Uint8Array(Buffer.from(pdfBase64, 'base64'));
      };

      // A resume the shared writer tailored gets the same rendered-page guard as every other
      // tailor path: past the page limit, the weakest bullets go and it compiles again.
      let pdfBytes: Uint8Array;
      let pageCount: number | undefined;
      try {
        if (selectJob) {
          const fit = await fitToPages(input as Record<string, any>, { job: selectJob, pages: pageLimit, render: compile, count: countPdfPages, fill: lastPageFill });
          if (fit.trimmed.length || fit.refilled.length) {
            (input as any).experience = fit.content.experience;
            (input as any).projects = fit.content.projects;
            questions = questions.filter((q) => {
              const item = (input as any)[q.section]?.[q.index];
              return !!item && !!matchBullet(item, q.bullet);
            });
          }
          pdfBytes = fit.pdf;
          pageCount = fit.pages;
        } else {
          pdfBytes = await compile(input as Record<string, any>);
        }
      } catch (e) {
        if (compileFailure) return compileFailure;
        throw e;
      }

      const pdfBuffer = Buffer.from(pdfBytes);
      console.log(`[${toolExecutionId}] [RESUME_TOOL] PDF received from service`, { pdfSize: pdfBuffer.length });

      /// SECTION AUTO-SAVE TO CONVEX
      
      console.log(`[${toolExecutionId}] [RESUME_TOOL] Starting auto-save to Convex...`);
      // Hoisted so the tool result can hand the client a storage id to download
      // from, instead of shipping the whole PDF back through the model's context.
      let savedStorageId: string | undefined;
      let savedResumeId: string | undefined;
      let savedResumeName: string | undefined;

      /// SECTION TAILORING: what changed, must-haves, which job
      // The job: the one the model named, else the one attached to this turn, else the
      // one the model read this turn. A job id that fails to load is simply no job.
      const tailoring = await (async () => {
        let job = turn.job ?? null;
        const wanted = input.jobId || turn.jobIds?.[0];
        if (wanted && job?._id !== wanted) {
          job = await convexClient.query(api.jobs.get, { id: wanted as any }).catch(() => null) as any;
        }
        const base = factGuard?.source && typeof factGuard.source === 'object' ? (factGuard.source as Partial<ResumeContent>) : null;
        const role = job?.title || input.targetCompany || 'this role';
        const diff = base ? describeResumeChanges(base, input as Partial<ResumeContent>, { role }) : null;
        let mustHaves: MustHaves | undefined;
        if (job && base) {
          // Terms come from the posting (what the job needs). They are scored on the final
          // page, which has passed the fact guard against the person's own resume: the
          // posting is never evidence about the candidate.
          // Stored on the job after the first extraction, so every run scores the same list.
          const terms = await termsFor(job);
          if (terms.length) {
            mustHaves = scoreMustHaves(terms, input);
            // A must-have the person's resume does not show at all is asked about, never written.
            if (selectJob) {
              const notOnBase = scoreMustHaves(terms, base).missing;
              // Must-have questions take the slots first; the writer's number questions fill the rest.
              questions = mergeQuestions(mustHaveQuestions({ content: input as Record<string, any>, terms: notOnBase, resumeText: JSON.stringify(base) }), questions);
            }
          }
        }
        const pages = pageCount ?? (await countPdfPages(pdfBuffer));
        return {
          ...(job?._id ? { jobId: job._id as any, jobTitle: job.title, jobCompany: job.company } : {}),
          ...(turn.baseResume?.id ? { baseResumeId: turn.baseResume.id as any } : {}),
          ...(turn.baseResume?.name ? { baseResumeName: turn.baseResume.name } : {}),
          ...(pages ? { pages } : {}),
          changes: diff?.changes ?? [],
          ...(diff ? { marks: diff.marks } : {}),
          ...(mustHaves ? { mustHaves } : {}),
        };
      })().catch((e) => {
        console.error(`[${toolExecutionId}] [RESUME_TOOL] tailoring summary failed`, e instanceof Error ? e.message : e);
        return { changes: [] as { section: string; title: string; note: string }[] } as any;
      });
      let linkedToJob = false;
      try {
        // Get upload URL from Convex
        console.log(`[${toolExecutionId}] [RESUME_TOOL] Getting upload URL...`);
        const uploadUrl = await convexClient.mutation(api.documents.generateUploadUrl);
        console.log(`[${toolExecutionId}] [RESUME_TOOL] Upload URL obtained`, { 
          hasUrl: !!uploadUrl,
          urlLength: uploadUrl?.length || 0 
        });
        
        // Convert Buffer to Blob for upload
        const pdfBlob = new Blob([new Uint8Array(pdfBuffer)], { type: 'application/pdf' });
        
        // Upload PDF to Convex storage
        console.log(`[${toolExecutionId}] [RESUME_TOOL] Uploading PDF to Convex storage...`);
        const uploadStartTime = Date.now();
        const uploadResponse = await fetch(uploadUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/pdf' },
          body: pdfBlob,
        });
        const uploadDuration = Date.now() - uploadStartTime;
        
        console.log(`[${toolExecutionId}] [RESUME_TOOL] Upload response`, {
          ok: uploadResponse.ok,
          status: uploadResponse.status,
          statusText: uploadResponse.statusText,
          duration: `${uploadDuration}ms`
        });
        
        if (uploadResponse.ok) {
          const { storageId } = await uploadResponse.json();
          savedStorageId = storageId;
          console.log(`[${toolExecutionId}] [RESUME_TOOL] PDF uploaded successfully`, { storageId });
          
          // Save resume to database
          const now = new Date();
          const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }); // e.g. "Jun 10, 24"
          
          // Include company name in resume title if provided
          const companySuffix = input.targetCompany ? ` - ${input.targetCompany}` : '';
          const resumeName = `${input.personalInfo.firstName} ${input.personalInfo.lastName} Resume${companySuffix} (${formattedTime})`;
          
          const { jobId: _jobId, ...resumeContent } = input;
          const saveArgs = {
            name: resumeName,
            fileId: storageId,
            fileName: `resume-${input.personalInfo.firstName}-${input.personalInfo.lastName}-${formattedTime}.pdf`,
            fileSize: pdfBuffer.length,
            content: resumeContent,
            template: templateId,
          };
          // The save confirms the held slot in the usage ledger (convex/documentUsage.ts).
          const counted = { ...saveArgs, ...(reservationId ? { reservationId } : {}) };
          try {
            savedResumeId = await convexClient.mutation(api.documents.saveGeneratedResumeWithFile, { ...counted, tailoring });
          } catch (e) {
            if (isDocumentLimitError(e)) throw e;
            // Only retry when the deployment rejected the `tailoring` argument itself. Any other
            // failure (network, timeout) may have committed the first save; retrying it would
            // save the resume twice and charge the quota twice.
            const msg = e instanceof Error ? e.message : String(e);
            if (!/ArgumentValidationError|extra field|Object contains extra field/i.test(msg)) throw e;
            console.warn(`[${toolExecutionId}] [RESUME_TOOL] saving without tailoring field`, e instanceof Error ? e.message.slice(0, 160) : e);
            savedResumeId = await convexClient.mutation(api.documents.saveGeneratedResumeWithFile, counted);
          }
          slotConfirmed = true;
          savedResumeName = resumeName;

          // Link the resume to its job in My Jobs (the "Resume used" field).
          if (tailoring.jobId) {
            linkedToJob = await convexClient
              .mutation(api.jobs.update, { id: tailoring.jobId, resumeUsed: resumeName })
              .then(() => true)
              .catch(() => false);
          }
          
        } else {
          console.error(`[${toolExecutionId}] [RESUME_TOOL] Upload failed`, {
            status: uploadResponse.status,
          });
        }
      } catch (saveError) {
        // Over the monthly limit at save time (the hold expired or was never taken): the
        // same limit result as the check, and the PDF is not handed out.
        const limited = limitCheckFromError(saveError);
        if (limited) return documentGateResult(limited, 'resume');
        console.error(`[${toolExecutionId}] [RESUME_TOOL] Failed to auto-save resume`, {
          error: saveError instanceof Error ? saveError.name : "Error",
        });
      }

      // An unsaved resume is not handed out: its file can only be downloaded through a
      // saved row (convex/documents.ts getFileUrl), and only a save counts it.
      if (!savedResumeId) {
        return {
          success: false,
          error: 'Resume could not be saved',
          message: 'The resume could not be saved. Try again.',
        };
      }

      /// SECTION RETURN RESULT
      
      // Clean up temp folder before returning
      try {
        const tempDir = path.join(os.tmpdir(), 'jobkompass-resume');
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch (cleanupError) {
        console.error(`[${toolExecutionId}] [RESUME_TOOL] Error cleaning up temp folder:`, cleanupError);
      }
      
      // Return LaTeX sections, and the full tex
      return {
        success: true,
        message: 'Resume generated and saved successfully',
        // The PDF itself is deliberately NOT returned. It was ~55k characters of
        // base64 (~14k tokens) injected into the model's context on every
        // generation. The client downloads it from storage instead.
        storageId: savedStorageId,
        resumeId: savedResumeId,
        fileName: `resume-${input.personalInfo.firstName}-${input.personalInfo.lastName}--${formattedTime}.pdf`,
        texFileName: `resume-${input.personalInfo.firstName}-${input.personalInfo.lastName}--${formattedTime}.tex`,
        // sections: {
        //   headerContent,
        //   educationContent,
        //   experienceContent,
        //   projectsContent,
        //   skillsContent
        // },
        documentType: 'resume',
        resumeName: savedResumeName,
        seconds: Math.max(1, Math.round((Date.now() - startTime) / 1000)),
        tailoring,
        linkedToJob,
        // Questions are only useful against a saved resume: answers rewrite that document.
        // The answers route rewrites from the saved base resume, so a resume written from
        // pasted text (no base id) gets no questions.
        questions: savedResumeId && tailoring.baseResumeId ? questions : [],
        scorecard: scoreResume(input as Record<string, any>, tailoring.mustHaves ? { mustHaves: tailoring.mustHaves } : undefined),
        ...(templateDowngraded ? { templateDowngraded } : {}),
      };
    } catch (error) {
      const totalDuration = Date.now() - startTime;
      console.error(`[${toolExecutionId}] [RESUME_TOOL] Resume generation error`, {
        error: error instanceof Error ? error.name : "Error",
        totalDuration: `${totalDuration}ms`,
      });
      // Clean up temp folder even on error
      try {
        const tempDir = path.join(os.tmpdir(), 'jobkompass-resume');
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch (cleanupError) {
        console.error('Error cleaning up temp folder:', cleanupError);
      }
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        message: 'Failed to generate resume'
      };
    } finally {
      if (!slotConfirmed) await releaseSlot(convexClient, reservationId);
    }
  },
});

// Cover Letter Generation Tool - Jake Template Style
const createCoverLetterJakeTemplateTool = (convexClient: ConvexHttpClient, factGuard?: FactGuard, turn: ChatTurnContext = {}) => tool({
  name: 'createCoverLetterJakeTemplate',
  description: 'Generate a professional cover letter using the Jake LaTeX template style. This tool creates a well-formatted cover letter tailored for the specific job and company. Automatically saves the cover letter to the user\'s documents.',
  parameters: z.object({
    personalInfo: z.object({
      firstName: z.string().describe('First name of the applicant'),
      lastName: z.string().describe('Last name of the applicant'),
      email: z.string().email("Must be a valid email").describe('Email address'),
      phone: z.string().optional().nullable().describe('Phone number'),
      location: z.string().optional().nullable().describe('City, State or full address'),
    }),
    jobInfo: z.object({
      company: z.string().describe('Name of the company applying to'),
      position: z.string().describe('Job title/position applying for'),
      hiringManagerName: z.string().optional().nullable().describe('Name of the hiring manager (if known)'),
      companyAddress: z.string().optional().nullable().describe('Company address (if known)'),
    }),
    letterContent: z.object({
      openingParagraph: z.string().describe('Opening paragraph introducing yourself and expressing interest in the position. Should mention how you found the job and why you\'re excited about it.'),
      bodyParagraphs: z.array(z.string()).describe('Body paragraphs highlighting your relevant experience, skills, and achievements. Each paragraph should focus on specific qualifications that match the job requirements.'),
      closingParagraph: z.string().describe('Closing paragraph summarizing your interest, thanking them for their consideration, and expressing enthusiasm for next steps.'),
    }),
  }),
  execute: async (rawInput) => {
    const input = applyFactGuard(factGuard, rawInput);
    // The document slot held for this letter. Confirmed by the save; given back otherwise.
    let reservationId: Id<"documentUsage"> | undefined;
    let slotConfirmed = false;
    try {
      // Hold one document slot before the LaTeX work (check and hold in one transaction).
      const canGenerate = await convexClient.mutation(api.usage.reserveDocument, { kind: 'coverLetter' });
      reservationId = canGenerate?.reservationId;
      const blocked = documentGateResult(canGenerate, 'cover letter');
      if (blocked) return blocked;

      // get the time in a human readable format
      const formattedTime = getFormattedTime();

      /// SECTION FILE SETUP
      const templatePath = jakeCoverLetterTemplatePath;
      if (!fs.existsSync(templatePath)) {
        throw new Error(`LaTeX template not found at ${templatePath}`);
      }

      let latexTemplate = fs.readFileSync(templatePath, 'utf-8');

      /// SECTION COVER LETTER CONTENT GENERATION

      // Build header
      const fullName = `${escapeLatex(input.personalInfo.firstName)} ${escapeLatex(input.personalInfo.lastName)}`;
      const contactParts = [];
      contactParts.push(escapeLatex(input.personalInfo.email));
      if (input.personalInfo.phone) {
        contactParts.push(escapeLatex(input.personalInfo.phone));
      }
      if (input.personalInfo.location) {
        contactParts.push(escapeLatex(input.personalInfo.location));
      }
      const contactLine = contactParts.join(' $|$ ');

      // Replace header
      // Function replacers throughout: a string replacement would expand "$&", "$'" and
      // "$`" in the user's text into pieces of the template.
      const header = `\\begin{center}\n    \\textbf{\\Huge \\scshape ${fullName}} \\\\ \\vspace{1pt}\n    \\small ${contactLine}\n\\end{center}`;
      latexTemplate = latexTemplate.replace(/\\begin{center}[\s\S]*?\\end{center}/, () => header);

      // Replace date
      const today = new Date().toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      });
      latexTemplate = latexTemplate.replace('{{DATE}}', () => escapeLatex(today));

      // Replace recipient info
      const hiringManagerName = input.jobInfo.hiringManagerName || 'Hiring Manager';
      latexTemplate = latexTemplate.replace('{{HIRING_MANAGER_NAME}}', () => escapeLatex(hiringManagerName));
      latexTemplate = latexTemplate.replace('{{COMPANY_NAME}}', () => escapeLatex(input.jobInfo.company));
      latexTemplate = latexTemplate.replace('{{COMPANY_ADDRESS}}', () => (input.jobInfo.companyAddress ? escapeLatex(input.jobInfo.companyAddress) : ''));

      // Replace salutation
      const salutation = input.jobInfo.hiringManagerName 
        ? `${escapeLatex(input.jobInfo.hiringManagerName)}`
        : 'Hiring Manager';
      latexTemplate = latexTemplate.replace('{{SALUTATION}}', () => salutation);

      // Replace paragraphs
      latexTemplate = latexTemplate.replace('{{OPENING_PARAGRAPH}}', () => escapeLatex(input.letterContent.openingParagraph));
      
      const bodyContent = input.letterContent.bodyParagraphs
        .map(para => escapeLatex(para))
        .join('\n\n');
      latexTemplate = latexTemplate.replace('{{BODY_PARAGRAPHS}}', () => bodyContent);
      
      latexTemplate = latexTemplate.replace('{{CLOSING_PARAGRAPH}}', () => escapeLatex(input.letterContent.closingParagraph));

      // Replace signature name
      latexTemplate = latexTemplate.replace('{{YOUR NAME}}', () => fullName);

      /// SECTION PDF GENERATION (LaTeX service)
      
      const LATEX_SERVICE_URL =
        process.env.LATEX_SERVICE_URL ||
        (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:8080' : undefined);
      if (!LATEX_SERVICE_URL) {
        return {
          success: false,
          error: 'LaTeX service not configured',
          message: 'LATEX_SERVICE_URL environment variable is not set.',
        };
      }

      const uniqueId = Date.now().toString(36) + Math.random().toString(36).slice(2);
      const compileResponse = await fetch(`${LATEX_SERVICE_URL}/compile`, {
        method: 'POST',
        headers: latexServiceHeaders(),
        body: JSON.stringify({
          latex: latexTemplate,
          filename: `coverletter-${uniqueId}`,
        }),
      });

      if (!compileResponse.ok) {
        const errorData = await compileResponse.json().catch(() => ({}));
        // The compiler output stays in the server log: it can echo the template and input.
        console.error('[COVER_LETTER_TOOL] LaTeX service error', {
          status: compileResponse.status,
          error: typeof errorData.error === 'string' ? errorData.error.slice(0, 300) : undefined,
          log: typeof errorData.log === 'string' ? errorData.log.slice(-2000) : undefined,
        });
        return {
          success: false,
          error: 'LaTeX compilation failed',
          message: 'LaTeX compilation failed. The PDF could not be generated.',
        };
      }

      const { pdfBase64 } = await compileResponse.json();
      if (!pdfBase64) {
        return {
          success: false,
          error: 'LaTeX service did not return a PDF',
          message: 'LaTeX compilation succeeded but no PDF was returned.',
        };
      }

      const pdfBuffer = Buffer.from(pdfBase64, 'base64');

      /// SECTION AUTO-SAVE TO CONVEX
      
      let coverStorageId: string | undefined;
      let coverName: string | undefined;
      try {
        const uploadUrl = await convexClient.mutation(api.documents.generateUploadUrl);
        const pdfBlob = new Blob([new Uint8Array(pdfBuffer)], { type: 'application/pdf' });
        
        const uploadResponse = await fetch(uploadUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/pdf' },
          body: pdfBlob,
        });
        
        if (uploadResponse.ok) {
          const { storageId } = await uploadResponse.json();
          coverStorageId = storageId;
          
          // Include company name in cover letter title
          const companySuffix = input.jobInfo?.company ? ` - ${input.jobInfo.company}` : '';
          const coverLetterName = `${input.personalInfo.firstName} ${input.personalInfo.lastName} Cover Letter${companySuffix} (${formattedTime})`;
          
          // The save confirms the held slot in the usage ledger (convex/documentUsage.ts).
          await convexClient.mutation(api.documents.saveGeneratedCoverLetterWithFile, {
            name: coverLetterName,
            fileId: storageId,
            fileName: `coverletter-${input.personalInfo.firstName}-${input.personalInfo.lastName}-${formattedTime}.pdf`,
            fileSize: pdfBuffer.length,
            content: input,
            template: 'jake',
            ...(reservationId ? { reservationId } : {}),
          });
          slotConfirmed = true;
          coverName = coverLetterName;
          // Link the letter to its job in My Jobs (the "Cover letter" field).
          const jobId = turn.job?._id || turn.jobIds?.[0];
          if (jobId) {
            await convexClient.mutation(api.jobs.update, { id: jobId as any, coverLetterUsed: coverLetterName }).catch(() => undefined);
          }
        }
      } catch (saveError) {
        const limited = limitCheckFromError(saveError);
        if (limited) return documentGateResult(limited, 'cover letter');
        console.error('Failed to auto-save cover letter:', saveError instanceof Error ? saveError.message.slice(0, 200) : saveError);
      }

      // A letter that was not saved is not counted, so its PDF is not handed out either.
      if (!slotConfirmed) {
        return {
          success: false,
          error: 'Cover letter could not be saved',
          message: 'The cover letter could not be saved. Try again.',
        };
      }

      /// SECTION RETURN RESULT
      
      // Clean up temp folder before returning
      try {
        const tempDir = path.join(os.tmpdir(), 'jobkompass-coverletter');
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch (cleanupError) {
        console.error('Error cleaning up temp folder:', cleanupError);
      }
      
      return {
        success: true,
        message: 'Cover letter generated and saved successfully',
        // textContent: latexTemplate,
        pdfBase64: pdfBase64,
        storageId: coverStorageId,
        coverLetterName: coverName,
        fileName: `coverletter-${input.personalInfo.firstName}-${input.personalInfo.lastName}--${formattedTime}.pdf`,
        documentType: 'cover-letter',
      };
    } catch (error) {
      console.error('Cover letter generation error:', error);
      // Clean up temp folder even on error
      try {
        const tempDir = path.join(os.tmpdir(), 'jobkompass-coverletter');
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch (cleanupError) {
        console.error('Error cleaning up temp folder:', cleanupError);
      }
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        message: 'Failed to generate cover letter'
      };
    } finally {
      if (!slotConfirmed) await releaseSlot(convexClient, reservationId);
    }
  },
});

// Add to Resources Tool
const createAddToResourcesTool = (convexClient: ConvexHttpClient) =>
  tool({
    name: "addResourceToLibrary",
    description:
      "Save a resource (link, document, or note) to the user's JobKompass library so they can revisit it later.",
    parameters: z.object({
      title: z.string().min(1, "Provide a descriptive title for the resource."),
      url: z
        .string()
        .min(1, "Provide a valid URL for the resource.")
        .describe("Full URL for the resource the user wants to save."),
      description: z
        .string()
        .optional()
        .nullable()
        .describe("Short summary or context for why this resource matters."),
      notes: z
        .string()
        .optional()
        .nullable()
        .describe("Any extra notes the assistant wants to attach."),
      tags: z
        .array(z.string())
        .optional()
        .nullable()
        .describe("Categorize the resource with keywords (e.g. interview, resume)."),
      category: z
        .string()
        .optional()
        .nullable()
        .describe("High-level category to group this resource (e.g. articles, templates)."),
      type: z
        .string()
        .optional()
        .nullable()
        .describe("Resource type slug. Defaults to 'resource'."),
    }),
    execute: async (input) => {
      const {
        title,
        url,
        description,
        notes,
        tags,
        category,
        type,
      } = input;

      try {
        // Saved as the signed-in caller: resources.add reads the user from the session.
        const resourceId = await convexClient.mutation(api.resources.add, {
          type: type ?? "resource",
          title,
          url,
          description: description ?? undefined,
          notes: notes ?? undefined,
          tags: tags ?? undefined,
          category: category ?? undefined,
        });

        return {
          success: true,
          message: "Resource saved to the user's library.",
          resourceId,
        };
      } catch (error) {
        console.error("Failed to add resource via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message:
            errorMessage.toLowerCase().includes("not authenticated")
              ? "Please sign in to save resources to your library."
              : "Failed to add the resource. Try again once you're signed in.",
          error: errorMessage,
        };
      }
    },
  });

// Get User's Resumes Tool
const createGetUserResumesTool = (convexClient: ConvexHttpClient) =>
  tool({
    name: "getUserResumes",
    description:
      "List the resumes in the user's library as compact rows: id, name, label, tags, template, folder, dates, and which base resume and job a tailored resume came from. Most recently updated first. Use getResumeById for one resume's full content.",
    parameters: z.object({}),
    execute: async () => {
      try {
        const resumes = ((await convexClient.query(api.documents.listResumes)) ?? []) as Array<Record<string, any>>;
        // Rows only, never content: a user with dozens of resumes would otherwise send
        // hundreds of thousands of tokens and the model rejects the whole turn.
        const day = (ms: unknown) => (typeof ms === "number" ? new Date(ms).toISOString().slice(0, 10) : undefined);
        const rows = resumes.map((r) => ({
          id: r._id,
          name: r.name,
          label: r.label,
          tags: r.tags,
          template: r.template,
          folderId: r.folderId,
          favorite: r.isFavorite,
          uploadedFile: r.fileName,
          tailoredFrom: r.tailoredFrom,
          created: day(r.createdAt ?? r._creationTime),
          updated: day(r.updatedAt),
        }));

        return {
          success: true,
          message: `Found ${rows.length} resume(s) in the user's library, most recently updated first. Use getResumeById for one resume's content.`,
          resumes: rows,
          count: rows.length,
        };
      } catch (error) {
        console.error("Failed to fetch resumes via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message:
            errorMessage.toLowerCase().includes("not authenticated")
              ? "Please sign in to view your resumes."
              : "Failed to fetch resumes. Try again once you're signed in.",
          error: errorMessage,
        };
      }
    },
  });

// Get User's Jobs Tool
const createGetUserJobsTool = (convexClient: ConvexHttpClient) =>
  tool({
    name: "getUserJobs",
    description:
      "Fetch the user's job tracker (My Jobs) as compact rows: id, company, title, status, dateApplied, added date, pay, link, notes. Filter by status, e.g. status Applied for 'my applied jobs'. For 'last N applied' order by dateApplied, falling back to the added date. Use getJobById for a job's full posting text.",
    parameters: z.object({
      status: z
        .enum(["Interested", "Applied", "Follow Up", "Callback", "Interviewing", "Offered", "Rejected"])
        .optional()
        .nullable()
        .describe("Filter jobs by status. If not provided, returns all jobs."),
    }),
    execute: async (input) => {
      const { status } = input;

      try {
        const jobs = await convexClient.query(api.jobs.list);
        
        // Filter by status if provided
        const filteredJobs = status 
          ? jobs?.filter((job: any) => job.status === status)
          : jobs;
        
        // Compact rows, most recently added first. Full posting text comes from getJobById.
        const day = (ms: unknown) => (typeof ms === "number" ? new Date(ms).toISOString().slice(0, 10) : undefined);
        const rows = [...(filteredJobs ?? [])]
          .sort((a: any, b: any) => (b.createdAt ?? b._creationTime ?? 0) - (a.createdAt ?? a._creationTime ?? 0))
          .map((job: any) => ({
            id: job._id,
            company: job.company,
            title: job.title,
            status: job.status,
            dateApplied: job.dateApplied,
            added: day(job.createdAt ?? job._creationTime),
            updated: day(job.updatedAt),
            compensation: job.compensation,
            link: job.link,
            notes: job.notes,
            interviewed: job.interviewed,
            resumeUsed: job.resumeUsed,
            coverLetterUsed: job.coverLetterUsed,
          }));
        return {
          success: true,
          message: status 
            ? `Found ${rows.length} job(s) with status "${status}", most recently added first. dateApplied is set by the user and can be missing; "added" is when the job was saved.`
            : `Found ${rows.length} job(s) in the user's tracker, most recently added first.`,
          jobs: rows,
          count: rows.length,
        };
      } catch (error) {
        console.error("Failed to fetch jobs via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message:
            errorMessage.toLowerCase().includes("not authenticated")
              ? "Please sign in to view your jobs."
              : "Failed to fetch jobs. Try again once you're signed in.",
          error: errorMessage,
        };
      }
    },
  });

// TODO
const createAddToJobsTool = (convexClient: ConvexHttpClient) =>
  tool({
    name: "addJobToTracker",
    description:
      "Add a job opportunity to the user's JobKompass tracker so they can follow up later.",
    parameters: z.object({
      company: z.string().min(1, "Provide the company name."),
      title: z.string().min(1, "Provide the job title."),
      link: z
        .string()
        .optional()
        .nullable()
        .describe("Full URL for the job posting."),
      status: z
        .enum(["Interested", "Applied", "Follow Up", "Callback", "Interviewing", "Offered", "Rejected"])
        .default("Interested")
        .describe("Job status (Interested, Applied, Follow Up, Callback, Interviewing, Offered, Rejected). Defaults to 'Interested'."),
      compensation: z
        .string()
        .optional()
        .nullable()
        .describe("Salary range or compensation details (e.g., '$100k-$150k', '€60k', 'Competitive')."),
      keywords: z
        .array(z.string())
        .optional()
        .nullable()
        .describe("List of keywords associated with the job."),
      skills: z
        .array(z.string())
        .optional()
        .nullable()
        .describe("Skills required or relevant to the job."),
      description: z
        .string()
        .optional()
        .nullable()
        .describe("Short summary or description of the job."),
      dateApplied: z
        .string()
        .optional()
        .nullable()
        .describe("Date the user applied, if applicable."),
      interviewed: z
        .boolean()
        .optional()
        .nullable()
        .describe("Has the user interviewed for this role?"),
      easyApply: z
        .string()
        .optional()
        .nullable()
        .describe("Platform used for easy apply, if any."),
      resumeUsed: z
        .string()
        .optional()
        .nullable()
        .describe("Which resume version was used."),
      coverLetterUsed: z
        .string()
        .optional()
        .nullable()
        .describe("Which cover letter (if any) was used."),
      notes: z
        .string()
        .optional()
        .nullable()
        .describe("Additional notes to remember about the job."),
      userId: z
        .string()
        .optional()
        .nullable()
        .describe("Convex user identifier. Optional (unused when the request is authenticated)."),
      username: z
        .string()
        .optional()
        .nullable()
        .describe("Username to associate with the job. Optional (unused when authenticated)."),
    }),
    execute: async (input) => {
      const {
        company,
        title,
        link,
        status,
        compensation,
        keywords,
        skills,
        description,
        dateApplied,
        interviewed,
        easyApply,
        resumeUsed,
        coverLetterUsed,
        notes,
      } = input;

      try {

        // THIS IS GIVING ERRORS
        const canAdd = await convexClient.query(api.usage.canAddJob, {});
        if (!canAdd?.allowed) {
          return {
            success: false,
            message:
              canAdd.subscriptionStatus === "inactive"
                ? `Your subscription isn’t active right now, so you’re currently limited to the Free plan (${canAdd.limit ?? 10} jobs).`
                : `Your job tracker is full for your ${canAdd.planLabel ?? "current"} plan (${canAdd.limit ?? 10} jobs).` +
                  (canAdd.upgradeSuggestion ? ` ${canAdd.upgradeSuggestion}` : ""),
            error: "Job limit reached",
            limitReached: true,
          };
        }

        // Saved as the signed-in caller: jobs.add reads the user from the session and
        // enforces the plan's job limit itself.
        const jobId = await convexClient.mutation(api.jobs.add, {
          company,
          title,
          link: link ?? "",
          status: status ?? "Interested",
          compensation: compensation ?? undefined,
          keywords: keywords ?? undefined,
          skills: skills ?? undefined,
          description: description ?? undefined,
          dateApplied: dateApplied ?? undefined,
          interviewed: interviewed ?? undefined,
          easyApply: easyApply ?? undefined,
          resumeUsed: resumeUsed ?? undefined,
          coverLetterUsed: coverLetterUsed ?? undefined,
          notes: notes ?? undefined,
        });

        return {
          success: true,
          message: "Job saved to the user's tracker.",
          jobId,
        };
      } catch (error) {
        console.error("Failed to add job via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message:
            errorMessage.toLowerCase().includes("not authenticated")
              ? "Please sign in to save jobs to your tracker."
              : "Failed to add the job. Try again once you're signed in.",
          error: errorMessage,
        };
      }
    },
  });

// Get Specific Resume by ID Tool
const createGetResumeByIdTool = (convexClient: ConvexHttpClient, factGuard?: FactGuard, turn: ChatTurnContext = {}) =>
  tool({
    name: "getResumeById",
    description:
      "Fetch a specific resume by its ID to get detailed information about it. Use this when the user references a specific resume or when a resume ID is provided in context.",
    parameters: z.object({
      resumeId: z.string().describe("The Convex ID of the resume document to fetch."),
    }),
    execute: async (input) => {
      const { resumeId } = input;

      try {
        const resume = await convexClient.query(api.documents.getResume, {
          resumeId: resumeId as any,
        });
        
        if (!resume) {
          return {
            success: false,
            message: `Resume with ID "${resumeId}" not found.`,
            error: "Resume not found",
          };
        }

        if (factGuard && resume.content) factGuard.source = resume.content;
        if (resume.content) turn.baseResume = { id: String(resume._id), name: resume.name };

        return {
          success: true,
          message: `Successfully fetched resume: ${resume.name || 'Untitled'}`,
          resume: resume,
        };
      } catch (error) {
        console.error("Failed to fetch resume by ID via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message: "Failed to fetch the resume. Please check the ID and try again.",
          error: errorMessage,
        };
      }
    },
  });

// Get Specific Job by ID Tool
const createGetJobByIdTool = (convexClient: ConvexHttpClient, turn: ChatTurnContext = {}) =>
  tool({
    name: "getJobById",
    description:
      "Fetch a specific job by its ID to get detailed information about it. Use this when the user references a specific job or when a job ID is provided in context.",
    parameters: z.object({
      jobId: z.string().describe("The Convex ID of the job to fetch."),
    }),
    execute: async (input) => {
      const { jobId } = input;

      try {
        const job = await convexClient.query(api.jobs.get, {
          id: jobId as any,
        });
        
        if (!job) {
          return {
            success: false,
            message: `Job with ID "${jobId}" not found.`,
            error: "Job not found",
          };
        }
        
        turn.job = job as ChatTurnContext["job"];
        return {
          success: true,
          message: `Successfully fetched job: ${job.title} at ${job.company}`,
          job: job,
        };
      } catch (error) {
        console.error("Failed to fetch job by ID via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message: "Failed to fetch the job. Please check the ID and try again.",
          error: errorMessage,
        };
      }
    },
  });

// Get User's Resume Preferences Tool
const createGetUserResumePreferencesTool = (convexClient: ConvexHttpClient) =>
  tool({
    name: "getUserResumePreferences",
    description:
      "Fetch the user's resume generation preferences. These preferences should ALWAYS be considered when generating resumes. Use this tool at the start of any resume generation task to understand the user's requirements.",
    parameters: z.object({}),
    execute: async () => {
      try {
        const preferences = await convexClient.query(api.auth.getResumePreferences);
        
        return {
          success: true,
          message: preferences && preferences.length > 0 
            ? `Found ${preferences.length} resume preference(s) that must be applied to all resume generation.`
            : "No resume preferences found. Generate resume using best practices.",
          preferences: preferences || [],
          count: preferences?.length || 0,
        };
      } catch (error) {
        console.error("Failed to fetch resume preferences via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message:
            errorMessage.toLowerCase().includes("not authenticated")
              ? "Please sign in to view your resume preferences."
              : "Failed to fetch resume preferences. Try again once you're signed in.",
          error: errorMessage,
        };
      }
    },
  });

// Get User's Usage Stats Tool (always available)
const createGetUserUsageTool = (convexClient: ConvexHttpClient) =>
  tool({
    name: "getUserUsage",
    description:
      "Get the user's current usage statistics (documents generated this month, jobs tracked). Use for informational context. Pro/Plus users have unlimited job tracking - always call addJobToTracker when the user wants to save a job. Do NOT refuse to add jobs based on this data.",
    parameters: z.object({}),
    execute: async () => {
      try {
        const usage = await convexClient.query(api.usage.getUserUsage);
        
        if (!usage) {
          return {
            success: false,
            message: "Unable to fetch usage statistics. User may not be authenticated.",
          };
        }

        // Get subscription to determine limits
        const subscription = await convexClient.query(api.subscriptions.getUserSubscription);
        // Limits from convex/plans.ts. Job limits keep the old "Pro never demotes" rule.
        const limits = {
          documentsPerMonth: planLimits(subscription).documentsPerMonth,
          jobsLimit: jobLimitFor(subscription).limit,
        };

        return {
          success: true,
          usage: {
            documentsGeneratedThisMonth: usage.documentsGeneratedThisMonth || 0,
            documentsLimit: limits.documentsPerMonth,
            documentsRemaining: Math.max(0, limits.documentsPerMonth - (usage.documentsGeneratedThisMonth || 0)),
            jobsCount: usage.jobsCount || 0,
            jobsLimit: limits.jobsLimit,
            jobsRemaining: limits.jobsLimit === null ? null : Math.max(0, limits.jobsLimit - (usage.jobsCount || 0)),
            planId: effectivePlanId(subscription),
          },
          message: `Current usage: ${usage.documentsGeneratedThisMonth || 0}/${limits.documentsPerMonth} documents this month, ${usage.jobsCount || 0}${limits.jobsLimit === null ? '' : `/${limits.jobsLimit}`} jobs tracked.`,
        };
      } catch (error) {
        console.error("Failed to fetch usage via tool:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          success: false,
          message: "Failed to fetch usage statistics.",
          error: errorMessage,
        };
      }
    },
  });

export {
  createResumeJakeTemplateTool,
  createCoverLetterJakeTemplateTool,
  createAddToResourcesTool,
  createAddToJobsTool,
  createGetUserResumesTool,
  createGetUserJobsTool,
  createGetResumeByIdTool,
  createGetJobByIdTool,
  createGetUserResumePreferencesTool,
  createGetUserUsageTool,
  escapeLatex,
};