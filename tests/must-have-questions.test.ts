/**
 * Must-haves the base resume does not show: asked about in the questions flow, and a yes
 * saved on the base as a "#" confirmation (lib/resume/mustHaveConfirm.ts). Also the index
 * translation between a tailored resume that left items out and its base.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/chat/mustHaves", async (orig) => ({
  ...(await orig<typeof import("@/lib/chat/mustHaves")>()),
  mustHavesForJob: vi.fn(async () => ["React", "Kubernetes", "RAG pipeline"]),
  countPdfPages: vi.fn(async () => 1),
}));

import {
  looselyShown,
  mustHaveQuestionAnswer,
  mustHaveQuestions,
  mustHaveTermFor,
  namedItem,
} from "@/lib/resume/mustHaveConfirm";
import { reindexAnswers, restoreDroppedBullets, restoreStructure, sameStructure, withoutUnselected } from "@/lib/resume/bulletQuestions";
import { AnswersNotUsedError, remainingQuestions, updateWithAnswersWith, type TailorStore } from "@/lib/resume/tailorCore";
import { rewriteAnsweredBullets, type CompleteFn } from "@/lib/resume/answerRewrite";
import { describeResumeChanges } from "@/lib/onboarding/resumeChanges";

const base = {
  personalInfo: { firstName: "Sam", lastName: "Rivera" },
  experience: [
    { company: "Acme", title: "Frontend Engineer", date: "2024 - Present", details: ["Built the React checkout used by 40k shoppers", "Ran the design review"] },
    { company: "Grocer", title: "Cashier", date: "2019", details: ["Handled the register"] },
    { company: "Globex", title: "Engineer", date: "2021 - 2023", details: ["Shipped the React admin dashboard", "Added RAG search to the help center"] },
  ],
  projects: [{ name: "Trailhead", details: ["Wrote a trail map app"] }],
  skills: { technical: ["React", "TypeScript"] },
};
// The tailored copy left out Grocer: Globex is index 1 here and index 2 on the base.
const tailored = {
  ...base,
  experience: [
    { ...base.experience[0], details: ["Delivered the React checkout that 40k shoppers use"] },
    { ...base.experience[2], details: ["Shipped the React admin dashboard"] },
  ],
};

describe("mustHaveQuestions", () => {
  it("asks about a must-have the record does not show, filed under the first job with a # anchor", () => {
    const qs = mustHaveQuestions({ content: tailored, terms: ["Kubernetes", "RAG pipeline"], resumeText: JSON.stringify(base) });
    expect(qs).toEqual([
      expect.objectContaining({ section: "experience", index: 0, bullet: "#kubernetes", question: "The posting requires Kubernetes. Have you used it, and where?" }),
    ]);
  });

  it("does not ask what the resume plainly shows in other words, or what was already answered", () => {
    expect(looselyShown("RAG pipeline", JSON.stringify(base))).toBe(true);
    expect(looselyShown("Kubernetes", JSON.stringify(base))).toBe(false);
    const answered = [{ section: "experience" as const, index: 2, bullet: "#kubernetes", answer: "Used Kubernetes" }];
    expect(mustHaveQuestions({ content: tailored, terms: ["Kubernetes"], answers: answered })).toEqual([]);
  });

  it("asks about every unmet must-have, up to all five question slots", () => {
    expect(mustHaveQuestions({ content: tailored, terms: ["Go", "Rust", "Kafka", "Terraform"] })).toHaveLength(4);
    expect(mustHaveQuestions({ content: tailored, terms: ["Go", "Rust", "Kafka", "Terraform", "Scala", "Elixir"] })).toHaveLength(5);
  });
});

describe("an answer to a must-have question", () => {
  const at = { section: "experience" as const, index: 0 };
  it("a yes that names a job or project is filed there, with the term leading", () => {
    expect(mustHaveQuestionAnswer({ term: "Kubernetes", answer: "Yes, at Globex, for the dashboard workers", content: tailored, at })).toEqual({
      section: "experience",
      index: 1,
      bullet: "#kubernetes",
      answer: "Used Kubernetes. At Globex, for the dashboard workers",
    });
    // A yes that names no place is a skill, not a fact about the job the question was filed under.
    expect(mustHaveQuestionAnswer({ term: "Kubernetes", answer: "yes", content: tailored, at })).toEqual({ section: "experience", index: -1, bullet: "#kubernetes", answer: "Used Kubernetes" });
    expect(namedItem(tailored, "on the trailhead app")).toEqual({ section: "projects", index: 0 });
  });

  it("a no, a never or a hedge saves nothing", () => {
    for (const answer of ["No", "Nope, never used it", "Never", "Not really", "I haven't", "   "]) {
      expect(mustHaveQuestionAnswer({ term: "Kubernetes", answer, content: tailored, at })).toBeNull();
    }
  });

  it("reads the term from the posting's spelling, else from the question", () => {
    expect(mustHaveTermFor("#copilot.studio", ["Copilot Studio"])).toBe("Copilot Studio");
    expect(mustHaveTermFor("#kubernetes", [], "The posting requires Kubernetes. Have you used it, and where?")).toBe("Kubernetes");
    expect(mustHaveTermFor("#kubernetes", [], "How many?")).toBeNull();
  });
});

describe("indexes on a tailored resume that left items out", () => {
  it("reindexAnswers moves answers between the tailored copy and its base by job identity", () => {
    const a = { section: "experience" as const, index: 1, bullet: "Shipped the React admin dashboard", answer: "12 ops staff" };
    expect(reindexAnswers(tailored, base, [a])).toEqual([{ ...a, index: 2 }]);
    expect(reindexAnswers(base, tailored, [{ ...a, index: 2 }])).toEqual([a]);
    // An answer about a job the tailored copy left out has nowhere to go there.
    expect(reindexAnswers(base, tailored, [{ ...a, index: 1, bullet: "Handled the register" }])).toEqual([]);
    // Same items on both: nothing moves.
    expect(reindexAnswers(base, base, [a])).toEqual([a]);
  });

  it("sameStructure and restoreStructure take the selection as the shape, so left-out items are not drops", () => {
    const given = { experience: [base.experience[0], base.experience[2]] };
    expect(sameStructure(given, { experience: [{ ...base.experience[0] }, { ...base.experience[2] }] })).toBe(true);
    expect(sameStructure(given, { experience: [{ ...base.experience[0] }] })).toBe(false);
    expect(restoreStructure(given, { experience: [{ ...base.experience[0] }] }).experience.map((e: any) => e.company)).toEqual(["Acme", "Globex"]);
  });

  it("restoreDroppedBullets and withoutUnselected never bring back a bullet the selection left out", () => {
    const given = { experience: [{ ...base.experience[0], details: ["Built the React checkout used by 40k shoppers"] }] };
    // The guard rebuilt Acme from the full base: both base bullets.
    const guarded = { experience: [{ ...base.experience[0] }] };
    const written = { experience: [{ ...base.experience[0], details: ["Led the React checkout for Palantir"] }] };
    const scoped = withoutUnselected(base, given, written, guarded);
    expect(scoped.experience[0].details).toEqual(["Built the React checkout used by 40k shoppers"]);
    const refilled = restoreDroppedBullets(given, { experience: [{ ...base.experience[0], details: [] }] });
    expect(refilled.experience[0].details).toEqual(["Built the React checkout used by 40k shoppers"]);
  });
});

describe("the answers update with a must-have question", () => {
  const job = { _id: "job1" as any, title: "Frontend Engineer", company: "Initech", description: "React, Kubernetes" };
  const pending = [
    { id: "experience-0-k8s", section: "experience" as const, index: 0, bullet: "#kubernetes", question: "The posting requires Kubernetes. Have you used it, and where?" },
    { id: "q2", section: "experience" as const, index: 1, bullet: "Shipped the React admin dashboard", question: "How many people use it?" },
  ];
  function store(): TailorStore & { saved: any[]; meta: any[] } {
    const saved: any[] = [];
    const meta: any[] = [];
    return {
      saved,
      meta,
      saveAnswers: vi.fn(async (_id, a) => { saved.push(...a); }),
      renderPdf: vi.fn(async () => new Uint8Array([1])),
      storePdf: vi.fn(async () => "s1" as any),
      insertResume: vi.fn(async () => { throw new Error("no insert"); }),
      replaceResume: vi.fn(async () => {}),
      setTailorMeta: vi.fn(async (m) => { meta.push(m); }),
      setTailoring: vi.fn(async () => {}),
    };
  }
  const input = (answers: any[]) => ({
    baseResume: { _id: "base1" as any, content: base, bulletAnswers: [] },
    tailoredResume: { _id: "t1" as any, content: tailored, pendingQuestions: pending },
    job,
    templateId: "jake",
    premium: false,
    answers,
  });
  const noModel: CompleteFn = async () => null;

  it("a yes is saved on the base as a # confirmation under the base's index of the job named, and the skill goes on the page", async () => {
    const s = store();
    const out = await updateWithAnswersWith(s, input([{ section: "experience", index: 0, bullet: "#kubernetes", answer: "Yes, at Globex, for the dashboard workers" }]), {
      rewrite: (args) => rewriteAnsweredBullets(args, { complete: noModel }),
    });
    expect(s.saved).toEqual([{ section: "experience", index: 2, bullet: "#kubernetes", answer: "Used Kubernetes. At Globex, for the dashboard workers" }]);
    expect(out.content.skills?.technical).toContain("Kubernetes");
    expect(out.mustHaves).toMatchObject({ met: ["React", "Kubernetes"] });
    expect(out.questions.map((q) => q.id)).toEqual(["q2"]);
  });

  it("a no saves nothing, closes the question and changes nothing", async () => {
    const s = store();
    await expect(updateWithAnswersWith(s, input([{ section: "experience", index: 0, bullet: "#kubernetes", answer: "No, never used it" }]))).rejects.toMatchObject({
      reason: "declined",
    });
    expect(s.saved).toEqual([]);
    expect(s.replaceResume).not.toHaveBeenCalled();
    expect(s.meta[0].pendingQuestions.map((q: any) => q.id)).toEqual(["q2"]);
  });

  it("a number answer on the tailored copy is saved under the base's index", async () => {
    const s = store();
    const complete: CompleteFn = async () => JSON.stringify({ bullets: [{ id: "experience-1-0", text: "Shipped the React admin dashboard used by 12 ops staff" }] });
    const out = await updateWithAnswersWith(s, input([{ section: "experience", index: 1, bullet: "Shipped the React admin dashboard", answer: "12 ops staff" }]), {
      rewrite: (args) => rewriteAnsweredBullets(args, { complete }),
    });
    expect(s.saved).toEqual([{ section: "experience", index: 2, bullet: "Shipped the React admin dashboard", answer: "12 ops staff" }]);
    expect(out.content.experience?.[1].details).toEqual(["Shipped the React admin dashboard used by 12 ops staff"]);
  });

  it("remainingQuestions keeps an unanswered must-have question even though it matches no bullet", () => {
    expect(remainingQuestions(pending, [], tailored).map((q) => q.id)).toEqual(["experience-0-k8s", "q2"]);
    expect(remainingQuestions(pending, [{ section: "experience", index: 1, bullet: "#kubernetes", answer: "x" }], tailored).map((q) => q.id)).toEqual(["q2"]);
  });

  it("AnswersNotUsedError says why for a decline", () => {
    expect(new AnswersNotUsedError("declined").message).toMatch(/have not used it/);
  });
});

describe("What changed, on a tailored copy that left items out", () => {
  it("compares each job with the base job of the same name and says what was left out", () => {
    const { changes, marks } = describeResumeChanges(base as any, tailored as any, {
      role: "Frontend Engineer",
      selection: { perRole: 3, pages: 2, left: [{ section: "experience", name: "Grocer" }], trimmedBullets: 2 },
    });
    // Globex (index 1 here) lost a bullet but none was reworded: picked, not rewritten.
    expect(marks.experience).toEqual([0, 1]);
    const exp = changes.find((c) => c.section === "experience")!;
    expect(exp.note).toMatch(/^Acme and Globex bullets rewritten for Frontend Engineer\. Kept the 3 bullets per role that best match Frontend Engineer, within 2 pages; left out Grocer \(1 role\) and 2 lower-match bullets$/);
  });
});
