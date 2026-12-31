import { meteredFetch, rejectAnswer } from "../ai/meter";
import { resumeWriterModels } from "../aiModels";
import { parseTailoredResumeResponse } from "../emailAgent/draftMessage";
import { capToSelection, keepSelectedMustHaves, selectBullets, type BulletSelection, type SelectionJob } from "./bulletSelection";
import { dedupeNearIdenticalBullets } from "./bulletDedupe";
import {
  reindexAnswers,
  restoreDroppedBullets,
  restoreStructure,
  sameStructure,
  withoutUnselected,
  sanitizeAnswers,
  sanitizeQuestions,
  sourceWithAnswers,
  stripAnswerLines,
  type BulletAnswer,
  type BulletQuestion,
} from "./bulletQuestions";
import { skillConfirmations } from "./answerRewrite";
export { confirmedSkillsFor } from "./answerRewrite";
import { confineConfirmedSkills, confinedSkills, placeConfirmations, PLACELESS_INDEX, type ConfinedSkill } from "./confirmedSkills";
import { preserveDescriptors, type DescriptorRestore } from "./descriptorGuard";
import { isMustHaveAnchor } from "./mustHaveConfirm";
import { scrubInventedExperience } from "./noInventedFacts";
import { vectorDatabasesPhrase, withoutPromptExamples } from "./skillPhrasing";
import { affirmativeAnswerText, ownerStatementLines, sourceWithOwnerStatements, withoutOwnerStatements } from "./ownerFacts";
import { dedupeResumeSkills } from "./skills";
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
  /** Paid plans get the stronger writer. */
  premium?: boolean;
  /**
   * The posting to select bullets for (./bulletSelection.ts). When set, the writer gets only
   * the best bullets per role and the jobs and projects that match the posting; the fact
   * guard still reads the full base. Leave unset to have the writer see the whole base
   * (callers that need the output's items to line up with the input's, such as the agent
   * API's question pass).
   */
  select?: SelectionJob | null;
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
  /** What the writer was given, when the run selected bullets. */
  selection?: BulletSelection;
  /** The candidate's confirmed skills and where each may appear (./confirmedSkills.ts). */
  confirmedSkills?: ConfinedSkill[];
}


/**
 * Tailors a resume to one posting under the shared writing standard and proposes the
 * questions that would make it stronger. Every output passes the fact guard; a bullet
 * the guard removes is replaced by the candidate's own wording.
 */
export async function tailorResume(input: TailorInput): Promise<TailorResult | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OpenRouter API key not configured on server");

  const baseContent = input.baseContent ?? {};
  // "#" confirmations are filed by what their words say: under the job or project the answer
  // names, else placeless (skills only), whatever index they were stored under.
  const answers = placeConfirmations(sanitizeAnswers(input.answers), baseContent);
  const confirmed = confinedSkills(skillConfirmations(answers.filter((a) => isMustHaveAnchor(a.bullet)), input.select?.mustHaves ?? []), baseContent);
  const skillsOnly = confirmed.filter((c) => !c.place).map((c) => c.term);
  const ownerStatements = input.instructionsFromOwner ? ownerStatementLines(input.instructions) : [];
  // The writer's input: the selected items and bullets, or the whole base. Answers are stored
  // with the base's item indexes, so they move to the selection's before the writer sees them.
  const selection = input.select ? selectBullets(baseContent, input.select, { answers, instructions: input.instructions }) : undefined;
  const writerContent = selection?.active ? selection.content : baseContent;
  // Placeless confirmations are not about any item: they reach the writer only as skills.
  const itemAnswers = answers.filter((a) => a.index !== PLACELESS_INDEX);
  const writerAnswers = selection?.active ? reindexAnswers(baseContent, writerContent, itemAnswers) : itemAnswers;
  const system = buildTailorSystemPrompt({
    withAnswers: writerAnswers.length > 0,
    withOwnerStatements: ownerStatements.length > 0,
    withConfirmedSkills: skillsOnly.length > 0,
  });
  const posting = input.jobDescription?.trim()
    ? `\n\nJob posting (what the employer wants; not a source of facts about the candidate):\n${input.jobDescription.trim().slice(0, 12000)}`
    : "";
  const answerBlock = writerAnswers.length
    ? `\n\nCandidate answers (facts from the candidate about specific bullets):\n${JSON.stringify(writerAnswers)}`
    : "";
  const skillsOnlyBlock = skillsOnly.length
    ? `\n\nSkills the candidate confirmed without naming a job or project (see CONFIRMED SKILLS: skills section once each, never in a bullet):\n${skillsOnly.map((t) => `- ${t}`).join("\n")}`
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
  const user = `Target company: ${input.company || "not named in the posting"}\nTarget role: ${input.role}${posting}${answerBlock}${skillsOnlyBlock}${instructionBlock}${ownerFactBlock}\n\nCandidate resume JSON:\n${JSON.stringify(writerContent)}`;

  // Fact source: the base, the owner's answers (only what they affirmatively say) and the
  // owner's affirmative statements. Never the posting, never model output.
  const groundedAnswers = answers.map((a) => ({ ...a, answer: affirmativeAnswerText(a.answer) })).filter((a) => a.answer);
  const source = sourceWithOwnerStatements(sourceWithAnswers(baseContent, groundedAnswers), ownerStatements);
  const groundedWriterAnswers = writerAnswers.map((a) => ({ ...a, answer: affirmativeAnswerText(a.answer) })).filter((a) => a.answer);
  const guardOptions = { applicationTarget: { company: input.company, role: input.role } };

  // The plan's writer first, then the standard writer as a fallback. Output is
  // nondeterministic, so each model gets a second try before moving on.
  for (const model of resumeWriterModels(!!input.premium)) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const response = await meteredFetch("write-resume", "https://openrouter.ai/api/v1/chat/completions", {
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
        rejectAnswer(response, "bad-json");
        continue;
      }
      // Every job and project the writer was given must come back: one it drops is lost
      // experience, not a length cut (the selection already made those).
      if (!sameStructure(writerContent, rawResume)) {
        console.error(`tailorResume: ${model} changed the resume's jobs or projects (attempt ${attempt}/2)`);
        rejectAnswer(response, "dropped-jobs");
        continue;
      }
      const scrubbed = withoutOwnerStatements(scrubInventedExperience(source, rawResume, guardOptions));
      const guarded = stripAnswerLines(stripAnswerLines(scrubbed, writerAnswers), groundedWriterAnswers);
      const { resume, descriptorRestores } = finishWritten({
        baseContent,
        writerContent,
        written: rawResume,
        guarded,
        selection,
        grounding: [...groundedAnswers.map((a) => a.answer), ...ownerStatements],
        ownerStatements,
        confirmedSkills: confirmed,
        posting: input.jobDescription,
      });
      return {
        resume,
        questions: sanitizeQuestions(parsed.questions, resume, writerAnswers),
        model,
        ...(descriptorRestores.length ? { descriptorRestores } : {}),
        ...(ownerStatements.length ? { ownerStatements } : {}),
        ...(selection ? { selection } : {}),
        ...(confirmed.length ? { confirmedSkills: confirmed } : {}),
      };
    }
  }
  return null;
}

/**
 * Everything after the fact guard, shared by the tailor writer and the chat's second guard
 * pass (app/ai/tools/file.ts), so both end with the same resume shape:
 * - only what the writer was given (the guard's rebuild from the full base can bring back
 *   left-out jobs and bullets: withoutUnselected and restoreStructure take them out again);
 * - every selected bullet the guard removed, back in the candidate's own words;
 * - no new or dropped descriptor of what a product or employer is (./descriptorGuard.ts);
 * - the must-haves the selection put on the page;
 * - each confirmed skill once: in skills, and in a bullet only of the job or project its
 *   answer names (./confirmedSkills.ts), so it is never an extra bullet either;
 * - Pinecone as "Vector databases (Pinecone)", and no concept phrase the posting never uses
 *   (./skillPhrasing.ts);
 * - no bullet twice in one item, and no item over its per-role cap (both AFTER the restore
 *   passes, which are what put a second copy back);
 * - no padded skills.
 */
export function finishWritten(args: {
  baseContent: any;
  /** What the writer was given: the selection's content, or the whole base. */
  writerContent: any;
  /** The writer's own output, before the guard. */
  written: any;
  /** The guard's output. */
  guarded: any;
  selection?: BulletSelection;
  /** The candidate's affirmative answers and own statements, as text. */
  grounding?: string[];
  ownerStatements?: string[];
  /** The candidate's confirmed skills (confirmedSkillsFor). */
  confirmedSkills?: ConfinedSkill[];
  /** The posting: a concept phrase it never uses is not copied from the prompt's examples. */
  posting?: string;
}): { resume: any; descriptorRestores: DescriptorRestore[] } {
  const { baseContent, writerContent, selection } = args;
  // Puts back what the guard (or the writer) removed from what the writer was given, never
  // what the selection left out.
  const scoped = selection?.active ? withoutUnselected(baseContent, writerContent, args.written, args.guarded) : args.guarded;
  const restored = restoreDroppedBullets(writerContent, restoreStructure(writerContent, scoped));
  // The writer may reword a bullet but not rename, or add to, what a product or employer is.
  const { resume: preserved, restored: descriptorRestores } = preserveDescriptors(baseContent, restored, { grounding: args.grounding });
  // A must-have the selection put on the page stays there, in the candidate's own words if need be.
  const kept = selection ? keepSelectedMustHaves(preserved, selection, selection.onMaster).resume : preserved;
  // A confirmed skill goes in skills, once; in a bullet only where its answer said it was used.
  const confined = args.confirmedSkills?.length ? confineConfirmedSkills(kept, { skills: args.confirmedSkills, base: baseContent }).resume : kept;
  // The same bullet twice in one item: the writer's wording stays, the copy goes.
  const deduped = dedupeNearIdenticalBullets(confined, baseContent).resume;
  // The per-role cap, after every pass that can add a bullet back.
  const capped = selection?.active
    ? capToSelection(deduped, selection, selection.job, { base: baseContent, ownerStatements: args.ownerStatements }).resume
    : deduped;
  // "Vector databases (Pinecone)", and no concept phrase copied from the prompt's examples.
  const phrased = withoutPromptExamples(vectorDatabasesPhrase(capped, baseContent), args.posting);
  // "React + TypeScript, React, TypeScript" reads as padding to a recruiter. Removal only.
  return { resume: dedupeResumeSkills(phrased), descriptorRestores };
}

