import { afterEach, describe, expect, it, vi } from "vitest";
import * as plans from "@/lib/progress/waitSteps";
import { waitProgress, type WaitPlan } from "@/lib/progress/waitSteps";
import { extractJob, SYSTEM_FIELDS_ONLY, SYSTEM_WITH_DESCRIPTION } from "@/lib/onboarding/extractJob";

const plan: WaitPlan = {
  estimate: "About 10 seconds.",
  estimateMs: 10_000,
  slowNote: "Still working.",
  steps: [{ label: "A", ms: 2_000 }, { label: "B", ms: 5_000 }, { label: "C", ms: 3_000 }],
};

const ALL = Object.values(plans).filter((v): v is WaitPlan => typeof v === "object" && v !== null && "steps" in v);

describe("waitProgress", () => {
  it("starts on the first step", () => {
    expect(waitProgress(plan, 0)).toEqual({ active: 0, overdue: false });
    expect(waitProgress(plan, 1_999).active).toBe(0);
  });

  it("moves on as each step's time passes", () => {
    expect(waitProgress(plan, 2_000).active).toBe(1);
    expect(waitProgress(plan, 6_999).active).toBe(1);
    expect(waitProgress(plan, 7_000).active).toBe(2);
  });

  it("never passes the last step, however long the wait runs", () => {
    expect(waitProgress(plan, 60_000).active).toBe(2);
    expect(waitProgress(plan, 10 * 60_000).active).toBe(2);
  });

  it("says it is still working only once the estimate has passed", () => {
    expect(waitProgress(plan, 9_999).overdue).toBe(false);
    expect(waitProgress(plan, 10_000).overdue).toBe(true);
  });

  it("copes with a single step", () => {
    expect(waitProgress({ ...plan, steps: [{ label: "Only", ms: 1 }] }, 99_000)).toEqual({ active: 0, overdue: true });
  });
});

describe("JkWaitSteps", () => {
  it("renders every step, spins only the first, and gives the estimate", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: JkWaitSteps } = await import("@/app/jk-components/jkWaitSteps");
    const html = renderToStaticMarkup(createElement(JkWaitSteps, { plan }));
    for (const s of plan.steps) expect(html).toContain(s.label);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/motion-safe:animate-spin/g)).toHaveLength(1);
    expect(html).toContain(plan.estimate);
    expect(html).not.toContain("animate-pulse");
    expect(renderToStaticMarkup(createElement(JkWaitSteps, { plan, showEstimate: false }))).not.toContain(plan.estimate);
  });
});

describe("wait plans", () => {
  it("covers every wait", () => {
    expect(ALL.length).toBeGreaterThanOrEqual(6);
  });

  it.each(ALL.map((p) => [p.steps[0].label, p] as const))("%s: reaches its last step before it says it is slow", (_label, p) => {
    const beforeLast = p.steps.slice(0, -1).reduce((n, s) => n + s.ms, 0);
    expect(beforeLast).toBeLessThanOrEqual(p.estimateMs);
    expect(p.steps.length).toBeGreaterThanOrEqual(2);
  });

  it("copy is short and plain", () => {
    for (const p of ALL) {
      for (const text of [p.estimate, p.slowNote, ...p.steps.map((s) => s.label)]) {
        expect(text).not.toMatch(/[—–…!]/);
        expect(text.length).toBeLessThanOrEqual(60);
      }
    }
  });
});

describe("extractJob", () => {
  const original = process.env.OPENROUTER_API_KEY;
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.OPENROUTER_API_KEY = original;
  });

  function stubModel(reply: object) {
    process.env.OPENROUTER_API_KEY = "test";
    const calls: { system: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      calls.push({ system: JSON.parse(init.body).messages[0].content });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200 });
    }));
    return calls;
  }

  it("keeps pasted text as the description and does not ask the model to copy it", async () => {
    const calls = stubModel({ company: "Acme", title: "Engineer", keywords: ["React"], skills: [] });
    const pasted = "  Engineer at Acme. Build the product with React and TypeScript. Five years of experience.  ";
    const job = await extractJob(pasted, undefined, { pasted: true });
    expect(calls[0].system).toBe(SYSTEM_FIELDS_ONLY);
    expect(calls[0].system).not.toMatch(/"description"/);
    expect(job?.description).toBe(pasted.trim());
  });

  // Dec 30 2026: a new customer pasted postings with no company name and was told twice
  // "That does not read like a job posting".
  it("keeps a pasted job that names no company, with the company left blank", async () => {
    stubModel({ isJob: true, company: "", title: "Guest Services Coordinator", keywords: [], skills: [] });
    expect(await extractJob("x".repeat(120), undefined, { pasted: true })).toMatchObject({ company: "", title: "Guest Services Coordinator" });
  });

  it("keeps a job with a company and no title", async () => {
    stubModel({ isJob: true, company: "Harborview Hotels", title: "" });
    expect(await extractJob("x".repeat(120), undefined, { pasted: true })).toMatchObject({ company: "Harborview Hotels", title: "Job" });
  });

  it.each([{ isJob: false, company: "", title: "" }, { isJob: false, company: "Acme", title: "Recipe" }, { company: "", title: "" }])("still turns away text that is not a job: %o", async (reply) => {
    stubModel(reply);
    expect(await extractJob("x".repeat(120), undefined, { pasted: true })).toBeNull();
  });

  it("saveJobFromPosting: a full plan still stops before the model is called", async () => {
    const { saveJobFromPosting } = await import("@/lib/onboarding/saveJob");
    const calls = stubModel({ company: "Acme", title: "Engineer" });
    const convex = { query: vi.fn(async () => ({ allowed: false })), mutation: vi.fn() };
    const r = await saveJobFromPosting(convex as never, { description: "x".repeat(120) });
    expect(r).toMatchObject({ ok: false, status: 402, code: "limit" });
    expect(calls).toHaveLength(0);
    expect(convex.mutation).not.toHaveBeenCalled();
  });

  it("saveJobFromPosting: a failed plan check answers 500 and saves nothing", async () => {
    const { saveJobFromPosting } = await import("@/lib/onboarding/saveJob");
    const calls = stubModel({ company: "Acme", title: "Engineer" });
    const convex = { query: vi.fn(async () => { throw new Error("network"); }), mutation: vi.fn() };
    const r = await saveJobFromPosting(convex as never, { description: "x".repeat(120) });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(calls).toHaveLength(0);
  });

  it("saveJobFromPosting: pasted text is saved as the description", async () => {
    const { saveJobFromPosting } = await import("@/lib/onboarding/saveJob");
    stubModel({ company: "Acme", title: "Engineer", keywords: [], skills: [] });
    const pasted = "Engineer at Acme. ".repeat(10).trim();
    const convex = { query: vi.fn(async () => ({ allowed: true })), mutation: vi.fn(async () => "job1") };
    const r = await saveJobFromPosting(convex as never, { description: pasted });
    expect(r).toMatchObject({ ok: true, jobId: "job1" });
    expect(convex.mutation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ description: pasted, company: "Acme" }));
  });

  it("asks for the description when the text is a fetched page", async () => {
    const calls = stubModel({ company: "Acme", title: "Engineer", keywords: [], skills: [], description: "Build the product." });
    const job = await extractJob("Nav Home Jobs Engineer at Acme. Build the product.", "https://acme.co/jobs/1");
    expect(calls[0].system).toBe(SYSTEM_WITH_DESCRIPTION);
    expect(job?.description).toBe("Build the product.");
  });
});
