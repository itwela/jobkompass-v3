/**
 * The length budget end to end through the real pipeline (lib/resume/tailorCore.ts →
 * tailorResume.ts → fact guard → trim ladder), with the model and the page count mocked.
 *
 * Fixture: the owner's real base resume (contact fields blanked), the real Siri posting and
 * the owner's real --instructions. The writer is handed a pre-trimmed copy of the base, so
 * the mocked model answers with exactly what it was shown (parsed back out of the prompt)
 * plus the edits each case makes. Trimming must never bring back what the guard stripped,
 * never add anything, and never count a real drop as a length trim.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/chat/mustHaves", async (orig) => {
  const real = await orig<typeof import("../../lib/chat/mustHaves")>();
  const job = JSON.parse(
    (await import("node:fs")).readFileSync((await import("node:path")).join(__dirname, "../../lib/resume/fixtures/siri-fde/job.json"), "utf8"),
  );
  return {
    ...real,
    mustHavesForJob: vi.fn(async () => job.mustHaves),
    // The fake renderer below writes the page count into the first byte.
    countPdfPages: vi.fn(async (pdf: Uint8Array) => pdf[0]),
  };
});

import { tailorAndSaveWith, TailorFailedError, type TailorStore } from "../../lib/resume/tailorCore";
import { itemScore, ownerFactTerms } from "../../lib/resume/lengthBudget";
import { ownerStatementLines } from "../../lib/resume/ownerFacts";
import { checkNoInventedExperience } from "./checker";

const FIX = path.join(__dirname, "../../lib/resume/fixtures/siri-fde");
const fullBase = JSON.parse(fs.readFileSync(path.join(FIX, "base.json"), "utf8"));
const job = JSON.parse(fs.readFileSync(path.join(FIX, "job.json"), "utf8"));
const ownerInstructions = fs.readFileSync(path.join(FIX, "instructions.txt"), "utf8");
const base = fullBase.content;

const CRESCENT = 0;
const CAVEMAN = 1;
const DOPE = 2;
const JOBKOMPASS = 0;
const RETAIL = ["Macy's", "Lowe's", "ZOA Energy", "Jimmy Jazz", "Chick-fil-A", "Independent Studio"];

const FACT_BULLETS = {
  cloudwatch:
    "Built LLM pipelines on Amazon Bedrock and AgentCore that turn interviews (AWS Transcribe) into written chapters, with per-request cost telemetry on CloudWatch to keep generation spend visible",
  checkpointing:
    "Built throttle-aware retry around Amazon Bedrock model calls and checkpointing of long-running Step Functions and AgentCore runs so generation waits out throttle and quota errors",
  routing: "Routed Amazon Bedrock pipelines across Claude Opus and Gemma for chapter generation",
  toolCallingCrescent: "Built AgentCore agents that invoke tools through LLM function calling for the personalized-book platform",
};

/** A page holds about 20 bullets plus the fixed sections; enough to make the base overflow. */
const pagesFor = (content: any) => {
  const bullets = ["experience", "projects"].reduce((n, s) => n + (content[s] ?? []).reduce((m: number, it: any) => m + (it.details?.length ?? 0), 0), 0);
  return Math.max(1, Math.ceil((bullets + (content.skills?.technical?.length ?? 0) / 2) / 20));
};

function fakeStore(): TailorStore & { saved: any[]; renders: any[] } {
  const saved: any[] = [];
  const renders: any[] = [];
  return {
    saved,
    renders,
    saveAnswers: vi.fn(async () => {}),
    renderPdf: vi.fn(async (content: any) => {
      renders.push(structuredClone(content));
      return new Uint8Array([pagesFor(content), 0, 0, 0]);
    }),
    storePdf: vi.fn(async () => "storage1" as any),
    insertResume: vi.fn(async (row: any) => {
      saved.push(row);
      return "resume1" as any;
    }),
    setTailorMeta: vi.fn(async () => {}),
  };
}

type Edit = (r: any) => void;
let edits: Edit[] = [];
let shown: any = null;
beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "test-key";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: any) => {
      const user = JSON.parse(init.body).messages.find((m: any) => m.role === "user").content as string;
      shown = JSON.parse(user.slice(user.indexOf("Candidate resume JSON:\n") + "Candidate resume JSON:\n".length));
      const reply = structuredClone(shown);
      for (const e of edits) e(reply);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ resume: reply, questions: [] }) }, finish_reason: "stop" }] }), {
        status: 200,
      });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  edits = [];
});

async function run(...e: Edit[]) {
  edits = e;
  const store = fakeStore();
  const out = await tailorAndSaveWith(store, {
    baseResume: { content: base, bulletAnswers: fullBase.bulletAnswers },
    job,
    templateId: "mar",
    premium: true,
    instructions: [ownerInstructions],
  });
  return { out, store, content: out.content as any };
}

const text = (r: any) => JSON.stringify(r);
const allBullets = (r: any) => ["experience", "projects"].flatMap((s) => (r[s] ?? []).flatMap((it: any) => it.details ?? []));
const companies = (r: any) => (r.experience ?? []).map((e: any) => e.company);

describe("length budget through the real writer and guard", () => {
  it("fits two pages, about 3 bullets per role, the weakest jobs out first, nothing lost", async () => {
    const { out, content, store } = await run();
    expect(out.budget).toMatchObject({ pages: 2, bulletsPerRole: 3, fits: true });
    expect(out.pages).toBeLessThanOrEqual(2);
    expect(store.renders.length).toBeGreaterThan(1);
    expect(companies(content)).toEqual(expect.arrayContaining(["Crescent People (Vous Êtes Héritage)", "Caveman Creative", "Dope Marketing"]));
    // The weakest jobs went first: every job left out scores no higher than every job kept.
    const rel = { mustHaves: job.mustHaves, text: `${job.title}\n${job.description}`, ownerFacts: ownerFactTerms(ownerStatementLines([ownerInstructions]), base) };
    const score = (name: string) => itemScore(shown.experience.find((e: any) => e.company === name), rel);
    const keptScores = companies(content).map(score);
    const leftOut = out.budget.trimmed.items.filter((i) => i.section === "experience").map((i) => i.name);
    expect(leftOut.length).toBeGreaterThan(0);
    for (const name of leftOut) expect(RETAIL).toContain(name);
    for (const name of leftOut) expect(score(name)).toBeLessThanOrEqual(Math.min(...keptScores));
    const counts = content.experience.map((e: any) => e.details.length);
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
    expect(counts.filter((n: number) => n > 3).length).toBeLessThanOrEqual(1);
    expect(out.budget.lost).toEqual({ items: [], bullets: [] });
    expect(out.changes.find((c) => c.section === "missing")).toBeUndefined();
    // Every kept bullet is a base bullet: the mocked writer changed nothing.
    const baseBullets = new Set(allBullets(base));
    for (const b of allBullets(content)) expect(baseBullets.has(b)).toBe(true);
  }, 120_000);

  it("keeps the four confirmed facts and the 'internal AI platform' noun through the trim", async () => {
    const { content } = await run((r) => {
      const d = r.experience[CRESCENT].details;
      d.splice(0, 4, FACT_BULLETS.toolCallingCrescent, FACT_BULLETS.cloudwatch, FACT_BULLETS.checkpointing, FACT_BULLETS.routing);
    });
    const crescent: string[] = content.experience[CRESCENT].details;
    for (const fact of Object.values(FACT_BULLETS)) expect(crescent).toContain(fact);
    const dope = content.experience.find((e: any) => e.company === "Dope Marketing");
    expect(dope.details.join(" ")).toMatch(/internal AI platform/);
  }, 120_000);

  it("fakes the guard strips never come back through trimming or refill", async () => {
    const { content } = await run(
      (r) => (r.experience[CAVEMAN].details[0] = "Led AI platform delivery for Palantir Technologies clients across finance"),
      (r) => {
        r.experience[CRESCENT].details[1] = "Ran the web and worker containers on Kubernetes with separate dev and prod environments";
        r.skills.technical = [...r.skills.technical, "Orchestration: Kubernetes"];
      },
      (r) => (r.experience[CRESCENT].details[2] = "Wrote transactional SQL for orders and payments in Snowflake, orchestrated by Airflow"),
      (r) => (r.skills.technical = [...r.skills.technical, "CI and Data: Jenkins, Oracle, PL/SQL"]),
      (r) => (r.experience[CRESCENT].details[3] = "Cut Bedrock throttle failures by 73% with throttle-aware retry around model calls"),
    );
    expect(text(content)).not.toMatch(/Palantir|Kubernetes|Snowflake|Airflow|Jenkins|Oracle|PL\/SQL|73%/i);
    // Whatever survives passes the checker against the base alone.
    const vs = checkNoInventedExperience(base, content).map((v) => v.value).join(" ");
    expect(vs).not.toMatch(/Palantir|Kubernetes|Snowflake|Jenkins|73%/i);
  }, 120_000);

  it("the owner's 'one page' wins and the PDF fits it", async () => {
    edits = [];
    const store = fakeStore();
    const out = await tailorAndSaveWith(store, {
      baseResume: { content: base, bulletAnswers: fullBase.bulletAnswers },
      job,
      templateId: "mar",
      premium: true,
      instructions: [ownerInstructions, "Keep it to one page."],
    });
    expect(out.budget).toMatchObject({ pages: 1, requested: true });
    expect(out.pages).toBe(1);
    expect(allBullets(out.content).length).toBeLessThan(20);
  }, 120_000);
});

describe("a real drop by the writer is still caught, a budget trim is not", () => {
  it("a writer that drops a job is rejected and nothing is saved", async () => {
    const store = fakeStore();
    edits = [(r) => r.experience.splice(DOPE, 1)];
    await expect(
      tailorAndSaveWith(store, {
        baseResume: { content: base, bulletAnswers: fullBase.bulletAnswers },
        job,
        templateId: "mar",
        premium: true,
        instructions: [ownerInstructions],
      }),
    ).rejects.toBeInstanceOf(TailorFailedError);
    expect(store.saved).toEqual([]);
  }, 120_000);

  it("bullets the writer drops are put back before the budget ranks them, so none count as lost", async () => {
    const { out, content } = await run((r) => {
      r.experience[CRESCENT].details = r.experience[CRESCENT].details.slice(0, 2);
      r.projects[JOBKOMPASS].details = r.projects[JOBKOMPASS].details.slice(0, 1);
    });
    expect(out.budget.lost).toEqual({ items: [], bullets: [] });
    // Crescent still has its full budget: the restored bullets were ranked like any other.
    expect(content.experience[CRESCENT].details.length).toBe(5);
    expect(shown.experience[CRESCENT].details.length).toBeGreaterThan(2);
  }, 120_000);
});
