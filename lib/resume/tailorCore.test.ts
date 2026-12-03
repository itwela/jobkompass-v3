import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./tailorResume", () => ({ tailorResume: vi.fn() }));
vi.mock("../chat/mustHaves", async (orig) => ({
  ...(await orig<typeof import("../chat/mustHaves")>()),
  mustHavesForJob: vi.fn(async () => ["React", "Kubernetes"]),
  countPdfPages: vi.fn(async () => 1),
}));

import { tailorResume } from "./tailorResume";
import { countPdfPages } from "../chat/mustHaves";
import {
  originalBaseId,
  pickTailorTemplate,
  pickTailorTemplateWithNotice,
  tailorAndSaveWith,
  tailorInstructions,
  TailorFailedError,
  type TailorStore,
} from "./tailorCore";

const base = {
  personalInfo: { firstName: "Ada", lastName: "Lovelace", email: "a@b.c" },
  experience: [{ company: "Acme", title: "Engineer", date: "2022", details: ["Built the API in React"] }],
  skills: { technical: ["React"] },
};
const tailoredContent = {
  ...base,
  experience: [{ company: "Acme", title: "Engineer", date: "2022", details: ["Built the React API used by 200 teams"] }],
};

function fakeStore(): TailorStore & { calls: Record<string, any[]> } {
  const calls: Record<string, any[]> = {};
  const log = (k: string) => (arg: any) => {
    (calls[k] ??= []).push(arg);
  };
  return {
    calls,
    saveAnswers: vi.fn(async (id, a) => log("saveAnswers")({ id, a })),
    renderPdf: vi.fn(async (content, t) => {
      log("renderPdf")({ content, t });
      return new Uint8Array([1, 2, 3, 4]);
    }),
    storePdf: vi.fn(async () => "storage1" as any),
    insertResume: vi.fn(async (row) => {
      log("insertResume")(row);
      return "resume1" as any;
    }),
    setTailorMeta: vi.fn(async (meta) => log("setTailorMeta")(meta)),
  };
}

describe("tailorInstructions", () => {
  it("puts saved preferences first, then the trimmed one-off instruction", () => {
    expect(tailorInstructions(["One page"], "  lead with data  ")).toEqual(["One page", "lead with data"]);
    expect(tailorInstructions(null, "")).toEqual([]);
    expect(tailorInstructions(["a", 3, "b"], undefined)).toEqual(["a", "b"]);
  });
});

describe("pickTailorTemplateWithNotice", () => {
  it("swaps an explicit template above the plan for jake, with the notice", () => {
    expect(pickTailorTemplateWithNotice({ explicit: "mar", rank: 0 })).toEqual({
      template: "jake",
      notice: "Your plan doesn't include mar; used jake instead. Upgrade to use it.",
    });
  });
  it("leaves allowed, defaulted and unknown picks alone", () => {
    expect(pickTailorTemplateWithNotice({ explicit: "mar", rank: 3 })).toEqual({ template: "mar" });
    expect(pickTailorTemplateWithNotice({ baseTemplate: "mar", rank: 0 })).toEqual({ template: "jake" });
    expect(pickTailorTemplateWithNotice({ explicit: "nope", rank: 0 })).toEqual({ template: "nope" });
  });
});

describe("pickTailorTemplate", () => {
  it("honors an explicit template, then the account default, then the base's, then jake", () => {
    expect(pickTailorTemplate({ explicit: "mar", accountDefault: "joseph", baseTemplate: "jake", rank: 3 })).toBe("mar");
    expect(pickTailorTemplate({ accountDefault: "joseph", baseTemplate: "mar", rank: 3 })).toBe("joseph");
    expect(pickTailorTemplate({ accountDefault: null, baseTemplate: "jake", rank: 0 })).toBe("jake");
    expect(pickTailorTemplate({ rank: 0 })).toBe("jake");
  });

  it("drops a base template above the plan", () => {
    expect(pickTailorTemplate({ baseTemplate: "not-a-template", rank: 0 })).toBe("jake");
  });
});

describe("originalBaseId", () => {
  it("reads tailoredFrom, then tailoring", () => {
    expect(originalBaseId({ tailoredFrom: { baseResumeId: "b1" as any } })).toBe("b1");
    expect(originalBaseId({ tailoring: { baseResumeId: "b2" as any } })).toBe("b2");
    expect(originalBaseId({})).toBeUndefined();
  });
});

describe("tailorAndSaveWith", () => {
  // A block body: vitest runs a function returned from beforeEach as the teardown.
  beforeEach(() => {
    vi.mocked(tailorResume).mockReset();
  });

  it("saves the app's name, tailoring record and pending questions", async () => {
    vi.mocked(tailorResume).mockResolvedValue({
      resume: tailoredContent,
      questions: [{ id: "q1", section: "experience", index: 0, bullet: "b", question: "How many?" }],
      model: "m",
    } as any);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, {
      baseResume: { _id: "base1" as any, name: "Base", content: base, bulletAnswers: [] },
      job: { _id: "job1" as any, title: "Frontend Engineer", company: "Globex", description: "x" },
      templateId: "mar",
      premium: true,
      instructions: ["One page", "lead with data"],
    });

    expect(vi.mocked(tailorResume).mock.calls[0][0].instructions).toEqual(["One page", "lead with data"]);
    expect(store.calls.renderPdf[0].t).toBe("mar");
    const row = store.calls.insertResume[0];
    expect(row.name).toBe("Ada Lovelace — Globex — Frontend Engineer");
    expect(row.fileName).toBe("Ada-Lovelace-Globex-Resume.pdf");
    expect(row.template).toBe("mar");
    expect(row.fileSize).toBe(4);
    expect(row.tailoring).toMatchObject({
      jobId: "job1",
      jobTitle: "Frontend Engineer",
      jobCompany: "Globex",
      baseResumeId: "base1",
      baseResumeName: "Base",
      pages: 1,
      mustHaves: { total: 2, met: ["React"], missing: ["Kubernetes"] },
    });
    expect(row.tailoring.marks.experience).toEqual([0]);
    expect(store.calls.setTailorMeta[0]).toMatchObject({
      resumeId: "resume1",
      tailoredFrom: { baseResumeId: "base1", jobId: "job1" },
      pendingQuestions: [{ id: "q1", question: "How many?" }],
    });
    expect(out.displayName).toBe(row.name);
    expect(out.pages).toBe(1);
  });

  const long = {
    ...base,
    experience: [
      {
        company: "Acme",
        title: "Engineer",
        date: "2024 - Present",
        details: [
          "Built the React billing portal on the payments API",
          "Rewrote the search API in TypeScript for the platform team",
          "Cut React bundle size by splitting vendor chunks",
          "Designed the API rate limiter shared across services",
          "Migrated the admin console to React hooks",
          "Added API contract tests to the release pipeline",
          "Led the platform design review for the notifications API",
          "Ported the onboarding wizard to React Server Components",
          "Instrumented API latency dashboards for on-call",
          "Mentored two interns on React testing",
          "Documented the platform API style guide",
        ],
      },
      {
        company: "Initech",
        title: "Engineer",
        date: "2023 - 2024",
        details: [
          "Shipped the React reporting dashboard on the analytics API",
          "Built a CSV export API for finance",
          "Moved charts to a React canvas renderer",
          "Added platform feature flags to the API gateway",
          "Wrote React accessibility fixes across forms",
          "Paged on the API platform rotation",
        ],
      },
      { company: "Shop", title: "Cashier", date: "2020", details: ["Handled the register", "Stocked shelves"] },
    ],
  };
  const reactJob = { _id: "job1" as any, title: "React Engineer", company: "Globex", description: "React API platform engineer" };
  const bulletsOf = (c: any) => c.experience.map((e: any) => e.details.length);
  // The writer returns what it was given (every item, every bullet it saw).
  const echoWriter = () => vi.mocked(tailorResume).mockImplementation(async (i: any) => ({ resume: structuredClone(i.baseContent), questions: [], model: "m" }) as any);
  afterEach(() => {
    vi.mocked(countPdfPages).mockReset();
    vi.mocked(countPdfPages).mockResolvedValue(1);
  });

  it("gives the writer every job with its best bullets, the 2-page budget and the full base as fact source", async () => {
    echoWriter();
    const store = fakeStore();
    await tailorAndSaveWith(store, {
      baseResume: { _id: "base1" as any, name: "Base", content: long, bulletAnswers: [] },
      job: reactJob,
      templateId: "jake",
      premium: false,
      instructions: ["Do not claim Kubernetes", "Acme used React Query"],
    });
    const call = vi.mocked(tailorResume).mock.calls[0][0] as any;
    expect(call).toMatchObject({ instructionsFromOwner: true, length: { pages: 2, bulletsPerRole: 3 } });
    expect(call.baseContent.experience.map((e: any) => e.company)).toEqual(["Acme", "Initech", "Shop"]);
    expect(call.baseContent.experience[0].details.length).toBeLessThan(11);
    // The guard still reads every bullet of the base.
    expect(call.factSource.experience[0].details).toHaveLength(11);
  });

  it("fits on the first render: about 3 bullets per role, 5 for the best match, every job kept", async () => {
    echoWriter();
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(store.calls.renderPdf).toHaveLength(1);
    const saved = store.calls.insertResume[0].content;
    expect(bulletsOf(saved)).toEqual([5, 3, 2]);
    expect(out.budget).toMatchObject({ pages: 2, bulletsPerRole: 3, requested: false, finalPages: 1, fits: true, bulletsKept: 10 });
    expect(out.budget.kept).toEqual([
      { section: "experience", name: "Acme", bullets: 5 },
      { section: "experience", name: "Initech", bullets: 3 },
      { section: "experience", name: "Shop", bullets: 2 },
    ]);
    expect(out.budget.trimmed).toEqual({ items: [], bullets: 9 });
    expect(out.budget.lost).toEqual({ items: [], bullets: [] });
    expect(out.changes).toContainEqual({ section: "length", title: "Trimmed for length", note: "Kept to 2 pages: 9 lower-match bullets" });
  });

  it("re-renders at stricter levels until the rendered PDF fits, weakest job first, then refills", async () => {
    echoWriter();
    // Levels 0 and 1 overflow, level 2 fits; every bullet put back from level 0 overflows again.
    vi.mocked(countPdfPages).mockResolvedValueOnce(4).mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValue(3);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(store.calls.renderPdf.length).toBeGreaterThan(3);
    const companies = (c: any) => c.experience.map((e: any) => e.company);
    // Level 1 drops the job that says nothing to the posting before any role loses a bullet.
    expect(companies(store.calls.renderPdf[0].content)).toEqual(["Acme", "Initech", "Shop"]);
    expect(companies(store.calls.renderPdf[1].content)).toEqual(["Acme", "Initech"]);
    expect(bulletsOf(store.calls.renderPdf[1].content)).toEqual([5, 3]);
    // The saved content is the one that fit.
    expect(store.calls.insertResume[0].content).toEqual(store.calls.renderPdf[2].content);
    expect(out.pages).toBe(2);
    expect(out.budget).toMatchObject({ fits: true, finalPages: 2, trim: { level: 2 } });
    // Shop is reported as trimmed for length, never as lost.
    expect(out.budget.trimmed.items).toEqual([{ section: "experience", name: "Shop" }]);
    expect(out.budget.lost).toEqual({ items: [], bullets: [] });
    expect(out.changes.find((c) => c.section === "length")?.note).toMatch(/^Kept to 2 pages: left out Shop \(1 role\) and \d+ lower-match bullets$/);
    expect(out.changes.find((c) => c.section === "missing")).toBeUndefined();
    expect(store.calls.insertResume[0].tailoring.pages).toBe(2);
  });

  it("puts back the jobs a level dropped, then bullets, while the render still fits", async () => {
    echoWriter();
    // Levels 0 and 1 overflow, level 2 fits, and so does every fill render.
    vi.mocked(countPdfPages).mockResolvedValueOnce(3).mockResolvedValueOnce(4).mockResolvedValueOnce(2).mockResolvedValue(2);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(bulletsOf(store.calls.renderPdf[2].content)).toEqual([4, 3]);
    // The next render brings Shop back; then Acme gets its fifth bullet.
    expect(store.calls.renderPdf[3].content.experience.map((e: any) => e.company)).toEqual(["Acme", "Initech", "Shop"]);
    expect(bulletsOf(store.calls.insertResume[0].content)).toEqual([5, 3, 2]);
    expect(out.budget).toMatchObject({ fits: true, bulletsKept: 10, trimmed: { items: [] } });
  });

  it("a job the refill tries does not come back when it would overflow", async () => {
    echoWriter();
    // Level 0 overflows, level 1 fits, putting Shop back overflows again.
    vi.mocked(countPdfPages).mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValue(3);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(store.calls.renderPdf[2].content.experience.map((e: any) => e.company)).toEqual(["Acme", "Initech", "Shop"]);
    expect(store.calls.insertResume[0].content).toEqual(store.calls.renderPdf[1].content);
    expect(out.budget.trimmed.items).toEqual([{ section: "experience", name: "Shop" }]);
  });

  it("the owner's 'one page' wins over the default and reaches the writer", async () => {
    echoWriter();
    vi.mocked(countPdfPages).mockResolvedValueOnce(2).mockResolvedValue(1);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, {
      baseResume: { content: long },
      job: reactJob,
      templateId: "jake",
      premium: false,
      instructions: ["Keep it to one page"],
    });
    expect((vi.mocked(tailorResume).mock.calls[0][0] as any).length).toEqual({ pages: 1, bulletsPerRole: 3 });
    expect(out.budget).toMatchObject({ pages: 1, requested: true, fits: true, finalPages: 1, trim: { level: 1 } });
    expect(out.changes.find((c) => c.section === "length")?.note).toMatch(/^Kept to one page:/);
  });

  it("when no level fits, saves the gentlest trim with the fewest pages", async () => {
    echoWriter();
    // 4 pages, then 3 at every stricter level: level 1 is kept, not the harshest.
    vi.mocked(countPdfPages).mockResolvedValueOnce(4).mockResolvedValue(3);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(store.calls.renderPdf.length).toBeGreaterThan(2);
    expect(out.pages).toBe(3);
    expect(out.budget).toMatchObject({ fits: false, finalPages: 3, trim: { level: 1 } });
  });

  it("flags a job the writer lost and never reports it as trimmed for length", async () => {
    // A writer (or guard) bug that returns without Initech: the budget did not cut it.
    vi.mocked(tailorResume).mockImplementation(async (i: any) => {
      const r = structuredClone(i.baseContent);
      r.experience = r.experience.filter((e: any) => e.company !== "Initech");
      return { resume: r, questions: [], model: "m" } as any;
    });
    vi.mocked(countPdfPages).mockResolvedValueOnce(3).mockResolvedValue(2);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await tailorAndSaveWith(fakeStore(), { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(out.budget.lost.items).toEqual([{ section: "experience", name: "Initech" }]);
    // Experience always keeps two jobs, so with Initech gone Shop stays on the page.
    expect(out.budget.trimmed.items).toEqual([]);
    expect(out.changes).toContainEqual({
      section: "missing",
      title: "Missing from this copy",
      note: "Not trimmed for length, check before sending: Initech",
    });
    expect(out.changes.find((c) => c.section === "length")?.note).not.toContain("Initech");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("flags bullets the writer dropped, but not bullets the budget cut", async () => {
    vi.mocked(tailorResume).mockImplementation(async (i: any) => {
      const r = structuredClone(i.baseContent);
      r.experience[1].details = r.experience[1].details.slice(0, 1);
      return { resume: r, questions: [], model: "m" } as any;
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await tailorAndSaveWith(fakeStore(), { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(out.budget.lost).toEqual({ items: [], bullets: [{ section: "experience", name: "Initech", count: 5 }] });
    expect(out.changes.find((c) => c.section === "missing")?.note).toBe("Not trimmed for length, check before sending: 5 bullets from Initech");
    warn.mockRestore();
  });

  it("re-points questions at the trimmed resume and drops one whose job was trimmed", async () => {
    vi.mocked(tailorResume).mockImplementation(async (i: any) => ({
      resume: structuredClone(i.baseContent),
      questions: [
        { id: "q1", section: "experience", index: 1, bullet: i.baseContent.experience[1].details[0], question: "How many?" },
        { id: "q2", section: "experience", index: 2, bullet: "Handled the register", question: "How many?" },
      ],
      model: "m",
    }) as any);
    vi.mocked(countPdfPages).mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValue(3);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: reactJob, templateId: "jake", premium: false });
    expect(out.questions.map((q) => q.id)).toEqual(["q1"]);
    expect(store.calls.setTailorMeta[0].pendingQuestions.map((q: any) => q.id)).toEqual(["q1"]);
  });

  it("counts a must-have the owner states, never one they ban", async () => {
    vi.mocked(tailorResume).mockResolvedValue({ resume: tailoredContent, questions: [], model: "m" } as any);
    const out = await tailorAndSaveWith(fakeStore(), {
      baseResume: { content: base },
      job: { title: "Frontend Engineer", company: "Globex", description: "React, Kubernetes" },
      templateId: "jake",
      premium: false,
      instructions: ["Do not claim Kubernetes"],
    });
    expect(out.mustHaves).toMatchObject({ met: ["React"], missing: ["Kubernetes"] });

    const stated = await tailorAndSaveWith(fakeStore(), {
      baseResume: { content: base },
      job: { title: "Frontend Engineer", company: "Globex", description: "React, Kubernetes" },
      templateId: "jake",
      premium: false,
      instructions: ["Acme deployed the API on Kubernetes."],
    });
    expect(stated.mustHaves).toMatchObject({ met: ["React", "Kubernetes"], missing: [] });
  });

  it("throws TailorFailedError and saves nothing when the writer fails", async () => {
    vi.mocked(tailorResume).mockResolvedValue(null as any);
    const store = fakeStore();
    await expect(
      tailorAndSaveWith(store, { baseResume: { content: base }, job: { title: "a", company: "b" }, templateId: "jake", premium: true })
    ).rejects.toBeInstanceOf(TailorFailedError);
    expect(store.calls.insertResume).toBeUndefined();
  });
});
