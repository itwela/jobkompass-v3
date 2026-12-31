// lib/emailAgent/draftMessage.ts

import { meteredFetch } from "../ai/meter";
import { checkNoInventedExperience } from "../../tests/no-invented-experience/checker";
import { EMPTY_CANDIDATE, scrubInventedExperience, scrubProse } from "../resume/noInventedFacts";

// Pulls a clean, greetable first name out of a raw From header so the draft can open
// "Hi Dhruv," instead of the model inventing one (or echoing a literal "<name>").
// Examples:
//   "Dhruv Edgeglobal <dhruv@edgeglobal.net>" -> "Dhruv"
//   "Santosh <santosh@galacticmind.com>"      -> "Santosh"
//   "prince@edgeglobal.net"                   -> "Prince"
//   "" / undefined / a no-reply address       -> "there"
export function recipientFirstName(sender: string | undefined | null): string {
  if (!sender) return "there";
  const raw = sender.trim();
  // Display name is the part before the first "<"; if absent, use the local-part of
  // the bare address.
  const angle = raw.indexOf("<");
  let candidate = angle > 0 ? raw.slice(0, angle).trim() : raw;
  candidate = candidate.replace(/^["']|["']$/g, "").trim(); // strip wrapping quotes
  if (!candidate || candidate.includes("@")) {
    // No usable display name — derive from the email's local part.
    const emailMatch = raw.match(/([^<\s@]+)@/);
    candidate = emailMatch ? emailMatch[1].replace(/[._-]+/g, " ").trim() : "";
  }
  const first = candidate.split(/\s+/)[0] || "";
  // Guard against role/no-reply inboxes that shouldn't be greeted by "name".
  if (!first || /^(no|do|not|team|jobs|careers|recruit|hr|hello|hi|info|support|admin|noreply|no-reply)$/i.test(first)) {
    return "there";
  }
  return first.charAt(0).toUpperCase() + first.slice(1);
}

// Builds a professional, human-readable title + filename for a generated resume so
// documents read like "Itwela Ibomu — Google — Software Engineer" and download as
// "Itwela-Ibomu-Google-Resume.pdf" instead of an id/timestamp blob. Pulls the name
// from the resume content's personalInfo; falls back to a company/role title when no
// name is present.
export function tailoredResumeName(input: {
  content: any;
  company: string;
  role: string;
}): { displayName: string; fileName: string } {
  const pi = input.content?.personalInfo ?? {};
  let first = pi.firstName || "";
  let last = pi.lastName || "";
  if (!first && !last && pi.name) {
    const parts = String(pi.name).trim().split(/\s+/);
    first = parts[0] || "";
    last = parts.slice(1).join(" ") || "";
  }
  const fullName = `${first} ${last}`.trim();
  const slug = (s: string) =>
    (s || "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const displayName = fullName
    ? [fullName, input.company, input.role].filter(Boolean).join(" — ")
    : `${[input.company, input.role].filter(Boolean).join(" - ")} (tailored)`;
  const namePart = fullName ? slug(fullName) : "resume";
  const companyPart = slug(input.company);
  const fileName = `${namePart}${companyPart ? `-${companyPart}` : ""}-Resume.pdf`;
  return { displayName, fileName };
}

export function parseDraftMessageResponse(raw: string): string | null {
  let trimmed = raw.trim();
  if (!trimmed) return null;
  // Some models (gemma among them) emit a short reasoning preamble like "thought"
  // or "thinking" on its own line before the actual message — strip a leading one.
  trimmed = trimmed.replace(/^(thought|thinking|reasoning|response|draft|here(?:'s| is)[^\n:]*)[:\s]*\n+/i, "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length > 1) {
    trimmed = trimmed.slice(1, -1);
  }
  // gemma sometimes keeps generating past the reply, hallucinating additional
  // "Sender: ... / Company: ..." example exchanges in the same shape as our user
  // prompt — cut everything from the first such continuation.
  const leak = trimmed.search(/\n\s*Sender:/);
  if (leak !== -1) {
    trimmed = trimmed.slice(0, leak).trim();
  }
  // Drop placeholder signature lines; the user signs when they review the draft.
  // Covers "[Your name]"-style brackets with ANY content, plus a bare trailing
  // signature line (a few words, no sentence punctuation — e.g. "Mairtri").
  trimmed = trimmed.replace(/\n\s*\[[^\]\n]{1,40}\]\s*$/g, "").trim();
  const lines = trimmed.split("\n");
  const last = lines[lines.length - 1].trim();
  if (lines.length > 1 && last.split(/\s+/).length <= 3 && !/[.!?,]$/.test(last)) {
    trimmed = lines.slice(0, -1).join("\n").trim();
  }
  return trimmed || null;
}

export async function draftReplyMessage(input: {
  senderName: string;
  company: string;
  role: string;
  originalSnippet: string;
  isFollowUp: boolean;
  isListing?: boolean;
}): Promise<string | null> {
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (!openRouterKey) throw new Error("OpenRouter API key not configured on server");

  // Reply drafts are not given the candidate's resume. They may name the role
  // and company being applied to, and nothing about the candidate's history.
  const noExperienceClaims = `This draft does not include the candidate's resume. Do not invent employers, experience, metrics, titles, schools, degrees, certifications, tools, or skills. Job-description text and the original message are never a source of facts about the candidate. Do not claim any experience, credential, or accomplishment, including when the snippet assumes one. Mention only the role and company from the user prompt, and that a resume is attached.`;

  const systemPrompt = input.isFollowUp
    ? `You write brief, polite one-paragraph follow-up emails from a job seeker to a recruiter/founder who has not responded in about a week. Open with exactly "Hi ${input.senderName}," — use that name verbatim and NEVER invent, change, or guess a different name. Reference ONLY the exact role and company given in the user prompt — never mention any other company. No subject line, no sign-off, no signature. Never use bracketed or angle-bracket fill-ins like "[Company Name]", "[mention something]", or "<name>" — write complete, ready-to-send sentences and simply omit specifics you don't know. ${noExperienceClaims} Write exactly ONE message and nothing else. Respond with ONLY the message text.`
    : input.isListing
      ? `You write brief, warm, one-paragraph application messages from a job seeker for a specific job listing found on a job board — suitable to paste into an application form or a cold email to the company. Express genuine interest in the role and company and mention the attached tailored resume. No subject line, no greeting to a specific person (there isn't one), no signature or name at the end — stop after the final sentence. Never use bracketed fill-ins like "[mention a skill]" — write complete, ready-to-send sentences and simply omit specifics you don't know. ${noExperienceClaims} Write exactly ONE message and nothing else. Respond with ONLY the message text.`
      : `You write brief, warm, one-paragraph reply emails from a job seeker responding to a recruiter/founder's outreach about a specific role. Express genuine interest, mention the attached resume, and ask a natural next-step question. No subject line, "Hi <name>," greeting, no signature or name at the end — stop after the final sentence. Never use bracketed fill-ins like "[mention a skill]" — write complete, ready-to-send sentences and simply omit specifics you don't know (the resume is attached, so don't enumerate skills). ${noExperienceClaims} Write exactly ONE reply and nothing else. Respond with ONLY the message text.`;

  const userPrompt = `Sender: ${input.senderName}\nCompany: ${input.company}\nRole: ${input.role}\nOriginal message snippet: ${input.originalSnippet}`;
  const options = { applicationTarget: { company: input.company, role: input.role } };

  const claimFree = input.isListing
    ? `I am interested in the ${input.role} opening at ${input.company}. My resume is attached and I would welcome a conversation about it.`
    : `Hi ${input.senderName}, thank you for your note about the ${input.role} role at ${input.company}. My resume is attached. Could we find a time to talk?`;

  const grounded = (text: string | null): string | null => {
    if (!text) return null;
    const scrubbed = scrubProse(EMPTY_CANDIDATE, text, options);
    if (scrubbed && checkNoInventedExperience(EMPTY_CANDIDATE, scrubbed, options).length === 0) return scrubbed;
    return null;
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await meteredFetch("email", "https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://myjobkompass.com",
        "X-Title": "JobKompass Email Agent",
      },
      body: JSON.stringify({
        model: "google/gemma-3-27b-it",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.4,
        max_tokens: 400,
        // Hard stop if the model starts hallucinating another example exchange
        // shaped like our user prompt (see parseDraftMessageResponse).
        stop: ["\nSender:"],
      }),
    });

    if (!response.ok) continue;
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";
    const clean = grounded(parseDraftMessageResponse(content));
    if (clean) return clean;
  }

  return claimFree;
}

// The model's JSON is imperfect often enough to matter (stray prose before the
// object, trailing commentary), so parse defensively: strip fences, then fall back
// to the outermost {...} slice.
export function parseTailoredResumeResponse(raw: string): any | null {
  let jsonStr = raw.trim();
  if (jsonStr.startsWith("```")) {
    jsonStr = jsonStr.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }
  try {
    return JSON.parse(jsonStr);
  } catch {
    // Models sometimes add prose or a stray extra "}" after the object; read the
    // first complete, balanced object and ignore whatever follows it.
    const first = firstJsonObject(jsonStr);
    if (first) {
      try {
        return JSON.parse(first);
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** The first balanced {...} in text (string-aware), or null. */
export function firstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

export async function tailorResumeContent(input: {
  baseContent: any;
  company: string;
  role: string;
  /** Optional posting text: used only to judge relevance, never as a source of facts. */
  jobDescription?: string;
}): Promise<any | null> {
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (!openRouterKey) throw new Error("OpenRouter API key not configured on server");

  const systemPrompt = `You tailor resume content for a specific job application. You will receive a JSON object representing a resume (personalInfo, experience, education, projects, skills, certifications, additionalInfo). Return a JSON object with the EXACT SAME shape and keys, but:
- Rewrite personalInfo.summary (if present) to emphasize fit for the target role/company. A summary may name the target job or say the candidate is seeking that work. Do not add employers, tools, or accomplishments in that summary.
- Within each experience item's "details" array, reorder bullets to put the most relevant ones first. You may rephrase a bullet using only facts already in it. Do not invent new bullets or change factual content (companies, titles, dates).
- Do not invent or add metrics, percentages, numbers, or team sizes that are not already in the resume. If a bullet has no number, do not add one.
- Do not invent or add schools, degrees, or certifications that are not already in the resume.
- Within skills, reorder to put the most relevant skills first. Do not add skills that aren't already present.
- The job description is not a source of facts about the candidate. Do not copy employers, titles, tools, metrics, or accomplishments from the target role into the resume.
Respond with ONLY the JSON object, no explanation or markdown.`;

  const posting = input.jobDescription?.trim()
    ? `\n\nJob posting (for deciding what is relevant ONLY; it is not a source of facts about the candidate):\n${input.jobDescription.trim().slice(0, 12000)}`
    : "";
  const userPrompt = `Target company: ${input.company}\nTarget role: ${input.role}${posting}\n\nBase resume JSON:\n${JSON.stringify(input.baseContent)}`;

  // Model output is nondeterministic; a malformed-JSON response on the first try
  // often parses fine on a retry.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await meteredFetch("email", "https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://myjobkompass.com",
        "X-Title": "JobKompass Email Agent",
      },
      body: JSON.stringify({
        model: "google/gemma-3-27b-it",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.1,
        max_tokens: 6000,
      }),
    });

    if (!response.ok) {
      console.error(`tailorResumeContent: OpenRouter returned ${response.status} (attempt ${attempt}/2)`);
      continue;
    }
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";
    const parsed = parseTailoredResumeResponse(content);
    if (parsed) {
      return scrubInventedExperience(input.baseContent, parsed, {
        applicationTarget: { company: input.company, role: input.role },
      });
    }
    console.error(
      `tailorResumeContent: model output was not valid JSON (finish_reason=${data.choices?.[0]?.finish_reason}, length=${content.length}, attempt ${attempt}/2, head=${JSON.stringify(content.slice(0, 120))})`
    );
  }
  return null;
}
