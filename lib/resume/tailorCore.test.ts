import { beforeEach, describe, expect, it, vi } from "vitest";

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
  beforeEach(() => vi.mocked(tailorResume).mockReset());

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

  it("re-renders at stricter trim levels until the rendered PDF fits the page budget", async () => {
    const long = {
      ...base,
      experience: [
        { company: "Acme", title: "Engineer", date: "2024 - Present", details: Array.from({ length: 9 }, (_, i) => `Built React API ${i} for the platform team`) },
        { company: "Initech", title: "Engineer", date: "2023 - 2024", details: Array.from({ length: 6 }, (_, i) => `Shipped React dashboard ${i}`) },
        { company: "Shop", title: "Cashier", date: "2020", details: ["Handled the register"] },
      ],
    };
    vi.mocked(tailorResume).mockResolvedValue({ resume: long, questions: [], model: "m" } as any);
    // Levels 0 and 1 overflow, level 2 fits; every bullet put back from level 0 overflows again.
    vi.mocked(countPdfPages).mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValueOnce(1).mockResolvedValue(2);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, {
      baseResume: { _id: "base1" as any, name: "Base", content: long, bulletAnswers: [] },
      job: { _id: "job1" as any, title: "React Engineer", company: "Globex", description: "React API platform engineer" },
      templateId: "jake",
      premium: false,
      instructions: ["Do not claim Kubernetes", "Acme used React Query"],
    });
    expect(store.calls.renderPdf.length).toBeGreaterThan(3);
    const sizes = store.calls.renderPdf.map((c: any) => c.content.experience.reduce((n: number, e: any) => n + e.details.length, 0));
    expect(sizes[0]).toBeGreaterThan(sizes[2]);
    // The fill renders sit between level 2 and level 0.
    for (const n of sizes.slice(3)) expect(n).toBeGreaterThan(sizes[2]);
    expect(out.pages).toBe(1);
    expect(out.budget).toMatchObject({ pages: 1, fits: true, trim: { level: 2 } });
    // The saved content is the one that fit, and the job with nothing for this posting is gone.
    expect(store.calls.insertResume[0].content).toEqual(store.calls.renderPdf[2].content);
    vi.mocked(countPdfPages).mockReset();
    expect(store.calls.insertResume[0].content.experience.map((e: any) => e.company)).not.toContain("Shop");
    // The writer is told the instructions are the owner's, and how many pages it has.
    expect(vi.mocked(tailorResume).mock.calls[0][0]).toMatchObject({ instructionsFromOwner: true, pages: 1 });
  });

  it("puts back bullets from the gentlest level while the render still fits", async () => {
    const long = {
      ...base,
      experience: [
        { company: "Acme", title: "Engineer", date: "2024 - Present", details: Array.from({ length: 9 }, (_, i) => `Built React API ${i} for the platform team`) },
        { company: "Initech", title: "Engineer", date: "2023 - 2024", details: Array.from({ length: 6 }, (_, i) => `Shipped React dashboard ${i}`) },
      ],
    };
    vi.mocked(tailorResume).mockResolvedValue({ resume: long, questions: [], model: "m" } as any);
    // Level 0 overflows, level 1 fits, and so does every fill render.
    vi.mocked(countPdfPages).mockResolvedValueOnce(2).mockResolvedValue(1);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, {
      baseResume: { content: long },
      job: { title: "React Engineer", company: "Globex", description: "React API platform engineer" },
      templateId: "jake",
      premium: false,
    });
    const sizes = store.calls.renderPdf.map((c: any) => c.content.experience.reduce((n: number, e: any) => n + e.details.length, 0));
    const saved = store.calls.insertResume[0].content.experience.reduce((n: number, e: any) => n + e.details.length, 0);
    expect(saved).toBe(sizes[0]);
    expect(saved).toBeGreaterThan(sizes[1]);
    expect(out).toMatchObject({ pages: 1, budget: { fits: true } });
    vi.mocked(countPdfPages).mockReset();
  });

  it("when no level fits, saves the gentlest trim with the fewest pages", async () => {
    vi.mocked(tailorResume).mockResolvedValue({ resume: tailoredContent, questions: [], model: "m" } as any);
    // 3 pages, then 2 at every stricter level: level 1 is kept, not the harshest.
    vi.mocked(countPdfPages).mockResolvedValueOnce(3).mockResolvedValue(2);
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, {
      baseResume: { content: base },
      job: { title: "Frontend Engineer", company: "Globex", description: "React" },
      templateId: "jake",
      premium: false,
    });
    expect(store.calls.renderPdf.length).toBeGreaterThan(2);
    expect(out.pages).toBe(2);
    expect(out.budget).toMatchObject({ fits: false, trim: { level: 1 } });
    vi.mocked(countPdfPages).mockReset();
    vi.mocked(countPdfPages).mockResolvedValue(1);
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
