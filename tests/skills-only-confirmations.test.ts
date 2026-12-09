/**
 * Must-have confirmations that name no place go in the skills section only, and each
 * confirmed skill appears once.
 *
 * Production (Futran, AI Engineer - Healthcare Domain, template mar): the candidate confirmed
 * TensorFlow, PyTorch and scikit-learn with plain "I have used X" answers. They were filed
 * under experience 0 (Crescent People) by default, so every tailor wove them into the
 * Crescent Bedrock bullet ("…keep generation spend visible. Hands-on with TensorFlow,
 * PyTorch, and scikit-learn." / "…working alongside TensorFlow, PyTorch, and scikit-learn")
 * and repeated each 3-4 times across skills lines, core competencies, the bullet and the summary.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  confineConfirmedSkills,
  confinedSkills,
  confirmationPlace,
  PLACELESS_INDEX,
  placeConfirmations,
  skillMentions,
  skillPattern,
  stripSkills,
} from "../lib/resume/confirmedSkills";
import {
  answersToMustHaveQuestions,
  confirmationsToAnswers,
  mustHaveAnswerText,
  mustHaveQuestionAnswer,
  mustHaveQuestionText,
} from "../lib/resume/mustHaveConfirm";
import { CONFIRMED_SKILLS_KEY, reindexAnswers, sanitizeAnswers, sourceWithAnswers, stripAnswerLines, type BulletAnswer } from "../lib/resume/bulletQuestions";
import { addConfirmedSkills, answerFactSource, rewriteAnsweredBullets, skillConfirmations, withConfirmedSkill } from "../lib/resume/answerRewrite";
import { confirmedSkillsFor, finishWritten, tailorResume } from "../lib/resume/tailorResume";
import { selectBullets, type SelectionJob } from "../lib/resume/bulletSelection";
import { buildTailorSystemPrompt } from "../lib/resume/writingStandard";
import { scoreMustHaves } from "../lib/chat/mustHaves";
import { mergeBulletAnswers } from "../convex/documents";
import { resolveAnswers } from "../convex/agent/resumeQuestions";
import { checkNoInventedExperience } from "./no-invented-experience/checker";

const FIX = path.join(__dirname, "../lib/resume/fixtures/siri-fde");
const base = JSON.parse(fs.readFileSync(path.join(FIX, "base.json"), "utf8")).content;

const FUTRAN_MUST_HAVES = ["Python", "TensorFlow", "PyTorch", "scikit-learn", "LangChain", "RAG", "vector databases", "REST API", "AWS SageMaker", "Java"];
const futran: SelectionJob & { title: string } = {
  title: "AI Engineer - Healthcare Domain (Remote)",
  description: [
    "Required: strong programming skills in Python and/or Java.",
    "Hands-on experience with ML frameworks (TensorFlow, PyTorch, scikit-learn) and/or LLM/GenAI tooling (LangChain, RAG, prompt engineering, vector databases).",
    "Experience building and consuming REST APIs and integrating ML/AI services into full-stack or backend applications.",
    "Familiarity with a cloud AI/ML platform (AWS SageMaker, Azure ML, or GCP Vertex AI).",
    "Hands-on experience with AI coding assistants. Comfortable working with client stakeholders in a regulated healthcare environment.",
  ].join("\n"),
  mustHaves: FUTRAN_MUST_HAVES,
};

/** The three confirmations exactly as stored on the master (bulletAnswers 8-10). */
const STORED: BulletAnswer[] = [
  { section: "experience", index: 0, bullet: "#tensorflow", answer: "I have used TensorFlow" },
  { section: "experience", index: 0, bullet: "#pytorch", answer: "I have used PyTorch" },
  { section: "experience", index: 0, bullet: "#scikit.learn", answer: "I have used scikit-learn" },
];
const ML = ["TensorFlow", "PyTorch", "scikit-learn"];

const CRESCENT = 0;
const DOPE = base.experience.findIndex((e: any) => e.company === "Dope Marketing");
const BEDROCK_BASE: string = base.experience[CRESCENT].details.find((d: string) => d.startsWith("Built LLM pipelines on Amazon Bedrock"));
/** The Crescent bullet exactly as v2b and v2c shipped it (stripSkills); the master has since gained the Claude model names. */
const PROD_V2B =
  "Built LLM pipelines on Amazon Bedrock and AgentCore that turn interviews transcribed with AWS Transcribe into written chapters, routing draft and final passes across Claude Sonnet and Claude Opus, with AI proofreading, image styling, and per-request cost telemetry to keep generation spend visible. Hands-on with TensorFlow, PyTorch, and scikit-learn.";
const PROD_V2C =
  "Built LLM pipelines on Amazon Bedrock and AgentCore that turn interviews transcribed with AWS Transcribe into written chapters, routing draft and final passes across Claude Sonnet and Claude Opus, with AI proofreading, image styling, and per-request cost telemetry that keeps generation spend visible, working alongside TensorFlow, PyTorch, and scikit-learn";

/** The same two additions on the fixture's own Bedrock bullet (for the fact checks). */
const V2B = `${BEDROCK_BASE}. Hands-on with TensorFlow, PyTorch, and scikit-learn.`;
const V2C = `${BEDROCK_BASE.replace("to keep generation", "that keeps generation")}, working alongside TensorFlow, PyTorch, and scikit-learn`;

// ---- 1. placeless or not, from the answer's words -----------------------------------------

describe("confirmationPlace: the answer's words decide where, never the stored index", () => {
  it("the stored Crescent-filed answers name no place", () => {
    for (const a of STORED) expect(confirmationPlace(a.answer, base)).toBeNull();
    expect(confirmationPlace("Yes", base)).toBeNull();
    expect(confirmationPlace("Used it a lot for personal experiments", base)).toBeNull();
  });

  it("an employer, short name, alias, project or unique title names the place", () => {
    expect(confirmationPlace("Yes, at Dope Marketing, for the pricing model", base)).toEqual({ section: "experience", index: DOPE });
    expect(confirmationPlace("Yes, at Dope, for the pricing model", base)).toEqual({ section: "experience", index: DOPE });
    expect(confirmationPlace("Used it at Crescent for the chapter classifier", base)).toEqual({ section: "experience", index: CRESCENT });
    expect(confirmationPlace("For Vous Êtes Héritage's image pipeline", base)).toEqual({ section: "experience", index: CRESCENT });
    expect(confirmationPlace("Yes, on the JobKompass project", base)?.section).toBe("projects");
    expect(confirmationPlace("as Technical Lead on the book platform", base)).toEqual({ section: "experience", index: CRESCENT });
  });

  it("a place that is not on the resume is not a place the resume can show", () => {
    expect(confirmationPlace("Yes, at Google, for ranking", base)).toBeNull();
    expect(confirmationPlace("Yes, in Python notebooks", base)).toBeNull();
  });

  it("placeConfirmations re-files the stored three as placeless and keeps a named one where it says", () => {
    const named: BulletAnswer = { section: "experience", index: 0, bullet: "#pytorch", answer: "Yes, at Dope Marketing, for the pricing model" };
    const out = placeConfirmations([...STORED, named, { section: "experience", index: 0, bullet: "Some bullet", answer: "About 5 users" }], base);
    expect(out.slice(0, 3).map((a) => a.index)).toEqual([PLACELESS_INDEX, PLACELESS_INDEX, PLACELESS_INDEX]);
    expect(out[3]).toMatchObject({ section: "experience", index: DOPE });
    expect(out[4].index).toBe(0);
  });
});

// ---- 1a. answering never files a placeless yes under the first job ----------------------------

describe("answering: a placeless yes is stored placeless, not under index 0", () => {
  const pending = [{ section: "experience" as const, index: 0, bullet: "#tensorflow", question: mustHaveQuestionText("TensorFlow") }];

  it("mustHaveQuestionAnswer", () => {
    expect(mustHaveQuestionAnswer({ term: "TensorFlow", answer: "I have used TensorFlow", content: base, at: { section: "experience", index: 0 } })).toEqual({
      section: "experience",
      index: PLACELESS_INDEX,
      bullet: "#tensorflow",
      answer: "used TensorFlow",
    });
    expect(mustHaveQuestionAnswer({ term: "TensorFlow", answer: "Yes, at Dope Marketing, for the pricing model", content: base, at: { section: "experience", index: 0 } })).toMatchObject({
      index: DOPE,
    });
    expect(mustHaveQuestionAnswer({ term: "TensorFlow", answer: "No", content: base, at: { section: "experience", index: 0 } })).toBeNull();
  });

  it("answersToMustHaveQuestions: by question, and a '#' answer sent as is (the jk resumes answer case)", () => {
    const byQuestion = answersToMustHaveQuestions([{ section: "experience", index: 0, bullet: "#tensorflow", answer: "I have used TensorFlow" }], pending, base, FUTRAN_MUST_HAVES);
    expect(byQuestion.answers[0].index).toBe(PLACELESS_INDEX);
    const asIs = answersToMustHaveQuestions(STORED, [], base, FUTRAN_MUST_HAVES);
    expect(asIs.answers.map((a) => a.index)).toEqual([PLACELESS_INDEX, PLACELESS_INDEX, PLACELESS_INDEX]);
    expect(asIs.answers.map((a) => a.answer)).toEqual(STORED.map((a) => a.answer));
  });

  it("the agent API's {mustHave, answer} form (filed under the first job by default before)", () => {
    const resolved = resolveAnswers(base, [{ mustHave: "PyTorch", answer: "I have used PyTorch" }], []);
    expect(resolved.answers[0].index).toBe(0);
    const out = answersToMustHaveQuestions(resolved.answers, resolved.mustHaveQuestions, base, FUTRAN_MUST_HAVES);
    expect(out.answers[0]).toMatchObject({ bullet: "#pytorch", index: PLACELESS_INDEX });
    expect(out.confirmed[0].term).toBe("PyTorch");
  });

  it("'I have this' in the app names the picked item, so it can still reach that item's bullets", () => {
    const [a] = confirmationsToAnswers([{ term: "GraphQL", section: "experience", index: DOPE, detail: "Built the orders API" }], base);
    expect(a.answer).toBe("Used GraphQL at Dope Marketing. Built the orders API");
    expect(placeConfirmations([a], base)[0]).toMatchObject({ index: DOPE });
    expect(mustHaveAnswerText("GraphQL", "", "Dope Marketing")).toBe("Used GraphQL at Dope Marketing");
    expect(mustHaveAnswerText("GraphQL", "Built the GraphQL API at Dope Marketing", "Dope Marketing")).toBe("Built the GraphQL API at Dope Marketing");
  });

  it("placeless answers survive sanitize, merge and reindex; other negative indexes still do not", () => {
    const placeless = { section: "experience" as const, index: PLACELESS_INDEX, bullet: "#tensorflow", answer: "I have used TensorFlow" };
    expect(sanitizeAnswers([placeless, { ...placeless, bullet: "A real bullet" }, { ...placeless, index: -2 }])).toEqual([placeless]);
    const merged = mergeBulletAnswers([], [placeless, { ...placeless, bullet: "A real bullet" }], 1);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ index: PLACELESS_INDEX, bullet: "#tensorflow" });
    const sel = selectBullets(base, futran);
    expect(reindexAnswers(sel.content, base, [placeless])).toEqual([placeless]);
  });
});

// ---- grounding: still evidence for skills and must-haves ------------------------------------

describe("placeless confirmations still ground the skill and count as must-have evidence", () => {
  it("sourceWithAnswers lists them beside the resume; the checker grounds the skills; stripAnswerLines removes the list", () => {
    const placed = placeConfirmations(STORED, base);
    const source = sourceWithAnswers(base, placed);
    expect(source[CONFIRMED_SKILLS_KEY]).toEqual(STORED.map((a) => a.answer));
    expect(source.experience[CRESCENT].details).toEqual(base.experience[CRESCENT].details);
    const out = structuredClone(base);
    out.skills.technical = [...out.skills.technical.slice(0, 4), "AI & Agents: Amazon Bedrock, TensorFlow, PyTorch, scikit-learn"];
    expect(checkNoInventedExperience(source, out)).toEqual([]);
    expect(checkNoInventedExperience(base, out).map((v) => v.value.toLowerCase())).toEqual(expect.arrayContaining(["tensorflow"]));
    expect(CONFIRMED_SKILLS_KEY in stripAnswerLines({ ...out, [CONFIRMED_SKILLS_KEY]: ["x"] }, [])).toBe(false);
  });

  it("answerFactSource and the must-have score still read them", () => {
    const src = answerFactSource({ baseContent: base, answers: [], groundingAnswers: STORED });
    expect(JSON.stringify(src)).toContain("I have used TensorFlow");
    expect(src.experience[CRESCENT].details).toEqual(base.experience[CRESCENT].details);
    const score = scoreMustHaves(ML, { base, answers: STORED.map((a) => a.answer) });
    expect(score.missing).toEqual([]);
  });

  it("the selection no longer credits Crescent with them, but still counts them as on the master", () => {
    const placed = placeConfirmations(STORED, base);
    const sel = selectBullets(base, futran, { answers: placed });
    expect(sel.onMaster).toEqual(expect.arrayContaining(ML));
  });
});

// ---- the cut itself ----------------------------------------------------------------------

describe("stripSkills: the exact production bullets", () => {
  it("v2b: the added sentence goes", () => {
    expect(stripSkills(PROD_V2B, ML)).toBe(PROD_V2B.replace(" Hands-on with TensorFlow, PyTorch, and scikit-learn.", ""));
    expect(stripSkills(V2B, ML)).toBe(`${BEDROCK_BASE}.`);
  });
  it("v2c: the trailing 'working alongside' phrase goes", () => {
    expect(stripSkills(PROD_V2C, ML)).toBe(PROD_V2C.replace(", working alongside TensorFlow, PyTorch, and scikit-learn", ""));
    expect(stripSkills(PROD_V2C, ["TensorFlow"])).not.toMatch(/visible, PyTorch/);
  });
  it("one item of a longer tool list", () => {
    expect(stripSkills("Trained models with Python, TensorFlow and SQL on AWS", ["TensorFlow"])).toBe("Trained models with Python and SQL on AWS");
    expect(stripSkills("Built a classifier using scikit-learn to route support tickets", ["scikit-learn"])).toBe("Built a classifier to route support tickets");
  });
  it("sklearn and other spellings count as scikit-learn", () => {
    expect(skillPattern("scikit-learn")!.test("sklearn")).toBe(true);
    expect(skillPattern("scikit-learn")!.test("Scikit Learn")).toBe(true);
    expect(skillPattern("PyTorch")!.test("Pytorch")).toBe(true);
    expect(skillPattern("TensorFlow")!.test("TensorFlowJS")).toBe(false);
  });
  it("a bullet that is only the skill list cannot be cut (null: the caller falls back)", () => {
    expect(stripSkills("Hands-on with TensorFlow, PyTorch, and scikit-learn", ML)).toBeNull();
  });
});

// ---- 2. one mention per confirmed skill ------------------------------------------------------

/** The v2b page, as far as these skills go. */
function v2bPage() {
  const page = structuredClone(base);
  page.personalInfo.summary =
    "AI engineer who ships production LLM applications on AWS with Python, LangChain, RAG and vector databases, with hands-on TensorFlow, PyTorch, and scikit-learn.";
  page.skills.technical = [
    "Languages: Python, Java, SQL, TypeScript, JavaScript",
    "AI & Agents: LLM, Amazon Bedrock, AgentCore, LangChain, TensorFlow, PyTorch, scikit-learn, Claude API, OpenAI",
    "Data: PostgreSQL, DynamoDB, Pinecone, RAG, vector databases",
    "ML Frameworks: TensorFlow, PyTorch, sklearn",
  ];
  page.coreCompetencies = [...base.coreCompetencies, "TensorFlow", "PyTorch", "scikit-learn"];
  page.experience[CRESCENT].details = [V2B, ...base.experience[CRESCENT].details.filter((d: string) => d !== BEDROCK_BASE).slice(0, 2)];
  return page;
}

describe("confineConfirmedSkills: each confirmed skill once", () => {
  const skills = confirmedSkillsFor(STORED, base, FUTRAN_MUST_HAVES);

  it("the stored three are skills-only", () => {
    expect(skills.map((s) => s.term)).toEqual(ML);
    expect(skills.every((s) => s.place === null)).toBe(true);
  });

  it("v2b: skills once, summary kept, out of core competencies and the Crescent bullet", () => {
    const before = v2bPage();
    for (const t of ML) expect(skillMentions(before, t).total).toBeGreaterThanOrEqual(4);
    const { resume, bullets } = confineConfirmedSkills(before, { skills, base });
    for (const t of ML) {
      expect(skillMentions(resume, t)).toEqual({ skills: 1, coreCompetencies: 0, summary: 1, bullets: 0, total: 2 });
    }
    expect(resume.experience[CRESCENT].details[0]).toBe(`${BEDROCK_BASE}.`);
    expect(resume.skills.technical).toContain("AI & Agents: LLM, Amazon Bedrock, AgentCore, LangChain, TensorFlow, PyTorch, scikit-learn, Claude API, OpenAI");
    expect(resume.skills.technical.some((l: string) => l.startsWith("ML Frameworks"))).toBe(false);
    expect(resume.coreCompetencies).toEqual(base.coreCompetencies);
    expect(bullets.length).toBe(3);
    // Nothing the cut leaves is new.
    const source = sourceWithAnswers(base, placeConfirmations(STORED, base));
    expect(checkNoInventedExperience(source, resume)).toEqual([]);
  });

  it("a placed confirmation stays in one bullet of the item its answer names, and nowhere else", () => {
    const answers: BulletAnswer[] = [{ section: "experience", index: 0, bullet: "#pytorch", answer: "Used PyTorch. At Dope Marketing, for the record lookup model" }];
    const placed = confirmedSkillsFor(answers, base, FUTRAN_MUST_HAVES);
    expect(placed).toEqual([{ term: "PyTorch", place: { section: "experience", name: "Dope Marketing" } }]);
    const page = structuredClone(base);
    page.skills.technical = ["AI & Agents: PyTorch, LangChain"];
    page.experience[DOPE].details = [`${base.experience[DOPE].details[1]}, with a PyTorch lookup model`, `${base.experience[DOPE].details[0]} using PyTorch`];
    page.experience[CRESCENT].details = [`${BEDROCK_BASE}, using PyTorch`];
    const { resume } = confineConfirmedSkills(page, { skills: placed, base });
    expect(resume.experience[DOPE].details[0]).toContain("PyTorch");
    expect(resume.experience[DOPE].details[1]).toBe(base.experience[DOPE].details[0]);
    expect(resume.experience[CRESCENT].details[0]).toBe(BEDROCK_BASE);
    expect(skillMentions(resume, "PyTorch").bullets).toBe(1);
  });

  it("a mention the base resume itself makes is the candidate's own wording and stays", () => {
    const own = structuredClone(base);
    own.experience[DOPE].details = [`${base.experience[DOPE].details[0]} with TensorFlow`];
    const page = structuredClone(own);
    const { resume } = confineConfirmedSkills(page, { skills: confirmedSkillsFor(STORED, own), base: own });
    expect(resume.experience[DOPE].details[0]).toContain("TensorFlow");
  });

  it("an added bullet that only exists for the skill is dropped, never kept as an extra", () => {
    const page = structuredClone(base);
    page.experience[CRESCENT].details = [BEDROCK_BASE, "Applied TensorFlow, PyTorch and scikit-learn models to client classification work"];
    const { resume } = confineConfirmedSkills(page, { skills, base });
    expect(resume.experience[CRESCENT].details).toEqual([BEDROCK_BASE]);
  });
});

describe("addConfirmedSkills: the skills line, not core competencies or the last category", () => {
  it("goes in the AI line, and core competencies stay as they were", () => {
    const resume = structuredClone(base);
    const source = sourceWithAnswers(base, placeConfirmations(STORED, base));
    const out = addConfirmedSkills({ resume, baseContent: base, source, confirmations: skillConfirmations(placeConfirmations(STORED, base), FUTRAN_MUST_HAVES) }).resume;
    const ai = out.skills.technical.find((l: string) => l.startsWith("AI & Agents:"));
    expect(ai).toMatch(/TensorFlow, PyTorch, scikit-learn$/);
    expect(out.skills.technical.at(-1)).toBe(base.skills.technical.at(-1));
    expect(out.coreCompetencies).toEqual(base.coreCompetencies);
  });
  it("withConfirmedSkill on a flat (Joseph-style) list inserts after the AI group", () => {
    expect(withConfirmedSkill(["Languages: Python", "Java", "AI: LangChain", "Bedrock", "Cloud: AWS"], "PyTorch")).toEqual([
      "Languages: Python",
      "Java",
      "AI: LangChain",
      "Bedrock",
      "PyTorch",
      "Cloud: AWS",
    ]);
    expect(withConfirmedSkill(["Languages: Python", "Cloud: AWS"], "PyTorch")).toBeNull();
    expect(withConfirmedSkill(["Python", "AWS"], "PyTorch")).toEqual(["Python", "AWS", "PyTorch"]);
  });
});

// ---- through the real writer path (model mocked) ------------------------------------------------

describe("tailorResume with the stored Crescent-filed confirmations", () => {
  let replies: unknown[] = [];
  const bodies: any[] = [];
  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = "test-key";
    bodies.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init: any) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ resume: replies[0], questions: [] }) }, finish_reason: "stop" }] }), { status: 200 });
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const reply = (sel: ReturnType<typeof selectBullets>) => {
    const r = structuredClone(sel.content);
    r.experience[0].details = r.experience[0].details.map((d: string) => (d === BEDROCK_BASE ? V2C : d));
    r.skills.technical = [
      "Languages: Python, Java, SQL",
      "AI & Agents: LLM, Generative AI RAG/search, LangChain, TensorFlow, PyTorch, scikit-learn, Amazon Bedrock, OpenAI",
      "Data: PostgreSQL, DynamoDB, Pinecone, vector databases, RAG, Generative AI RAG/search",
    ];
    r.coreCompetencies = [...(r.coreCompetencies ?? []), "TensorFlow", "PyTorch", "scikit-learn"];
    r.personalInfo.summary = "AI engineer who ships production LLM applications with Python, LangChain, RAG and vector databases, with hands-on TensorFlow, PyTorch, and scikit-learn.";
    return r;
  };

  it("the writer gets them as skills only, and the page has each once in skills and never in a bullet", async () => {
    const sel = selectBullets(base, futran, { answers: placeConfirmations(STORED, base) });
    expect(sel.content.experience[0].details).toContain(BEDROCK_BASE);
    replies = [reply(sel)];
    const out = await tailorResume({ baseContent: base, company: "Futran", role: futran.title, jobDescription: futran.description, select: futran, answers: STORED, instructionsFromOwner: true });
    const user: string = bodies[0].messages[1].content;
    const system: string = bodies[0].messages[0].content;
    expect(system).toContain("CONFIRMED SKILLS");
    expect(user).toContain("Skills the candidate confirmed without naming a job or project");
    expect(user).not.toContain("#tensorflow");
    const r = out!.resume;
    for (const t of ML) {
      const m = skillMentions(r, t);
      expect(m.bullets).toBe(0);
      expect(m.coreCompetencies).toBe(0);
      expect(m.skills).toBe(1);
      expect(m.total).toBeLessThanOrEqual(2);
    }
    expect(r.experience[0].details).toContain(V2C.replace(", working alongside TensorFlow, PyTorch, and scikit-learn", ""));
    // Extras: Pinecone as one phrase, and no "Generative AI RAG/search" (the posting never says it).
    expect(r.skills.technical).toContain("Data: PostgreSQL, DynamoDB, Vector databases (Pinecone), RAG");
    expect(JSON.stringify(r)).not.toContain("Generative AI RAG/search");
    expect(out!.confirmedSkills?.map((c) => c.term)).toEqual(ML);
  });

  it("finishWritten (the chat's shared pass) drops an owner-stated extra bullet made of them", () => {
    const sel = selectBullets(base, futran, { answers: placeConfirmations(STORED, base) });
    const written = structuredClone(sel.content);
    written.experience[0].details = [...written.experience[0].details, "Hands-on with TensorFlow, PyTorch, and scikit-learn for client ML work"];
    const { resume } = finishWritten({
      baseContent: base,
      writerContent: sel.content,
      written,
      guarded: written,
      selection: sel,
      ownerStatements: ["I live in Atlanta"],
      confirmedSkills: confirmedSkillsFor(STORED, base, FUTRAN_MUST_HAVES),
      posting: futran.description,
    });
    expect(resume.experience[0].details).toEqual(sel.content.experience[0].details);
  });
});

describe("the answers update: a placeless yes goes in skills only", () => {
  it("no bullet target for it; the skill is added once", async () => {
    const tailored = structuredClone(base);
    const complete = vi.fn(async () => null);
    const out = await rewriteAnsweredBullets(
      {
        baseContent: base,
        tailoredContent: tailored,
        company: "Futran",
        role: futran.title,
        answers: [{ section: "experience", index: PLACELESS_INDEX, bullet: "#tensorflow", answer: "used TensorFlow" }],
        skillTerms: FUTRAN_MUST_HAVES,
      },
      { complete },
    );
    expect(complete).not.toHaveBeenCalled();
    expect(out!.confirmed).toEqual([{ term: "TensorFlow", section: "experience", index: PLACELESS_INDEX, skillAdded: true }]);
    expect(skillMentions(out!.resume, "TensorFlow")).toMatchObject({ skills: 1, bullets: 0, coreCompetencies: 0 });
  });
});

describe("the writer prompt", () => {
  it("has the confirmed-skills rule only when there are any, and the one-mention rule always", () => {
    expect(buildTailorSystemPrompt()).not.toContain("CONFIRMED SKILLS");
    expect(buildTailorSystemPrompt({ withConfirmedSkills: true })).toContain("Never put them in any experience or project bullet");
    expect(buildTailorSystemPrompt()).toContain("ONE MENTION PER SKILL");
    expect(buildTailorSystemPrompt()).toContain('"Vector databases (Pinecone)"');
    expect(buildTailorSystemPrompt({ withAnswers: true })).toContain("Never put it in any other item's bullet");
  });
});

describe("confinedSkills: a named place wins over none for the same skill", () => {
  it("keeps one entry per skill", () => {
    const c = confinedSkills(
      [
        { term: "PyTorch", section: "experience", index: PLACELESS_INDEX },
        { term: "PyTorch", section: "experience", index: DOPE },
      ],
      base,
    );
    expect(c).toEqual([{ term: "PyTorch", place: { section: "experience", name: "Dope Marketing" } }]);
  });
});

describe("stripSkills: case", () => {
  it("matches the skill in any case inside a trailing phrase", () => {
    expect(stripSkills("Built the chapter classifier, working alongside tensorflow and pytorch", ["TensorFlow", "PyTorch"])).toBe("Built the chapter classifier");
  });
});
