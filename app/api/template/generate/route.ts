import { meteredRoute } from '@/lib/ai/meterRoute';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { Agent, run, user } from '@openai/agents';
import { configureAgentsForOpenRouter } from '@/lib/ai/openrouterAgents';
import { logAiProviderError } from '@/lib/ai/openrouter';
import { createResumeJakeTemplateTool, createCoverLetterJakeTemplateTool } from '@/app/ai/tools/file';
import { extractResumeContent } from '@/lib/resume/extractFromPdf';
import { EMPTY_CANDIDATE, NO_INVENTED_FACTS_RULE, scrubInventedExperience, type FactGuard } from '@/lib/resume/noInventedFacts';
import { enforceAiRateLimit } from '@/lib/rateLimit/guard';
import { isPremiumRank, tailorAndSave, tailorInstructions, TailorFailedError, withReservation } from '@/lib/resume/tailorServer';
import { isDocumentLimitError } from '@/convex/documentCount';
import { canUseResumeTemplate } from '@/lib/templates';
import type { PlanRank } from '@/convex/plans';
import type { Id } from '@/convex/_generated/dataModel';
import { unwrapToolResult } from '@/lib/chat/toolTrace';
import { requireSignedIn } from '@/lib/security/session';

// Runs through OpenRouter (OPENROUTER_API_KEY); the agent keeps its OpenAI model name.
configureAgentsForOpenRouter();

const GenerateRequestSchema = z.object({
  templateType: z.enum(['resume', 'cover-letter']),
  templateId: z.string(),
  jobId: z.string().optional(),
  jobTitle: z.string().optional(),
  jobCompany: z.string().optional(),
  referenceResumeId: z.string().optional(),
  resumePdf: z.string().optional(),
  resumeText: z.string().optional(),
  promptText: z.string().optional(),
});

async function handle(request: NextRequest) {
  // Verified by Convex, not just present: a forged cookie gets a 401 before any work.
  const unauthorized = await requireSignedIn();
  if (unauthorized) return unauthorized;
  const limited = await enforceAiRateLimit(request, "ai");
  if (limited) return limited;

  const requestId = `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const startTime = Date.now();
  
  console.log(`[${requestId}] [TEMPLATE_GENERATE] Starting template generation request`, {
    timestamp: new Date().toISOString(),
  });

  try {
    const body = await request.json();

    const {
      templateType,
      templateId,
      jobId,
      jobTitle,
      jobCompany,
      referenceResumeId,
      resumePdf,
      resumeText,
      promptText,
    } = GenerateRequestSchema.parse(body);
    
    const hasReferenceResume = !!referenceResumeId;
    const hasResumePdf = !!resumePdf && resumePdf.length > 0;
    const hasResumeText = !!resumeText && resumeText.trim().length > 0;
    
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Parsed request`, {
      templateType,
      templateId,
      hasReferenceResumeId: hasReferenceResume,
      hasResumePdf,
      hasResumeText,
    });

    // For resume: need one of referenceResumeId, resumePdf, or resumeText
    if (templateType === 'resume' && !hasReferenceResume && !hasResumePdf && !hasResumeText) {
      return NextResponse.json(
        { success: false, error: 'Provide a reference resume, upload a PDF, or paste resume text' },
        { status: 400 }
      );
    }

    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
    if (!convexUrl) {
      throw new Error("CONVEX_URL not configured");
    }

    const convexToken = await convexAuthNextjsToken();
    
    const convexClient = new ConvexHttpClient(convexUrl);
    if (convexToken) {
      convexClient.setAuth(convexToken);
    } else {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 }
      );
    }

    // Facts about the candidate come from a selected resume, an upload, pasted text,
    // or — for a cover letter with none of those — the account's saved resume.
    let referenceResume: { name: string; content: any } | null = null;
    // The saved row behind referenceResume, when there is one: its stored answers are reused.
    let referenceRow: { _id: Id<"resumes">; name?: string; content?: any; bulletAnswers?: any[] } | null = null;

    if (hasReferenceResume && referenceResumeId) {
        try {
          console.log(`[${requestId}] [TEMPLATE_GENERATE] Fetching reference resume`, { referenceResumeId });
          const fetched = await convexClient.query(api.documents.getResume, {
            resumeId: referenceResumeId as any,
          });
          if (fetched) {
            referenceRow = fetched as any;
            referenceResume = {
              name: fetched.name || 'Reference Resume',
              content: fetched.content || {},
            };
            console.log(`[${requestId}] [TEMPLATE_GENERATE] Reference resume fetched`);
          } else {
            return NextResponse.json(
              { success: false, error: 'Reference resume not found' },
              { status: 404 }
            );
          }
        } catch (e) {
          console.error(`[${requestId}] [TEMPLATE_GENERATE] Error fetching reference resume:`, e);
          throw e;
        }
      } else if (hasResumePdf || hasResumeText) {
        try {
          const currentUser = await convexClient.query(api.auth.currentUser, {});
          const fallbackEmail = (currentUser as any)?.email || '';
          console.log(`[${requestId}] [TEMPLATE_GENERATE] Extracting resume from PDF/text`);
          const parsed = await extractResumeContent({
            resumePdf: hasResumePdf ? resumePdf : undefined,
            resumeText: hasResumeText ? resumeText : undefined,
            fallbackEmail,
          });
          referenceResume = {
            name: 'Uploaded/Pasted Resume',
            content: parsed,
          };
          console.log(`[${requestId}] [TEMPLATE_GENERATE] Resume extracted successfully`);
        } catch (extractErr) {
          const errMsg = extractErr instanceof Error ? extractErr.message : String(extractErr);
          console.error(`[${requestId}] [TEMPLATE_GENERATE] Extract error:`, extractErr);
          return NextResponse.json(
            { success: false, error: 'Failed to parse resume. Please try again.', details: errMsg },
            { status: 502 }
          );
        }
      } else if (templateType === 'cover-letter') {
        try {
          const resumes = await convexClient.query(api.documents.listResumes, {});
          const saved = (Array.isArray(resumes) ? resumes : []).find((resume: { content?: unknown }) => {
            const content = resume?.content;
            return !!content && typeof content === 'object' && Object.keys(content as object).length > 0;
          }) as { name?: string; content?: unknown } | undefined;
          if (saved?.content) {
            referenceResume = {
              name: saved.name || 'Saved Resume',
              content: saved.content,
            };
            console.log(`[${requestId}] [TEMPLATE_GENERATE] Using saved resume for cover letter`);
          }
        } catch (e) {
          console.warn(`[${requestId}] [TEMPLATE_GENERATE] Could not load a saved resume for the cover letter:`, e);
        }
      }

    // Fetch job details if jobId is provided
    let jobDetails = null;
    if (jobId) {
      try {
        console.log(`[${requestId}] [TEMPLATE_GENERATE] Fetching job details`, { jobId });
        jobDetails = await convexClient.query(api.jobs.get, { id: jobId as any });
        console.log(`[${requestId}] [TEMPLATE_GENERATE] Job details fetched`, { 
          hasJob: !!jobDetails,
        });
      } catch (e) {
        console.warn(`[${requestId}] [TEMPLATE_GENERATE] Error fetching job details (ignored):`, e);
        // Ignore job fetch errors
      }
    }

    // Get user's resume preferences
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Fetching resume preferences`);
    const resumePreferences = await convexClient.query(api.auth.getResumePreferences, {}) || [];
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Resume preferences`, { 
      count: resumePreferences.length 
    });

    // Check if user can generate documents
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Checking document generation limits`);
    const canGenerate = await convexClient.query(api.usage.canGenerateDocument, {});
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Generation limit check`, {
      allowed: canGenerate?.allowed,
      limit: canGenerate?.limit,
      used: canGenerate?.used
    });
    
    if (!canGenerate?.allowed) {
      console.warn(`[${requestId}] [TEMPLATE_GENERATE] Document limit reached`);
      return NextResponse.json(
        {
          success: false,
          error: 'Document limit reached',
          message: `You've reached your limit of ${canGenerate.limit} documents this month. Please upgrade to continue generating documents.`,
          limitReached: true,
        },
        { status: 403 }
      );
    }

    // Get current user info (needed for cover letter name generation)
    const currentUser = await convexClient.query(api.auth.currentUser, {});

    // ── Resume tailored to a saved job: the shared writer sees the full posting ──
    if (templateType === 'resume' && jobDetails && referenceResume?.content) {
      const job = jobDetails as any;
      const rank = await convexClient.query(api.usage.currentPlanRank, {}).catch(() => 0);
      const usableTemplate = canUseResumeTemplate(templateId, rank as PlanRank) ? templateId : 'jake';
      // The check above is a fast fail; this holds the slot (check and hold in one
      // transaction) before the writer runs, and the save confirms it.
      const reservation = await convexClient.mutation(api.usage.reserveDocument, { kind: 'resume' });
      if (!reservation.allowed) {
        const limit = reservation.limit;
        return NextResponse.json(
          {
            success: false,
            error: 'Document limit reached',
            message: `You've reached your limit of ${limit ?? 'your'} documents this month. Please upgrade to continue generating documents.`,
            limitReached: true,
          },
          { status: 403 }
        );
      }
      try {
        const result = await withReservation(convexClient, reservation, (reservationId) => tailorAndSave({
          reservationId,
          convex: convexClient,
          baseResume: referenceRow
            ? { _id: referenceRow._id, name: referenceRow.name, content: referenceResume.content, bulletAnswers: referenceRow.bulletAnswers }
            : { name: referenceResume.name, content: referenceResume.content },
          job: {
            _id: job._id,
            title: jobTitle || job.title || '',
            company: jobCompany || job.company || '',
            description: job.description,
            skills: job.skills,
            keywords: job.keywords,
            mustHaves: job.mustHaves,
            mustHavesKey: job.mustHavesKey,
          },
          templateId: usableTemplate,
          premium: isPremiumRank(rank),
          instructions: tailorInstructions(resumePreferences, promptText),
        }));
        return NextResponse.json({
          success: true,
          message: 'Resume generated and saved successfully',
          keywords: result.mustHaves.met,
          resumeId: result.resumeId,
          fileName: result.fileName,
          questions: result.questions,
          scorecard: result.scorecard,
          changes: result.changes,
        });
      } catch (e) {
        console.error(`[${requestId}] [TEMPLATE_GENERATE] Tailoring failed:`, e instanceof Error ? e.message.slice(0, 300) : e);
        if (isDocumentLimitError(e)) {
          return NextResponse.json(
            { success: false, error: 'Document limit reached', message: "You've reached your document limit this month. Please upgrade to continue generating documents.", limitReached: true },
            { status: 403 }
          );
        }
        return NextResponse.json(
          { success: false, error: 'The resume could not be written this time. Try again.' },
          { status: e instanceof TailorFailedError ? 502 : 500 }
        );
      }
    }

    // Resumes without a job (and cover letters) still go through the template agent.
    const extractedKeywords: string[] = [];

    // Create tool instances (only the generation tool is needed).
    // The tool drops employers, schools, tools, and metrics that are not in the source resume.
    const factGuard: FactGuard = {
      source: referenceResume?.content ?? EMPTY_CANDIDATE,
      applicationTarget: {
        company: jobCompany || (jobDetails as any)?.company,
        role: jobTitle || (jobDetails as any)?.title,
      },
    };
    const resumeTool = createResumeJakeTemplateTool(convexClient, factGuard);
    const coverLetterTool = createCoverLetterJakeTemplateTool(convexClient, factGuard);

    const keywordsBlock = extractedKeywords.length > 0
      ? `\nJOB KEYWORDS (emphasis only, not new facts):\n${extractedKeywords.join(', ')}\n\nYou may mention a keyword only where the candidate's real experience already supports it. Do not add it as a new skill, tool, employer, or metric.\n`
      : '';

    const noInventedFactsRule = `The job posting is not a source of facts about the candidate. Do not invent employers, metrics, skills, schools, certifications, titles, dates, degrees, team sizes, or tools. You may rephrase and reorder facts that are already in the candidate resume. A summary may name the target job or say the candidate is seeking that work. ${NO_INVENTED_FACTS_RULE}`;

    // Build instructions from the candidate's real resume. The job posting names the role; it is not the candidate's history.
    let instructions = `You are a professional ${templateType === 'resume' ? 'resume' : 'cover letter'} generator. Generate a ${templateType === 'resume' ? 'professional, ATS-optimized resume' : 'tailored cover letter'} using the ${templateId} template. This is not a conversation, it is a single task.

${templateType === 'resume' && referenceResume?.content ? `REFERENCE RESUME DATA:
- Resume name: ${referenceResume?.name || 'N/A'}
- Resume content: ${JSON.stringify(referenceResume?.content || {}, null, 2)}

${keywordsBlock}
TASK:
- Use the reference resume content as the primary source for all user information (personal info, experience, education, skills, etc.).
- ${noInventedFactsRule}
- Apply any resume preferences provided only when they do not add facts that are absent from the reference resume.
- IMPORTANT: When calling createResumeJakeTemplate, include "targetCompany" with the company name AND "templateId" with "${templateId}".
- Call createResumeJakeTemplate ONCE to generate and auto-save the document.` : `COVER LETTER GENERATION:
${jobTitle && jobCompany ? `TARGET POSITION: ${jobTitle} at ${jobCompany}` : ''}
${jobDetails ? `JOB DETAILS (what the employer is hiring for, not the candidate's history):\n${JSON.stringify(jobDetails, null, 2)}` : ''}
${currentUser?.name ? `USER NAME: ${currentUser.name} (split into firstName and lastName for personalInfo)` : ''}
${currentUser?.email ? `USER EMAIL: ${currentUser.email}` : ''}
${referenceResume?.content ? `CANDIDATE RESUME (the only source of facts about this person):
${JSON.stringify(referenceResume.content, null, 2)}

Use only the candidate resume for any claim about employers, titles, dates, schools, degrees, certifications, skills, tools, or metrics. ${noInventedFactsRule}` : `NO CANDIDATE RESUME WAS PROVIDED.
Do not state experience, years, employers, titles, schools, degrees, certifications, metrics, or credentials. Do not mention tools, technologies, or skills from the job posting, and do not say the candidate has them. Write only about interest in the named role at the named company.`}

TASK:
- Generate a professional cover letter tailored for this specific position.
- Use only the candidate resume when one is provided. If none is provided, do not invent experience.
- IMPORTANT: When calling createCoverLetterJakeTemplate:
  - Set personalInfo.firstName and personalInfo.lastName from the user's name (${currentUser?.name || 'leave them empty if the name is unknown'})
  - Set personalInfo.email to ${currentUser?.email || 'the user\'s email if it is known, otherwise leave it empty'}
  ${jobCompany ? `- Set jobInfo.company to "${jobCompany}" so the document name includes the company name.` : '- The posting does not name the company. Set jobInfo.company to an empty string and write "your team" in the letter. Never make up a name.'}
  - Set jobInfo.position to "${jobTitle || 'the job title'}"
  ${jobCompany ? `- Set targetCompany to "${jobCompany}" so the document name includes the company name.` : ''}

- Call createCoverLetterJakeTemplate ONCE to generate and auto-save the document.`}

${resumePreferences.length > 0 && templateType === 'resume' ? `\nRESUME PREFERENCES (MUST APPLY):\n${resumePreferences.join('\n')}` : ''}

- Do not call any other tools.`;

    // Create the agent with minimal turns to avoid loops
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Creating agent`, {
      templateType,
      templateId,
      hasResumeTool: !!resumeTool,
      hasCoverLetterTool: !!coverLetterTool,
    });
    
    const agent = new Agent({
      name: 'JobKompassTemplateGenerator',
      instructions: instructions,
      tools: templateType === 'resume' ? [resumeTool] : [coverLetterTool],
      model: "gpt-4o-mini",
    });

    // Build the user message
    let userMessage = `Generate my ${templateType === 'resume' ? 'resume' : 'cover letter'} using the ${templateId} template now.`;
    if (jobTitle && jobCompany) {
      userMessage += ` This is for the position: ${jobTitle} at ${jobCompany}.`;
      userMessage += ` Make sure to ${templateType === 'resume' ? 'include targetCompany parameter with "' + jobCompany + '"' : 'set jobInfo.company to "' + jobCompany + '"'} so the document name includes the company name.`;
    }
    if (templateType === 'resume' && promptText && promptText.trim()) {
      userMessage += `\n\nAdditional instructions from the user (wording, formatting, or emphasis only — do not add facts that are not in the resume): ${promptText.trim()}`;
    }
    userMessage += ` Use the provided context to fill details. Then call the generation tool once to produce and save the document.`;

    console.log(`[${requestId}] [TEMPLATE_GENERATE] Running agent`, {
      userMessage: userMessage.substring(0, 200) + '...',
      maxTurns: 3,
    });
    
    const agentStartTime = Date.now();
    // Run the agent with minimal turns (just 1-2 turns should be enough)
    const result = await run(agent, [user(userMessage)], { maxTurns: 3 });
    const agentDuration = Date.now() - agentStartTime;
    
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Agent execution completed`, {
      duration: `${agentDuration}ms`,
      hasHistory: !!result.history,
      historyLength: result.history?.length || 0,
    });

    // Extract tool calls from the result history
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Extracting tool calls from agent history`);
    const toolCalls: Array<{name: string, result?: any}> = [];
    if (result.history) {
      const callResults = new Map();
      
      // First pass: collect function call results
      for (const item of result.history) {
        if (item && typeof item === 'object' && 'type' in item && item.type === 'function_call_result') {
          const typedItem = item as { callId?: string, output?: any };
          if (typedItem.callId) {
            callResults.set(typedItem.callId, typedItem.output);
          }
        }
      }
      
      // Second pass: collect function calls and match with results
      for (const item of result.history) {
        if (item && typeof item === 'object' && 'type' in item) {
          if (item.type === 'function_call') {
            const typedItem = item as { name?: string, callId?: string, arguments?: any };
            if (typedItem.name) {
              toolCalls.push({
                name: typedItem.name,
                result: typedItem.callId ? callResults.get(typedItem.callId) : undefined
              });
            }
          }
        }
      }
    }
    
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Tool calls extracted`, {
      toolCallsCount: toolCalls.length,
      toolNames: toolCalls.map(c => c.name),
    });
    
    const generationToolName = templateType === 'resume' ? 'createResumeJakeTemplate' : 'createCoverLetterJakeTemplate';
    const generationToolCalled = toolCalls.some((call: {name: string}) => call.name === generationToolName);
    
    console.log(`[${requestId}] [TEMPLATE_GENERATE] Generation tool check`, {
      generationToolName,
      generationToolCalled,
      toolCallResults: toolCalls.filter(c => c.name === generationToolName).map(c => ({
        name: c.name,
        hasResult: !!c.result,
        resultSuccess: c.result?.success,
        resultError: c.result?.error,
      })),
    });

    if (!generationToolCalled) {
      console.error(`[${requestId}] [TEMPLATE_GENERATE] Generation tool was not called!`);
      return NextResponse.json(
        {
          success: false,
          error: 'Generation tool was not called. The agent may not have been able to generate the document.',
          agentResponse: scrubInventedExperience(factGuard.source ?? EMPTY_CANDIDATE, result.finalOutput),
        },
        { status: 500 }
      );
    }

    // Check if the tool result indicates success
    const generationToolCall = toolCalls.find((call: {name: string, result?: any}) => call.name === generationToolName);
    
    // The SDK wraps tool output ({type, text} with JSON inside), so unwrap before reading it.
    // Only an explicit success counts: a save that failed (limit reached, storage error) must
    // not be reported to My Jobs as a ready document.
    // The model may retry the tool; any successful call means the document was saved.
    const generationResults = toolCalls.filter((c) => c.name === generationToolName).map((c) => unwrapToolResult(c.result));
    const toolResult = generationResults.find((r) => r.success === true) ?? generationResults[generationResults.length - 1] ?? unwrapToolResult(generationToolCall?.result);
    if (toolResult.success !== true) {
      const limitReached = toolResult.limitReached === true || /limit/i.test(String(toolResult.error ?? ''));
      return NextResponse.json(
        {
          success: false,
          error: limitReached ? 'Document limit reached' : 'Failed to generate document',
          message: typeof toolResult.message === 'string' ? toolResult.message : 'Document generation failed',
          ...(limitReached ? { limitReached: true } : {}),
        },
        { status: limitReached ? 403 : 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `${templateType === 'resume' ? 'Resume' : 'Cover letter'} generated and saved successfully`,
      keywords: extractedKeywords,
    });
  } catch (error) {
    console.error('Template generation error:', error);
    logAiProviderError('api/template/generate', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        details: error instanceof Error ? error.stack : String(error),
      },
      { status: 500 }
    );
  }
}

export const POST = meteredRoute({ trigger: "generate-template", surface: "web", agentStep: "write-document" }, handle);
