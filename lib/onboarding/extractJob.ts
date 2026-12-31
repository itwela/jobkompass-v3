import { meteredFetch, rejectAnswer } from "../ai/meter";
import { DEFAULT_RESUME_EXTRACTION_MODEL_IDS } from "@/lib/aiModels";
import { parseTailoredResumeResponse } from "@/lib/emailAgent/draftMessage";

export interface ExtractedJob {
  /** "" when the posting does not name the company (common in pasted text and recruiter posts). */
  company: string;
  title: string;
  location?: string;
  compensation?: string;
  keywords: string[];
  skills: string[];
  description: string;
}

const RULES = `- isJob: true if the text describes a job someone can apply for, even when parts are missing (a pasted posting often has no company name or no title). false for anything else.
- company: exactly as the posting states it; "" if it never names the company. Never guess.
- title: exactly as the posting states it. If it states none, a plain 2-4 word name for the role it describes.
- location: city or "Remote" as written; null if absent.
- compensation: the pay as written (e.g. "$150k - $180k"); null if the posting gives none. Never guess.
- keywords: the 3 most important skills or technologies for the role, each 1-2 words.
- skills: up to 10 skills named in the posting.`;
const NOT_A_JOB = `If the text is not a job posting, return {"isJob": false, "company": "", "title": ""}.`;

/** For a fetched page: the model also copies the posting out of the page chrome. */
export const SYSTEM_WITH_DESCRIPTION = `You read one job posting and return its details as JSON. Return ONLY this JSON object:
{"isJob": boolean, "company": string, "title": string, "location": string|null, "compensation": string|null, "keywords": string[], "skills": string[], "description": string}
${RULES}
- description: the posting's own text (responsibilities and requirements), copied, not summarised. Leave out navigation, cookie banners and other page chrome.
${NOT_A_JOB}`;

/**
 * For pasted text: the paste already is the description, so the model returns only the
 * short fields. Copying the whole posting back out was most of the wait.
 */
export const SYSTEM_FIELDS_ONLY = `You read one job posting and return its details as JSON. Return ONLY this JSON object:
{"isJob": boolean, "company": string, "title": string, "location": string|null, "compensation": string|null, "keywords": string[], "skills": string[]}
${RULES}
${NOT_A_JOB}`;

/** How much of the posting the model reads, and how much pasted text is kept as the description. */
const POSTING_CHARS = 30000;

/**
 * Pulls company, title, pay and keywords out of a posting's text with the extraction model.
 * `pasted`: the text came from the person, not a fetched page, so it is kept as the
 * description as-is and the model is not asked to copy it back.
 */
export async function extractJob(postingText: string, link?: string, opts: { pasted?: boolean } = {}): Promise<ExtractedJob | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OpenRouter not configured");
  const models = [
    process.env.OPENROUTER_RESUME_MODEL_PRIMARY?.trim() || DEFAULT_RESUME_EXTRACTION_MODEL_IDS[0],
    process.env.OPENROUTER_RESUME_MODEL_FALLBACK?.trim() || DEFAULT_RESUME_EXTRACTION_MODEL_IDS[1],
  ];
  for (const model of models) {
    const res = await meteredFetch("read-job-post", "https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "https://www.myjobkompass.com", "X-Title": "JobKompass Onboarding" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: opts.pasted ? SYSTEM_FIELDS_ONLY : SYSTEM_WITH_DESCRIPTION },
          { role: "user", content: `${link ? `Link: ${link}\n\n` : ""}Posting:\n${postingText.slice(0, POSTING_CHARS)}` },
        ],
        temperature: 0.1,
        max_tokens: 6000,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(60000),
    }).catch(() => null);
    if (!res?.ok) continue;
    const data = await res.json();
    const parsed = parseTailoredResumeResponse(String(data.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, ""));
    if (!parsed || typeof parsed !== "object") {
      rejectAnswer(res, "bad-json");
      continue;
    }
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : []);
    const company = str(parsed.company) ?? "";
    const title = str(parsed.title);
    // Only "this is not a job" turns the person away. A missing company is saved blank.
    if (parsed.isJob === false || (!title && !company)) return null;
    return {
      company,
      title: title ?? "Job",
      location: str(parsed.location),
      compensation: str(parsed.compensation),
      keywords: arr(parsed.keywords).slice(0, 5),
      skills: arr(parsed.skills).slice(0, 10),
      description: opts.pasted ? postingText.trim().slice(0, POSTING_CHARS) : str(parsed.description) ?? postingText.slice(0, 12000),
    };
  }
  throw new Error("Could not read the posting right now");
}
