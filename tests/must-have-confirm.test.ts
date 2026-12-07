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
import { mergeAnswers, tailorAndSaveWith, type TailorStore } from "@/lib/resume/tailorCore";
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
    expect(mustHaveAnswer("GraphQL", { section: "experience", index: -1 })).toBeNull();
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

  it("stores the rescored must-haves after a confirmed skill", async () => {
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
