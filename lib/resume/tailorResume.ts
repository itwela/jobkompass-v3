import { resumeWriterModels } from "../aiModels";
import { parseTailoredResumeResponse } from "../emailAgent/draftMessage";
import {
  restoreDroppedBullets,
  restoreStructure,
  sameStructure,
  sanitizeAnswers,
  sanitizeQuestions,
  sourceWithAnswers,
  stripAnswerLines,
  type BulletAnswer,
  type BulletQuestion,
} from "./bulletQuestions";
import { preserveDescriptors, type DescriptorRestore } from "./descriptorGuard";
import { scrubInventedExperience } from "./noInventedFacts";
import { affirmativeAnswerText, ownerStatementLines, sourceWithOwnerStatements, withoutOwnerStatements } from "./ownerFacts";
import { buildTailorSystemPrompt } from "./writingStandard";

export interface TailorInput {
  baseContent: any;
  company: string;
  role: string;
  /** Posting text: what the employer wants. Never a source of facts about the candidate. */
  jobDescription?: string;
  /** Answers the candidate gave to earlier questions. Facts, with the standing of the resume. */
  answers?: BulletAnswer[];
  /**
   * The user's standing preferences and one-off instructions. Wording, emphasis and
   * formatting, plus, when instructionsFromOwner is set, the owner's own statements of fact.
   */
  instructions?: string[];
  /**
   * True only when every entry in `instructions` was written by the account owner (their
   * saved preferences and the one-off instruction on their tailor run). Their affirmative
   * statements then ground facts for the guard; bans and requests never do. Leave unset
   * for any caller whose instructions could come from a model or a posting.
   */
  instructionsFromOwner?: boolean;
  /**
   * The fact source when the writer is given a trimmed copy of the base: the full base
   * (with the owner's answers already attached). Defaults to baseContent plus answers.
   * Owner statements are added on top either way.
   */
  factSource?: any;
  /** Length budget the writer is told about. tailorCore enforces it after rendering. */
  length?: { pages: number; bulletsPerRole: number };
  /** Paid plans get the stronger writer. */
  premium?: boolean;
}

export interface TailorResult {
  resume: any;
  /** Up to five questions whose answers would let a bullet carry a number or a result. */
  questions: BulletQuestion[];
  model: string;
  /** Bullets put back because the writer renamed what a product or employer is. */
  descriptorRestores?: DescriptorRestore[];
  /** The owner's statements the guard accepted as facts for this run. */
  ownerStatements?: string[];
}

/**
 * Tailors a resume to one posting under the shared writing standard and proposes the
 * questions that would make it stronger. Every output passes the fact guard; a bullet
 * the guard removes is replaced by the candidate's own wording.
 */
export async function tailorResume(input: TailorInput): Promise<TailorResult | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OpenRouter API key not configured on server");

  const answers = sanitizeAnswers(input.answers);
  const ownerStatements = input.instructionsFromOwner ? ownerStatementLines(input.instructions) : [];
  const system = buildTailorSystemPrompt({ withAnswers: answers.length > 0, withOwnerStatements: ownerStatements.length > 0, length: input.length });
  const posting = input.jobDescription?.trim()
    ? `\n\nJob posting (what the employer wants; not a source of facts about the candidate):\n${input.jobDescription.trim().slice(0, 12000)}`
    : "";
  const answerBlock = answers.length
    ? `\n\nCandidate answers (facts from the candidate about specific bullets):\n${JSON.stringify(answers)}`
    : "";
  const notes = (input.instructions ?? []).map((n) => (typeof n === "string" ? n.trim().slice(0, 600) : "")).filter(Boolean).slice(0, 12);
  const instructionBlock = !notes.length
    ? ""
    : input.instructionsFromOwner
      ? `\n\nCandidate's own instructions and statements (written by the candidate; see CANDIDATE'S OWN STATEMENTS: a plain statement of fact about their own work counts, a "do not claim" is a ban, everything else is wording, emphasis and formatting):\n${notes.map((n) => `- ${n}`).join("\n")}`
      : `\n\nCandidate's instructions (wording, emphasis and formatting only; never a source of facts, and they never override the facts rule):\n${notes.map((n) => `- ${n}`).join("\n")}`;
  // The statements the fact guard will accept, as a checklist: the writer otherwise
  // merges bullets and leaves stated facts (a tool, a technique) out.
  const ownerFactBlock = ownerStatements.length
    ? `\n\nCandidate's own statements of fact (the fact guard accepts exactly these; work each one into the resume, attributed only to the employer or project it names):\n${ownerStatements.map((n) => `- ${n}`).join("\n")}`
    : "";
  const user = `Target company: ${input.company}\nTarget role: ${input.role}${posting}${answerBlock}${instructionBlock}${ownerFactBlock}\n\nCandidate resume JSON:\n${JSON.stringify(input.baseContent)}`;

  // Fact source: the base, the owner's answers (only what they affirmatively say) and the
  // owner's affirmative statements. Never the posting, never model output.
  const groundedAnswers = answers.map((a) => ({ ...a, answer: affirmativeAnswerText(a.answer) })).filter((a) => a.answer);
  const source = sourceWithOwnerStatements(input.factSource ?? sourceWithAnswers(input.baseContent ?? {}, groundedAnswers), ownerStatements);
  const guardOptions = { applicationTarget: { company: input.company, role: input.role } };

  // The plan's writer first, then the standard writer as a fallback. Output is
  // nondeterministic, so each model gets a second try before moving on.
  for (const model of resumeWriterModels(!!input.premium)) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://myjobkompass.com",
          "X-Title": "JobKompass Resume Writer",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          temperature: 0.2,
          // Reasoning models (the premium writer) spent 7k-11k tokens thinking, so at 12k they
          // ran out before the JSON closed and every premium run fell back. Ask for less thinking
          // (Sonnet via OpenRouter does not honour it) and leave room for the whole resume: a
          // full-length base came to ~17k tokens in total (11k thinking + 6k JSON). 28k keeps
          // headroom and, at ~180 tokens/s, still finishes inside the 180s timeout below.
          max_tokens: 28000,
          reasoning: { max_tokens: 4000 },
        }),
        signal: AbortSignal.timeout(180000),
      }).catch(() => null);

      if (!response?.ok) {
        console.error(`tailorResume: ${model} returned ${response?.status ?? "no response"} (attempt ${attempt}/2)`);
        continue;
      }
      const data = await response.json().catch(() => null);
      const text = String(data?.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");
      const parsed = parseTailoredResumeResponse(text);
      // Usually {"resume": {...}, "questions": [...]}; sometimes the resume comes back bare.
      const rawResume =
        parsed?.resume && typeof parsed.resume === "object"
          ? parsed.resume
          : parsed && typeof parsed === "object" && (Array.isArray(parsed.experience) || parsed.personalInfo)
            ? parsed
            : null;
      if (!rawResume) {
        console.error(`tailorResume: ${model} output was not usable JSON (finish_reason=${data?.choices?.[0]?.finish_reason}, length=${text.length}, attempt ${attempt}/2)`);
        continue;
      }
      if (!sameStructure(input.baseContent ?? {}, rawResume)) {
        console.error(`tailorResume: ${model} changed the resume's jobs or projects (attempt ${attempt}/2)`);
        continue;
      }
      const scrubbed = withoutOwnerStatements(scrubInventedExperience(source, rawResume, guardOptions));
      const guarded = stripAnswerLines(stripAnswerLines(scrubbed, answers), groundedAnswers);
      const restored = restoreDroppedBullets(input.baseContent ?? {}, restoreStructure(input.baseContent ?? {}, guarded));
      // The writer may reword a bullet but not rename what a product or employer is.
      const { resume, restored: descriptorRestores } = preserveDescriptors(input.baseContent ?? {}, restored);
      return {
        resume,
        questions: sanitizeQuestions(parsed.questions, resume, answers),
        model,
        ...(descriptorRestores.length ? { descriptorRestores } : {}),
        ...(ownerStatements.length ? { ownerStatements } : {}),
      };
    }
  }
  return null;
}
