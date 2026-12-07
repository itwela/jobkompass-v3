import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../chat/mustHaves", async (orig) => ({
  ...(await orig<typeof import("../chat/mustHaves")>()),
  mustHavesForJob: vi.fn(async () => ["React", "TypeScript"]),
  countPdfPages: vi.fn(async () => 1),
}));

import { checkNoInventedExperience } from "../../tests/no-invented-experience/checker";
import { describeAnswerUpdate } from "../onboarding/resumeChanges";
import { answerFactSource, answerTargets, parseAnswerRewrites, rewriteAnsweredBullets, type CompleteFn } from "./answerRewrite";
import { AnswersNotUsedError, remainingQuestions, updateWithAnswersWith, type TailorStore } from "./tailorCore";

// The reported case: a resume tailored once, then updated with a number.
const base = {
  personalInfo: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" },
  experience: [
    {
      company: "Acme",
      title: "Frontend Engineer",
      date: "Jan 2022 - Present",
      details: [
        "Built a dashboard in React and TypeScript for the support team",
        "Wrote unit tests for the billing service",
        "Fixed accessibility bugs in the checkout flow",
      ],
    },
  ],
  skills: { technical: ["React", "TypeScript", "Jest"], additional: [] as string[] },
};

// First pass: every bullet rewritten, and the writer left a duplicated skills line.
const TAILORED_DASHBOARD = "Shipped a React and TypeScript dashboard the support team runs on";
const TAILORED_TESTS = "Covered the billing service with Jest unit tests";
const TAILORED_A11Y = "Resolved accessibility bugs across the checkout flow";
const tailored = {
  ...base,
  experience: [{ ...base.experience[0], details: [TAILORED_DASHBOARD, TAILORED_TESTS, TAILORED_A11Y] }],
  skills: { technical: ["React + TypeScript", "React", "TypeScript", "Jest"], additional: [] as string[] },
};

const answer = { section: "experience" as const, index: 0, bullet: TAILORED_DASHBOARD, answer: "About 40 support agents use it every day" };
const REWRITE = "Shipped a React and TypeScript dashboard that about 40 support agents run on every day";

const completeWith = (text: string): CompleteFn => vi.fn(async () => text);
const job = { title: "Frontend Engineer", company: "Globex", description: "React, TypeScript" };

describe("answerTargets", () => {
  it("finds the answered bullet on the tailored resume, not the base", () => {
    expect(answerTargets(tailored, [answer])).toEqual([
      { id: "experience-0-0", section: "experience", index: 0, position: 0, bullet: TAILORED_DASHBOARD, answer: answer.answer },
    ]);
  });

  it("skips an answer whose bullet is gone", () => {
    expect(answerTargets(tailored, [{ ...answer, bullet: "Led a migration to Kubernetes" }])).toEqual([]);
  });
});

describe("parseAnswerRewrites", () => {
  it("reads the object form, a bare array and fenced output", () => {
    expect(parseAnswerRewrites('{"bullets":[{"id":"a","text":" x  y "}]}')?.get("a")).toBe("x y");
    expect(parseAnswerRewrites('[{"id":"a","text":"x"}]')?.get("a")).toBe("x");
    expect(parseAnswerRewrites('```json\n{"bullets":[{"id":"a","text":"x"}]}\n```')?.get("a")).toBe("x");
    expect(parseAnswerRewrites("no json")).toBeNull();
  });
});

describe("rewriteAnsweredBullets", () => {
  beforeEach(() => {
    process.env.OPENROUTER_API_KEY ??= "test";
  });

  it("builds on the tailored resume: only the answered bullet changes, the rest keep their tailored wording", async () => {
    const out = await rewriteAnsweredBullets(
      { baseContent: base, tailoredContent: tailored, company: job.company, role: job.title, answers: [answer] },
      { complete: completeWith(JSON.stringify({ bullets: [{ id: "experience-0-0", text: REWRITE }] })) },
    );
    expect(out?.applied).toEqual([{ section: "experience", index: 0, from: TAILORED_DASHBOARD, to: REWRITE }]);
    expect(out?.resume.experience[0].details).toEqual([REWRITE, TAILORED_TESTS, TAILORED_A11Y]);
    // None of the base wording came back.
    for (const b of base.experience[0].details) expect(out?.resume.experience[0].details).not.toContain(b);
  });

  it("dedupes the skills line after the update", async () => {
    const out = await rewriteAnsweredBullets(
      { baseContent: base, tailoredContent: tailored, company: job.company, role: job.title, answers: [answer] },
      { complete: completeWith(JSON.stringify({ bullets: [{ id: "experience-0-0", text: REWRITE }] })) },
    );
    expect(out?.resume.skills.technical).toEqual(["React + TypeScript", "Jest"]);
  });

  it("ignores a model that tries to rewrite a bullet nobody answered", async () => {
    const out = await rewriteAnsweredBullets(
      { baseContent: base, tailoredContent: tailored, company: job.company, role: job.title, answers: [answer] },
      {
        complete: completeWith(
          JSON.stringify({ bullets: [{ id: "experience-0-0", text: REWRITE }, { id: "experience-0-1", text: "Wrote billing tests" }] }),
        ),
      },
    );
    expect(out?.resume.experience[0].details[1]).toBe(TAILORED_TESTS);
  });

  it("keeps the tailored bullet when the rewrite invents a number or a tool (fact guard)", async () => {
    for (const invented of [
      "Shipped a React and TypeScript dashboard that 40 support agents use, cutting ticket time by 35%",
      "Shipped a React and TypeScript dashboard on Kubernetes that about 40 support agents run on every day",
    ]) {
      const out = await rewriteAnsweredBullets(
        { baseContent: base, tailoredContent: tailored, company: job.company, role: job.title, answers: [answer] },
        { complete: completeWith(JSON.stringify({ bullets: [{ id: "experience-0-0", text: invented }] })) },
      );
      expect(out?.applied).toEqual([]);
      expect(out?.rejected).toHaveLength(1);
      expect(out?.resume.experience[0].details[0]).toBe(TAILORED_DASHBOARD);
    }
  });

  it("never grounds facts in the posting or the tailored resume", () => {
    const source = answerFactSource({ baseContent: base, answers: [answer] });
    // The answer grounds its number; the posting and model output are not in the source.
    expect(JSON.stringify(source)).toContain("40 support agents");
    const withPostingClaim = structuredClone(base);
    withPostingClaim.experience[0].details = ["Shipped a dashboard used by 40 agents on Kubernetes"];
    expect(checkNoInventedExperience(source, withPostingClaim).length).toBeGreaterThan(0);
  });

  it("does not let an answer that only negates ground anything", async () => {
    const negated = { ...answer, answer: "Not 500 users, do not claim that" };
    const out = await rewriteAnsweredBullets(
      { baseContent: base, tailoredContent: tailored, company: job.company, role: job.title, answers: [negated] },
      { complete: completeWith(JSON.stringify({ bullets: [{ id: "experience-0-0", text: "Shipped a React and TypeScript dashboard used by 500 users" }] })) },
    );
    expect(out?.applied).toEqual([]);
  });

  it("returns null when no model gives usable output", async () => {
    const out = await rewriteAnsweredBullets(
      { baseContent: base, tailoredContent: tailored, company: job.company, role: job.title, answers: [answer] },
      { complete: completeWith("sorry") },
    );
    expect(out).toBeNull();
  });
});

describe("describeAnswerUpdate", () => {
  it("recomputes the notes from the updated document and adds the answers to the same section note", () => {
    const updated = { ...tailored, experience: [{ ...tailored.experience[0], details: [REWRITE, TAILORED_TESTS, TAILORED_A11Y] }] };
    const { changes, marks } = describeAnswerUpdate(base, updated, { role: "Frontend Engineer" }, [{ section: "experience", index: 0 }]);
    const exp = changes.filter((c) => c.section === "experience");
    expect(exp).toHaveLength(1);
    expect(exp[0].note).toBe("Acme bullets rewritten for Frontend Engineer. Your answers added to 1 bullet at Acme");
    expect(marks.experience).toEqual([0]);
  });
});

describe("remainingQuestions", () => {
  it("drops answered questions and keeps the ones still on the page", () => {
    const pending = [
      { id: "q1", section: "experience" as const, index: 0, bullet: TAILORED_DASHBOARD, question: "How many agents?" },
      { id: "q2", section: "experience" as const, index: 0, bullet: TAILORED_TESTS, question: "How many tests?" },
      { id: "q3", section: "experience" as const, index: 3, bullet: "Gone", question: "?" },
    ];
    expect(remainingQuestions(pending, [answer], tailored).map((q) => q.id)).toEqual(["q2"]);
  });
});

function fakeStore(): TailorStore & { calls: Record<string, any[]> } {
  const calls: Record<string, any[]> = {};
  const log = (k: string) => (arg: any) => {
    (calls[k] ??= []).push(arg);
  };
  return {
    calls,
    saveAnswers: vi.fn(async (id, a) => log("saveAnswers")({ id, a })),
    renderPdf: vi.fn(async (content) => {
      log("renderPdf")(content);
      return new Uint8Array([1, 2, 3]);
    }),
    storePdf: vi.fn(async () => "storage2" as any),
    insertResume: vi.fn(async () => {
      throw new Error("an update must not insert a new resume");
    }),
    replaceResume: vi.fn(async (row) => log("replaceResume")(row)),
    setTailoring: vi.fn(async (id, t) => log("setTailoring")({ id, t })),
    setTailorMeta: vi.fn(async (meta) => log("setTailorMeta")(meta)),
  };
}

describe("updateWithAnswersWith", () => {
  const input = () => ({
    baseResume: { _id: "base1" as any, name: "Base", content: base, bulletAnswers: [] },
    tailoredResume: {
      _id: "tailored1" as any,
      content: tailored,
      fileName: "Ada_Globex.pdf",
      pendingQuestions: [
        { id: "q1", section: "experience" as const, index: 0, bullet: TAILORED_DASHBOARD, question: "How many agents?" },
        { id: "q2", section: "experience" as const, index: 0, bullet: TAILORED_TESTS, question: "How many tests?" },
      ],
    },
    job: { _id: "job1" as any, ...job },
    templateId: "jake",
    premium: false,
    answers: [answer],
  });

  it("replaces the tailored resume in place with only the answered bullet changed, deduped skills and fresh notes", async () => {
    const store = fakeStore();
    const rewrite = vi.fn(async (args: any) =>
      rewriteAnsweredBullets(args, { complete: completeWith(JSON.stringify({ bullets: [{ id: "experience-0-0", text: REWRITE }] })) }),
    );
    const out = await updateWithAnswersWith(store, input(), { rewrite });

    // It built on the tailored content, not the base.
    expect(rewrite.mock.calls[0][0].tailoredContent).toBe(tailored);
    expect(store.calls.saveAnswers[0]).toEqual({ id: "base1", a: [answer] });
    const saved = store.calls.replaceResume[0];
    expect(saved.resumeId).toBe("tailored1");
    expect(saved.fileName).toBe("Ada_Globex.pdf");
    expect(saved.content.experience[0].details).toEqual([REWRITE, TAILORED_TESTS, TAILORED_A11Y]);
    expect(saved.content.skills.technical).toEqual(["React + TypeScript", "Jest"]);

    // The stored notes are the update's, not the first pass's.
    const t = store.calls.setTailoring[0];
    expect(t.id).toBe("tailored1");
    expect(t.t.changes.find((c: any) => c.section === "experience").note).toContain("Your answers added to 1 bullet at Acme");
    expect(t.t.baseResumeId).toBe("base1");
    expect(out.changes).toEqual(t.t.changes);

    // Only the unanswered question stays open.
    expect(out.questions.map((q) => q.id)).toEqual(["q2"]);
    expect(store.calls.setTailorMeta[0].pendingQuestions.map((q: any) => q.id)).toEqual(["q2"]);
    expect(out.applied).toHaveLength(1);
  });

  it("charges and saves nothing when no answer could be used", async () => {
    const store = fakeStore();
    const rewrite = vi.fn(async (args: any) =>
      rewriteAnsweredBullets(args, {
        complete: completeWith(JSON.stringify({ bullets: [{ id: "experience-0-0", text: "Shipped a dashboard on Kubernetes for 9,000 users" }] })),
      }),
    );
    await expect(updateWithAnswersWith(store, input(), { rewrite })).rejects.toBeInstanceOf(AnswersNotUsedError);
    expect(store.calls.replaceResume).toBeUndefined();
    // The answer is still the candidate's fact, kept on the base for next time.
    expect(store.calls.saveAnswers).toHaveLength(1);
  });
});
