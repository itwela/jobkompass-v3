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
    // Unknown ids never pass through: the template becomes part of a secret-bearing URL.
    expect(pickTailorTemplateWithNotice({ explicit: "nope", rank: 0 })).toEqual({ template: "jake" });
    expect(pickTailorTemplateWithNotice({ explicit: "../../account/delete", rank: 3 })).toEqual({ template: "jake" });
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
  beforeEach(() => {
    vi.mocked(tailorResume).mockReset();
    vi.mocked(countPdfPages).mockReset();
    vi.mocked(countPdfPages).mockImplementation(async () => 1);
  });

  it("saves the app's name, tailoring record and pending questions", async () => {
    vi.mocked(tailorResume).mockResolvedValue({
      resume: tailoredContent,
      questions: [{ id: "q1", section: "experience", index: 0, bullet: "Built the React API used by 200 teams", question: "How many?" }],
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
      // The must-have the base does not show comes first, then the writer's question.
      pendingQuestions: [
        { section: "experience", index: 0, bullet: "#kubernetes", question: "The posting requires Kubernetes. Have you used it, and where?" },
        { id: "q1", question: "How many?" },
      ],
    });
    expect(out.displayName).toBe(row.name);
    expect(out.pages).toBe(1);
  });

  it("asks the writer for the selection and scores must-haves on the final page", async () => {
    vi.mocked(tailorResume).mockResolvedValue({ resume: tailoredContent, questions: [], model: "m" } as any);
    const job = { _id: "job1" as any, title: "Frontend Engineer", company: "Globex", description: "We build React apps. ".repeat(6), skills: ["React"], keywords: ["TypeScript"] };
    await tailorAndSaveWith(fakeStore(), { baseResume: { content: base }, job, templateId: "jake", premium: false });
    expect(vi.mocked(tailorResume).mock.calls[0][0]).toMatchObject({
      baseContent: base,
      instructionsFromOwner: true,
      select: { title: "Frontend Engineer", description: job.description, skills: ["React"], keywords: ["TypeScript"], mustHaves: ["React", "Kubernetes"] },
    });
  });

  it("scores must-haves on the final page: an owner-stated fact counts once it is written, a banned one never", async () => {
    vi.mocked(tailorResume).mockResolvedValue({ resume: tailoredContent, questions: [], model: "m" } as any);
    const out = await tailorAndSaveWith(fakeStore(), {
      baseResume: { content: base },
      job: { title: "Frontend Engineer", company: "Globex", description: "React, Kubernetes" },
      templateId: "jake",
      premium: false,
      instructions: ["Do not claim Kubernetes"],
    });
    expect(out.mustHaves).toMatchObject({ met: ["React"], missing: ["Kubernetes"] });
    // Not on the base, the answers or the owner's statements: asked about, never written.
    expect(out.questions.map((q) => q.question)).toEqual(["The posting requires Kubernetes. Have you used it, and where?"]);

    const withFact = { ...tailoredContent, experience: [{ ...tailoredContent.experience[0], details: ["Built the React API used by 200 teams", "Deployed the API on Kubernetes"] }] };
    vi.mocked(tailorResume).mockResolvedValue({ resume: withFact, questions: [], model: "m" } as any);
    const stated = await tailorAndSaveWith(fakeStore(), {
      baseResume: { content: base },
      job: { title: "Frontend Engineer", company: "Globex", description: "React, Kubernetes" },
      templateId: "jake",
      premium: false,
      instructions: ["Acme deployed the API on Kubernetes."],
    });
    expect(stated.mustHaves).toMatchObject({ met: ["React", "Kubernetes"], missing: [] });
    // The owner's statement shows it, so there is nothing to ask.
    expect(stated.questions).toEqual([]);
  });

  describe("rendered-page guard", () => {
    // One page per five bullets: a stand-in for the LaTeX render.
    const bulletCount = (c: any) => ["experience", "projects"].reduce((n, s) => n + (c[s] ?? []).reduce((m: number, it: any) => m + (it.details?.length ?? 0), 0), 0);
    function pagedStore() {
      const store = fakeStore();
      store.renderPdf = vi.fn(async (content: any) => {
        (store.calls.renderPdf ??= []).push({ content });
        return new Uint8Array(bulletCount(content));
      });
      vi.mocked(countPdfPages).mockImplementation(async (pdf: Uint8Array) => Math.max(1, Math.ceil(pdf.length / 5)));
      return store;
    }
    const long = {
      ...base,
      experience: [
        { company: "Acme", title: "Engineer", date: "2024 - Present", details: ["Built the React API on Kubernetes", "Ran the on-call rota", "Wrote the style guide", "Built React dashboards"] },
        { company: "Initech", title: "Engineer", date: "2023 - 2024", details: ["Shipped React forms", "Organised the team offsite", "Kept the wiki tidy"] },
        { company: "Shop", title: "Cashier", date: "2020", details: ["Handled the register", "Stocked the shelves"] },
      ],
      projects: [{ name: "Side app", details: ["Wrote a recipe app", "Posted it online"] }],
    };

    it("keeps a resume that fits as written, with one render", async () => {
      vi.mocked(tailorResume).mockResolvedValue({ resume: tailoredContent, questions: [], model: "m" } as any);
      const store = pagedStore();
      const out = await tailorAndSaveWith(store, { baseResume: { content: base }, job: { title: "Frontend Engineer", company: "Globex" }, templateId: "jake", premium: false });
      expect(store.calls.renderPdf).toHaveLength(1);
      expect(out.content).toEqual(tailoredContent);
      expect(out.pages).toBe(1);
    });

    it("past two pages, trims the weakest bullets until the rendered PDF fits, keeping met must-haves and the current role", async () => {
      vi.mocked(tailorResume).mockResolvedValue({ resume: long, questions: [], model: "m" } as any);
      const store = pagedStore();
      const out = await tailorAndSaveWith(store, {
        baseResume: { content: long },
        job: { title: "React Engineer", company: "Globex", description: "React API platform engineer with Kubernetes" },
        templateId: "jake",
        premium: false,
      });
      expect(bulletCount(long)).toBe(11); // 3 pages
      expect(out.pages).toBe(2);
      expect(bulletCount(out.content)).toBe(10);
      expect(store.calls.renderPdf.length).toBeLessThanOrEqual(6);
      const text = JSON.stringify(out.content);
      // Both must-haves are still on the page, and the current role is kept.
      expect(text).toContain("Built the React API on Kubernetes");
      expect(out.mustHaves).toMatchObject({ met: ["React", "Kubernetes"], missing: [] });
      expect(out.content.experience?.[0].company).toBe("Acme");
      // The PDF stored is the one that fits.
      expect(vi.mocked(store.storePdf).mock.calls[0][0].length).toBe(10);
      expect(store.calls.insertResume[0].tailoring.pages).toBe(2);
    });

    it("drops a whole project or job when none of its bullets are left", async () => {
      const many = { ...long, experience: [...long.experience, ...long.experience.map((e, i) => ({ ...e, company: `Other ${i}`, date: "2019" }))] };
      vi.mocked(tailorResume).mockResolvedValue({ resume: many, questions: [], model: "m" } as any);
      const out2 = await tailorAndSaveWith(pagedStore(), {
        baseResume: { content: many },
        job: { title: "React Engineer", company: "Globex", description: "React API platform engineer with Kubernetes" },
        templateId: "jake",
        premium: false,
      });
      expect(out2.pages).toBe(2);
      expect(bulletCount(out2.content)).toBeLessThanOrEqual(10);
      // Projects go before jobs on a tie, and an emptied item is removed, not left as a bare heading.
      expect(out2.content.projects ?? []).toEqual([]);
      for (const e of out2.content.experience ?? []) expect(e.details?.length).toBeGreaterThan(0);
    });

    it("an unreadable page count saves the resume as written", async () => {
      vi.mocked(tailorResume).mockResolvedValue({ resume: long, questions: [], model: "m" } as any);
      const store = pagedStore();
      vi.mocked(countPdfPages).mockImplementation(async () => undefined);
      const out = await tailorAndSaveWith(store, { baseResume: { content: long }, job: { title: "React Engineer", company: "Globex" }, templateId: "jake", premium: false });
      expect(store.calls.renderPdf).toHaveLength(1);
      expect(out.content).toEqual(long);
      expect(out.pages).toBeUndefined();
    });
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
