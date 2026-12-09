import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/resume/tailorResume", () => ({ tailorResume: vi.fn() }));
vi.mock("@/lib/chat/mustHaves", async (orig) => ({
  ...(await orig<typeof import("@/lib/chat/mustHaves")>()),
  mustHavesForJob: vi.fn(async () => ["React", "GraphQL", "Jest"]),
  countPdfPages: vi.fn(async () => 1),
}));

import {
  confirmationsToAnswers,
  isMustHaveAnchor,
  mustHaveAnchor,
  mustHaveAnswer,
  mustHaveAnswerText,
  mustHaveView,
  pickMustHaveView,
  resumeItemOptions,
} from "@/lib/resume/mustHaveConfirm";
import { bulletSimilarity, sanitizeAnswers, sanitizeQuestions, sourceWithAnswers } from "@/lib/resume/bulletQuestions";
import { AnswersNotUsedError, mergeAnswers, remainingQuestions, tailorAndSaveWith, updateWithAnswersWith, type TailorStore } from "@/lib/resume/tailorCore";
import { answerTargets, confirmedSkillTerm, rewriteAnsweredBullets, skillConfirmations, type CompleteFn } from "@/lib/resume/answerRewrite";
import { templatedQuestions } from "@/convex/agent/resumeQuestions";
import { affirmativeAnswerText } from "@/lib/resume/ownerFacts";
import { scoreMustHaves } from "@/lib/chat/mustHaves";
import { buildTailorSystemPrompt } from "@/lib/resume/writingStandard";
import { tailorResume } from "@/lib/resume/tailorResume";
import { mergeBulletAnswers } from "@/convex/documents";

const base = {
  personalInfo: { firstName: "Sam", lastName: "Rivera" },
  experience: [
    { company: "Acme", title: "Frontend Engineer", date: "2023", details: ["Built the React checkout used by 40k shoppers"] },
    { company: "Globex", title: "", date: "2021", details: ["Shipped the admin dashboard"] },
  ],
  projects: [{ name: "Trailhead", details: ["Wrote a trail map app"] }],
  skills: { technical: ["React", "TypeScript"] },
};

describe("mustHaveView", () => {
  it("reads the stored tailoring shape: met terms first with evidence, then missing", () => {
    const view = mustHaveView({
      total: 5,
      met: ["React", "TypeScript"],
      missing: ["GraphQL", "Next.js", "Jest"],
      matched: [{ term: "React", evidence: "Built the React checkout" }],
    });
    expect(view).toEqual({
      total: 5,
      metCount: 2,
      rows: [
        { term: "React", met: true, evidence: "Built the React checkout" },
        { term: "TypeScript", met: true },
        { term: "GraphQL", met: false },
        { term: "Next.js", met: false },
        { term: "Jest", met: false },
      ],
    });
  });

  it("reads the scorecard shape, where met is a count and matched names the terms", () => {
    const view = mustHaveView({ met: 2, total: 5, missing: ["GraphQL", "Next.js", "Jest"], matched: [{ term: "React", evidence: "x" }, { term: "TypeScript", evidence: "y" }] });
    expect(view?.metCount).toBe(2);
    expect(view?.rows.map((r) => [r.term, r.met])).toEqual([["React", true], ["TypeScript", true], ["GraphQL", false], ["Next.js", false], ["Jest", false]]);
  });

  it("keeps the count when an older scorecard has no matched list", () => {
    const view = mustHaveView({ met: 2, total: 5, missing: ["GraphQL", "Next.js", "Jest"] });
    expect(view).toMatchObject({ total: 5, metCount: 2 });
    expect(view?.rows.every((r) => !r.met)).toBe(true);
  });

  it("returns null for nothing to show and never counts a term as both met and missing", () => {
    expect(mustHaveView(undefined)).toBeNull();
    expect(mustHaveView({ total: 0, met: [], missing: [] })).toBeNull();
    expect(mustHaveView({ met: ["Jest"], missing: ["Jest"], total: 1 })?.rows).toEqual([{ term: "Jest", met: false }]);
  });

  it("pickMustHaveView takes the freshest usable source", () => {
    const stale = { total: 2, met: ["React"], missing: ["GraphQL"] };
    const fresh = { total: 2, met: ["React", "GraphQL"], missing: [] };
    expect(pickMustHaveView(null, fresh, stale)?.metCount).toBe(2);
    expect(pickMustHaveView(null, undefined, stale)?.metCount).toBe(1);
    expect(pickMustHaveView(null, undefined)).toBeNull();
  });
});

describe("resumeItemOptions", () => {
  it("lists jobs then projects with the indexes the base resume uses", () => {
    expect(resumeItemOptions(base)).toEqual([
      { section: "experience", index: 0, label: "Frontend Engineer, Acme" },
      { section: "experience", index: 1, label: "Globex" },
      { section: "projects", index: 0, label: "Trailhead" },
    ]);
    expect(resumeItemOptions(null)).toEqual([]);
    expect(resumeItemOptions({ experience: [{}] })).toEqual([{ section: "experience", index: 0, label: "Job 1" }]);
  });
});

describe("confirmed must-have as an answer", () => {
  it("is filed under a one-token anchor", () => {
    expect(mustHaveAnchor("GraphQL")).toBe("#graphql");
    expect(mustHaveAnchor("Next.js")).toBe("#next.js");
    expect(mustHaveAnchor(" Copilot  Studio ")).toBe("#copilot.studio");
    expect(isMustHaveAnchor("#graphql")).toBe(true);
    expect(isMustHaveAnchor("Built the React checkout")).toBe(false);
  });

  it("uses only the candidate's words, with the term leading so the guard can ground it", () => {
    expect(mustHaveAnswerText("GraphQL")).toBe("Used GraphQL");
    expect(mustHaveAnswerText("GraphQL", "built the orders API.")).toBe("Used GraphQL. Built the orders API");
    expect(mustHaveAnswerText("Jest", "Wrote Jest tests for checkout")).toBe("Wrote Jest tests for checkout");
    expect(mustHaveAnswerText("Jest", "x".repeat(500)).length).toBeLessThan(220);
  });

  it("needs a real job or project to attach to", () => {
    expect(mustHaveAnswer("GraphQL", null)).toBeNull();
    expect(mustHaveAnswer("", { section: "experience", index: 0 })).toBeNull();
    expect(mustHaveAnswer("GraphQL", { section: "experience", index: -2 })).toBeNull();
    // -1 is the placeless index: a skill not tied to any job (lib/resume/confirmedSkills.ts).
    expect(mustHaveAnswer("GraphQL", { section: "experience", index: -1 })).toEqual({ section: "experience", index: -1, bullet: "#graphql", answer: "Used GraphQL" });
    expect(mustHaveAnswer("GraphQL", { section: "projects", index: 0 }, "Trail API")).toEqual({
      section: "projects", index: 0, bullet: "#graphql", answer: "Used GraphQL. Trail API",
    });
  });

  it("sends one answer per term and survives the answers route's sanitizer unchanged", () => {
    const answers = confirmationsToAnswers([
      { term: "GraphQL", section: "experience", index: 0 },
      { term: "Jest", section: "experience", index: 0, detail: "Wrote Jest tests for checkout" },
      { term: "GraphQL", section: "experience", index: 1, detail: "admin API" },
    ]);
    expect(answers).toEqual([
      { section: "experience", index: 1, bullet: "#graphql", answer: "Used GraphQL. Admin API" },
      { section: "experience", index: 0, bullet: "#jest", answer: "Wrote Jest tests for checkout" },
    ]);
    expect(sanitizeAnswers(answers)).toEqual(answers);
  });

  it("does not replace a number answer, or another confirmed skill, in the same slot", () => {
    const numberAnswer = { section: "experience" as const, index: 0, bullet: "Built the GraphQL checkout API", answer: "40k shoppers", answeredAt: 1 };
    expect(bulletSimilarity("#graphql", numberAnswer.bullet)).toBe(0);
    const merged = mergeBulletAnswers([numberAnswer], [
      mustHaveAnswer("GraphQL", { section: "experience", index: 0 })!,
      mustHaveAnswer("Jest", { section: "experience", index: 0 })!,
    ], 2);
    expect(merged.map((a) => a.bullet)).toEqual(["Built the GraphQL checkout API", "#graphql", "#jest"]);
    expect(mergeAnswers([numberAnswer], [mustHaveAnswer("GraphQL", { section: "experience", index: 0 })!])).toHaveLength(2);
  });

  it("does not hide a question about a real bullet", () => {
    const answers = [mustHaveAnswer("React", { section: "experience", index: 0 })!];
    const qs = sanitizeQuestions([{ section: "experience", index: 0, bullet: "Built the React checkout used by 40k shoppers", question: "How much faster?" }], base, answers);
    expect(qs).toHaveLength(1);
  });

  it("grounds the term under the chosen item only, and counts it as met", () => {
    const answer = mustHaveAnswer("GraphQL", { section: "experience", index: 0 }, "built the orders API")!;
    expect(affirmativeAnswerText(answer.answer)).toContain("GraphQL");
    const source = sourceWithAnswers(base, [answer]) as typeof base;
    expect(source.experience[0].details).toContain("Used GraphQL. Built the orders API");
    expect(source.experience[1].details).toEqual(base.experience[1].details);
    expect(scoreMustHaves(["GraphQL", "Jest"], base).missing).toEqual(["GraphQL", "Jest"]);
    const after = scoreMustHaves(["GraphQL", "Jest"], { base, answers: [answer.answer] });
    expect(after.met).toEqual(["GraphQL"]);
    expect(after.missing).toEqual(["Jest"]);
  });

  it("tells the writer what a # answer is", () => {
    expect(buildTailorSystemPrompt({ withAnswers: true })).toContain('starts with "#"');
  });
});

describe("in-place rewrite keeps must-haves on the document", () => {
  beforeEach(() => vi.mocked(tailorResume).mockReset());

  function store(): TailorStore & { tailoring: any[] } {
    const tailoring: any[] = [];
    return {
      tailoring,
      saveAnswers: vi.fn(async () => {}),
      renderPdf: vi.fn(async () => new Uint8Array([1, 2])),
      storePdf: vi.fn(async () => "s1" as any),
      insertResume: vi.fn(async () => "new" as any),
      replaceResume: vi.fn(async () => {}),
      setTailorMeta: vi.fn(async () => {}),
      setTailoring: vi.fn(async (_id, t) => { tailoring.push(t); }),
    };
  }

  it("stores the rescored must-haves after a confirmed skill, which goes on the page even if the writer left it out", async () => {
    // The writer returns the base as it is: no GraphQL anywhere. The confirmation still lands
    // in skills (same checker as the answers update), so the final page shows it.
    vi.mocked(tailorResume).mockResolvedValue({ resume: base, questions: [], model: "m" } as any);
    const s = store();
    await tailorAndSaveWith(s, {
      baseResume: { _id: "base1" as any, content: base, bulletAnswers: [] },
      job: { _id: "job1" as any, title: "Frontend Engineer", company: "Initech", description: "x" },
      templateId: "jake",
      premium: false,
      extraAnswers: [mustHaveAnswer("GraphQL", { section: "experience", index: 0 })!],
      replaceResumeId: "tailored1" as any,
    });
    expect(s.insertResume).not.toHaveBeenCalled();
    expect(s.tailoring).toHaveLength(1);
    expect(s.tailoring[0].mustHaves).toMatchObject({ total: 3, met: ["React", "GraphQL"], missing: ["Jest"] });
    expect(vi.mocked(s.replaceResume!).mock.calls[0][0].content.skills?.technical).toContain("GraphQL");
  });

  it("still finishes when the backend has no setResumeTailoring yet", async () => {
    vi.mocked(tailorResume).mockResolvedValue({ resume: base, questions: [], model: "m" } as any);
    const s = store();
    s.setTailoring = vi.fn(async () => { throw new Error("Could not find public function"); });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await tailorAndSaveWith(s, {
      baseResume: { _id: "base1" as any, content: base },
      job: { title: "Frontend Engineer", company: "Initech" },
      templateId: "jake",
      premium: false,
      replaceResumeId: "tailored1" as any,
    });
    expect(out.resumeId).toBe("tailored1");
    warn.mockRestore();
  });
});

describe("answers update on the tailored resume with confirmed must-haves", () => {
  // The first pass reworded the Acme bullet; the base has no GraphQL or Jest anywhere.
  const TAILORED_CHECKOUT = "Delivered the React checkout that 40k shoppers use";
  const tailored = {
    ...base,
    experience: [{ ...base.experience[0], details: [TAILORED_CHECKOUT] }, base.experience[1]],
    skills: { technical: ["React", "TypeScript"] },
  };
  const job = { _id: "job1" as any, title: "Frontend Engineer", company: "Initech", description: "React, GraphQL, Jest" };
  // As the app sends them (confirmationsToAnswers with the resume): each names the job picked,
  // which is what lets the skill go in that job's bullet.
  const graphql = mustHaveAnswer("GraphQL", { section: "experience", index: 0 }, "built the orders API", "Acme")!;
  const jest = mustHaveAnswer("Jest", { section: "experience", index: 0 }, "Wrote Jest tests for checkout", "Acme")!;
  const numberAnswer = { section: "experience" as const, index: 1, bullet: "Shipped the admin dashboard", answer: "About 12 ops staff use it daily" };

  function store(): TailorStore & { tailoring: any[]; replaced: any[] } {
    const tailoring: any[] = [];
    const replaced: any[] = [];
    return {
      tailoring,
      replaced,
      saveAnswers: vi.fn(async () => {}),
      renderPdf: vi.fn(async () => new Uint8Array([1, 2])),
      storePdf: vi.fn(async () => "s1" as any),
      insertResume: vi.fn(async () => { throw new Error("an update must not insert"); }),
      replaceResume: vi.fn(async (row) => { replaced.push(row); }),
      setTailorMeta: vi.fn(async () => {}),
      setTailoring: vi.fn(async (_id, t) => { tailoring.push(t); }),
    };
  }

  const input = (answers: any[], content: any = tailored) => ({
    baseResume: { _id: "base1" as any, name: "Base", content: base, bulletAnswers: [] },
    tailoredResume: { _id: "tailored1" as any, content, fileName: "Sam_Initech.pdf", pendingQuestions: [] },
    job,
    templateId: "jake",
    premium: false,
    answers,
  });

  /** A writer that returns these bullets by id, and records what it was asked. */
  const writer = (bullets: Record<string, string>) => {
    const prompts: string[] = [];
    const complete: CompleteFn = vi.fn(async ({ user }) => {
      prompts.push(user);
      return JSON.stringify({ bullets: Object.entries(bullets).map(([id, text]) => ({ id, text })) });
    });
    const rewrite = vi.fn(async (args: any) => rewriteAnsweredBullets(args, { complete }));
    return { rewrite, prompts };
  };

  beforeEach(() => {
    process.env.OPENROUTER_API_KEY ??= "test";
  });

  it("confirm only: adds the skill, works it into one bullet of the picked job, and stores it as met", async () => {
    const s = store();
    const { rewrite, prompts } = writer({ "experience-0-0": "Delivered the React checkout on GraphQL that 40k shoppers use" });
    const out = await updateWithAnswersWith(s, input([graphql]), { rewrite });

    // The model was told which bullet takes which skill.
    expect(prompts[0]).toContain('"skill":"GraphQL"');
    const content = s.replaced[0].content;
    expect(content.skills.technical).toEqual(["React", "TypeScript", "GraphQL"]);
    expect(content.experience[0].details).toEqual(["Delivered the React checkout on GraphQL that 40k shoppers use"]);
    expect(content.experience[1].details).toEqual(base.experience[1].details);
    expect(out.confirmed).toEqual([
      { term: "GraphQL", section: "experience", index: 0, skillAdded: true, bullet: { from: TAILORED_CHECKOUT, to: "Delivered the React checkout on GraphQL that 40k shoppers use" } },
    ]);
    // Re-scored and saved on the document: the confirmed term now counts as met.
    expect(s.tailoring[0].mustHaves).toMatchObject({ total: 3, met: ["React", "GraphQL"], missing: ["Jest"] });
    expect(out.scorecard.mustHaves).toMatchObject({ met: 2, total: 3 });
    expect(s.tailoring[0].changes.find((c: any) => c.section === "skills").note).toBe("Added GraphQL from your answers");
  });

  it("uses the posting's spelling for the skill", async () => {
    const answer = { section: "experience" as const, index: 0, bullet: "#graphql", answer: "graphql for the orders api" };
    const { rewrite } = writer({});
    const s = store();
    const out = await updateWithAnswersWith(s, input([answer]), { rewrite });
    expect(out.confirmed?.[0].term).toBe("GraphQL");
    expect(s.replaced[0].content.skills.technical).toContain("GraphQL");
  });

  it("mixed batch: a number answer and a confirmed skill both go in", async () => {
    const s = store();
    const { rewrite } = writer({
      "experience-1-0": "Shipped the admin dashboard that about 12 ops staff use daily",
      "experience-0-0": "Delivered the React checkout that 40k shoppers use, covered by Jest tests",
    });
    const out = await updateWithAnswersWith(s, input([numberAnswer, jest]), { rewrite });
    const content = s.replaced[0].content;
    expect(content.experience[0].details).toEqual(["Delivered the React checkout that 40k shoppers use, covered by Jest tests"]);
    expect(content.experience[1].details).toEqual(["Shipped the admin dashboard that about 12 ops staff use daily"]);
    expect(content.skills.technical).toEqual(["React", "TypeScript", "Jest"]);
    expect(out.applied).toHaveLength(2);
    expect(out.confirmed?.map((c) => c.term)).toEqual(["Jest"]);
    expect(s.tailoring[0].mustHaves).toMatchObject({ met: ["React", "Jest"], missing: ["GraphQL"] });
  });

  it("mixed batch: a rejected number answer does not block the confirmed skill", async () => {
    const s = store();
    const { rewrite } = writer({ "experience-1-0": "Shipped the admin dashboard on Kubernetes for 9,000 users" });
    const out = await updateWithAnswersWith(s, input([numberAnswer, graphql]), { rewrite });
    expect(out.applied).toEqual([]);
    expect(out.confirmed?.[0]).toMatchObject({ term: "GraphQL", skillAdded: true });
    expect(s.replaced[0].content.experience[1].details).toEqual(base.experience[1].details);
  });

  it("keeps the skills entry and the tailored bullet when the bullet rewrite is rejected", async () => {
    for (const bad of [
      // Invents a number and an outcome.
      "Delivered the React checkout on GraphQL for 90k shoppers, cutting load time by 50%",
      // Does not name the skill at all.
      "Delivered the React checkout that 40k shoppers rely on",
    ]) {
      const s = store();
      const { rewrite } = writer({ "experience-0-0": bad });
      const out = await updateWithAnswersWith(s, input([graphql]), { rewrite });
      const content = s.replaced[0].content;
      expect(content.experience[0].details).toEqual([TAILORED_CHECKOUT]);
      expect(content.skills.technical).toEqual(["React", "TypeScript", "GraphQL"]);
      expect(out.applied).toEqual([]);
      expect(out.confirmed).toEqual([{ term: "GraphQL", section: "experience", index: 0, skillAdded: true }]);
      expect(s.tailoring[0].mustHaves.met).toContain("GraphQL");
    }
  });

  it("still adds a confirmed skill when no model answers", async () => {
    const s = store();
    const rewrite = vi.fn(async (args: any) => rewriteAnsweredBullets(args, { complete: vi.fn(async () => "sorry") }));
    const out = await updateWithAnswersWith(s, input([graphql]), { rewrite });
    expect(s.replaced[0].content.skills.technical).toContain("GraphQL");
    expect(s.replaced[0].content.experience[0].details).toEqual([TAILORED_CHECKOUT]);
    expect(out.confirmed).toHaveLength(1);
  });

  it("does not repeat a skill a combined entry already names", async () => {
    const withCombined = { ...tailored, skills: { technical: ["React + GraphQL", "TypeScript"], additional: ["GraphQL"] } };
    const s = store();
    const { rewrite } = writer({ "experience-0-0": "Delivered the React checkout on GraphQL that 40k shoppers use" });
    const out = await updateWithAnswersWith(s, input([graphql], withCombined), { rewrite });
    expect(s.replaced[0].content.skills).toEqual({ technical: ["React + GraphQL", "TypeScript"], additional: [] });
    expect(out.confirmed?.[0]).toMatchObject({ term: "GraphQL", skillAdded: false });
    expect(out.applied).toHaveLength(1);
  });

  it("adds a confirmed skill inside a grouped skills line without duplicating it", async () => {
    const grouped = { ...tailored, skills: { technical: ["Frontend: React, TypeScript"] } };
    const s = store();
    const { rewrite } = writer({});
    await updateWithAnswersWith(s, input([graphql, { ...graphql }], grouped), { rewrite });
    // A labelled list with no AI / ML line: a bare entry would render inside the last
    // category's line, so the skill goes in additional.
    expect(s.replaced[0].content.skills).toEqual({ technical: ["Frontend: React, TypeScript"], additional: ["GraphQL"] });
  });

  it("does not ground a skill the answer denies, so nothing is used or charged", async () => {
    const s = store();
    const { rewrite } = writer({ "experience-0-0": "Delivered the React checkout on GraphQL that 40k shoppers use" });
    const denied = { ...graphql, answer: "Never used GraphQL" };
    await expect(updateWithAnswersWith(s, input([denied]), { rewrite })).rejects.toBeInstanceOf(AnswersNotUsedError);
    expect(s.replaced).toEqual([]);
  });

  it("resolves anchors back to the term the candidate wrote", () => {
    expect(confirmedSkillTerm("#copilot.studio", "Used Copilot Studio. Built two agents")).toBe("Copilot Studio");
    expect(confirmedSkillTerm("#next.js", "Used Next.js")).toBe("Next.js");
    expect(confirmedSkillTerm("#c++", "Used C++ for the engine")).toBe("C++");
    expect(confirmedSkillTerm("#graphql", "Used GraphQL", ["GraphQL", "Jest"])).toBe("GraphQL");
    expect(confirmedSkillTerm("#graphql", "I did not use GraphQL")).toBeNull();
    expect(confirmedSkillTerm("#graphql", "Built the orders API")).toBeNull();
    expect(skillConfirmations([numberAnswer, graphql])).toEqual([
      { section: "experience", index: 0, anchor: "#graphql", term: "GraphQL", answer: "Used GraphQL at Acme. Built the orders API" },
    ]);
  });
});

describe("stored # answers on the base resume", () => {
  const stored = [
    { ...mustHaveAnswer("GraphQL", { section: "experience", index: 0 }, "built the orders API", "Acme")!, answeredAt: 1 },
    { section: "experience" as const, index: 1, bullet: "Shipped the admin dashboard", answer: "About 12 ops staff", answeredAt: 1 },
  ];

  it("do not hide templated questions about real bullets, and are never a target on their own", () => {
    const qs = templatedQuestions(base, sanitizeAnswers(stored));
    expect(qs.map((q) => q.bullet)).toContain("Wrote a trail map app");
    // The number answer still suppresses its own bullet's question.
    expect(qs.map((q) => q.bullet)).not.toContain("Shipped the admin dashboard");
    expect(answerTargets(base, sanitizeAnswers(stored)).map((t) => t.bullet)).toEqual(["Shipped the admin dashboard"]);
    expect(remainingQuestions(
      [{ id: "q1", section: "experience", index: 0, bullet: base.experience[0].details[0], question: "How much faster?" }],
      sanitizeAnswers(stored),
      base,
    )).toHaveLength(1);
  });

  it("a later full re-tailor grounds the skill under the picked job, keeps every real bullet and scores it met", async () => {
    const realTailor = (await vi.importActual<typeof import("@/lib/resume/tailorResume")>("@/lib/resume/tailorResume")).tailorResume;
    vi.mocked(tailorResume).mockReset();
    vi.mocked(tailorResume).mockImplementation(realTailor);
    process.env.OPENROUTER_API_KEY ??= "test";
    const written = {
      ...base,
      experience: [
        { ...base.experience[0], details: ["Built the React checkout on GraphQL used by 40k shoppers"] },
        // The writer copied the stored answer line in as a bullet: it must not stay.
        { ...base.experience[1], details: ["Shipped the admin dashboard", "About 12 ops staff"] },
      ],
      skills: { technical: ["React", "TypeScript", "GraphQL"] },
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ resume: written, questions: [
      { section: "projects", index: 0, bullet: "Wrote a trail map app", question: "How many hikers used it?", example: "about 300" },
    ] }) } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const s = {
        saveAnswers: vi.fn(async () => {}),
        renderPdf: vi.fn(async () => new Uint8Array([1])),
        storePdf: vi.fn(async () => "s1" as any),
        insertResume: vi.fn(async () => "new1" as any),
        setTailorMeta: vi.fn(async () => {}),
      } satisfies TailorStore;
      const out = await tailorAndSaveWith(s, {
        baseResume: { _id: "base1" as any, content: base, bulletAnswers: stored },
        job: { _id: "job1" as any, title: "Frontend Engineer", company: "Initech", description: "x" },
        templateId: "jake",
        premium: false,
      });
      const body = JSON.parse((fetchMock.mock.calls[0] as any[])[1].body);
      expect(body.messages[1].content).toContain('"bullet":"#graphql"');
      expect(out.content.experience?.[0].details).toEqual(["Built the React checkout on GraphQL used by 40k shoppers"]);
      expect(out.content.experience?.[1].details).toEqual(["Shipped the admin dashboard"]);
      expect(out.content.skills?.technical).toContain("GraphQL");
      // Jest is nowhere on the base or in the answers: asked about first, as a must-have.
      expect(out.questions.map((q) => q.bullet)).toEqual(["#jest", "Wrote a trail map app"]);
      expect(out.mustHaves).toMatchObject({ met: ["React", "GraphQL"], missing: ["Jest"] });
    } finally {
      vi.unstubAllGlobals();
      vi.mocked(tailorResume).mockReset();
    }
  });
});
