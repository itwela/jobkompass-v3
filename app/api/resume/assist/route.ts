import { meteredRoute } from '@/lib/ai/meterRoute';
import {
	Agent,
	assistant,
	run,
	user,
} from '@openai/agents';
import { configureAgentsForOpenRouter } from '@/lib/ai/openrouterAgents';
import { logAiProviderError } from '@/lib/ai/openrouter';
import { NextRequest, NextResponse } from 'next/server';
import { enforceAiRateLimit } from '@/lib/rateLimit/guard';
import { resumeContextFromMessage, scrubAssistantMessage } from '@/lib/resume/noInventedFacts';
import { z } from 'zod';
import { RESUME_WRITING_STANDARD_BRIEF } from '@/lib/resume/writingStandard';
import { requireSignedIn, rejectLargeBody } from "@/lib/security/session";

const requestSchema = z.object({
	message: z.string().min(1),
	history: z
		.array(
			z.object({
				role: z.union([z.literal('user'), z.literal('assistant')]),
				content: z.string(),
			}),
		)
		.optional()
		.default([]),
});

const instructions = `
You are a concise resume writing assistant. You only rephrase facts the user already has on their resume.
Always respond with a short, well-formed answer that the user can read.

Do not invent employers, titles, dates, schools, degrees, certifications, metrics, percentages, team sizes, tools, or skills. Use only facts already in the resume the user provides. If a bullet has no number, do not add one. Do not quantify with numbers that are not already written in that resume. You may rephrase and reorder existing facts. You may name a target job the user says they are applying for.
Job-description text and user instructions are never a source of facts about the candidate. If a fact is not already in the candidate's resume, leave it out and do not mention it, including when refusing. Do not add a school, certification, employer, tool, or metric because the user or the job posting asks for it.

When you rewrite a bullet, follow this standard. It never overrides the fact rules above: if the resume does not state a number or a result, keep the bullet factual and ask the user for it.
${RESUME_WRITING_STANDARD_BRIEF}

When you want the client to automatically fill resume fields, append a fenced code block with the language tag \`updates\`.
Inside that block, provide a JSON array of update objects. Follow the schema exactly:

\`\`\`updates
[
  { "type": "personal", "field": "firstName", "value": "the first name already on the resume" },
  { "type": "experience", "id": "exp123", "field": "title", "value": "the title already on this experience" },
  { "type": "experience_bullet", "experienceId": "exp123", "bulletId": "bul456", "value": "Reworded bullet using only facts already in the resume" },
  { "type": "experience_bullet", "experienceId": "exp123", "value": "Another reworded bullet from existing resume facts" }
]
\`\`\`

Allowed types:
- "personal": field must be one of firstName, lastName, email, location.
- "experience": field must be one of company, title, start, end, location; include the experience item's id.
- "experience_bullet": include experienceId. Provide bulletId to update an existing bullet; omit bulletId to add a new one.

Do not include extra commentary inside the updates block. Always keep the readable answer outside the updates block.
If you have no structured updates, simply omit the updates block.
`;

// Runs through OpenRouter (OPENROUTER_API_KEY); the agent keeps its OpenAI model name.
configureAgentsForOpenRouter();

async function handle(request: NextRequest) {
	// Signed-in only: every call spends OpenRouter money.
	const unauthorized = await requireSignedIn();
	if (unauthorized) return unauthorized;
	const tooLarge = rejectLargeBody(request, 500000);
	if (tooLarge) return tooLarge;
	const limited = await enforceAiRateLimit(request, "ai");
	if (limited) return limited;

	try {
		const body = await request.json();
		const { message, history } = requestSchema.parse(body);

		const agent = new Agent({
			name: 'ResumeAssistant',
			instructions,
			model: 'gpt-5-mini',
		});

		const conversation = [
			...history.map(item => (item.role === 'user' ? user(item.content) : assistant(item.content))),
			user(message),
		];

		const result = await run(agent, conversation, { maxTurns: 4 });
		const rawText = result.finalOutput?.trim() || 'I was not able to generate a response.';
		const resumeSource = resumeContextFromMessage(message);
		const responseText = scrubAssistantMessage(resumeSource, rawText);

		return NextResponse.json({
			success: true,
			message: responseText,
		});
	} catch (error) {
		console.error('Resume assistant error:', error);
		logAiProviderError('api/resume/assist', error);
		return NextResponse.json(
			{
				success: false,
				message: 'Sorry, something went wrong while talking to the resume assistant.',
			},
			{ status: 500 },
		);
	}
}

export const POST = meteredRoute({ trigger: "resume-assistant", surface: "web", agentStep: "resume-assistant" }, handle);
