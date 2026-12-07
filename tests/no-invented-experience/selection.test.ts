/**
 * The tailor writer with the bullet selection (lib/resume/bulletSelection.ts), end to end
 * through lib/resume/tailorResume.ts with the model mocked, on the owner's real base resume
 * and the real Siri posting.
 *
 * - The writer is given only the selection (3 bullets per role, matching items only).
 * - The fact guard still reads the full base: a fact from a bullet that was not selected
 *   may be used, and anything the base does not show is still stripped.
 * - Puts back only what the writer was given: a selected bullet the guard removes or the
 *   writer drops comes back; a bullet the selection left out never does.
 * - A selected job or project the writer drops is still rejected (no resume), as before.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tailorResume } from "../../lib/resume/tailorResume";
import { selectBullets, type SelectionJob } from "../../lib/resume/bulletSelection";
import { checkNoInventedExperience } from "./checker";

const FIX = path.join(__dirname, "../../lib/resume/fixtures/siri-fde");
const base = JSON.parse(fs.readFileSync(path.join(FIX, "base.json"), "utf8")).content;
const job = JSON.parse(fs.readFileSync(path.join(FIX, "job.json"), "utf8"));
const select: SelectionJob = {
  title: job.title,
  description: job.description,
  mustHaves: ["LLMs", "AI Agents", "Function Calling", "Workflow Orchestration", "Asynchronous systems", "Queues", "State management", "Retries", "Observability", "Kubernetes"],
};
const selection = selectBullets(base, select);
const picked = selection.content;

let replies: unknown[] = [];
const prompts: string[] = [];
beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "test-key";
  prompts.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: any) => {
      prompts.push(JSON.parse(init.body).messages[1].content);
      const resume = replies.length > 1 ? replies.shift() : replies[0];
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ resume, questions: [] }) }, finish_reason: "stop" }] }), { status: 200 });
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = async (reply: unknown, extra: Partial<Parameters<typeof tailorResume>[0]> = {}) => {
  replies = [reply];
  return tailorResume({ baseContent: base, company: job.company, role: job.title, jobDescription: job.description, select, instructionsFromOwner: true, ...extra });
};
const allBullets = (r: any) => ["experience", "projects"].flatMap((s) => (r?.[s] ?? []).flatMap((i: any) => i.details ?? []));
const companies = (r: any) => (r.experience ?? []).map((e: any) => e.company);
const crescentIdx = 0;

describe("the writer gets only the selection", () => {
  it("sends the picked jobs, projects and bullets, and nothing it left out", async () => {
    const out = await run(picked);
    expect(out).not.toBeNull();
    const sent = JSON.parse(prompts[0].slice(prompts[0].indexOf("Candidate resume JSON:\n") + "Candidate resume JSON:\n".length));
    expect(sent).toEqual(picked);
    expect(companies(sent)).not.toContain("Macy's");
    expect(sent.experience[crescentIdx].details.length).toBeLessThanOrEqual(4);
    expect(out!.selection?.active).toBe(true);
    // The saved resume is the selection's shape, not the base's.
    expect(companies(out!.resume)).toEqual(companies(picked));
  });

  it("tells the writer to rewrite only what it was given", async () => {
    await run(picked);
    expect(JSON.stringify(prompts)).not.toContain("Keep the same number of bullets in each item");
  });

  it("moves stored answers to the selection's item indexes", async () => {
    // An answer filed under base experience[4] (Dataforce) and one under Macy's (left out).
    const dataforce = base.experience.findIndex((e: any) => e.company === "Dataforce");
    const answers = [
      { section: "experience" as const, index: dataforce, bullet: base.experience[dataforce].details[0], answer: "About 2,000 clips a week" },
      { section: "experience" as const, index: 5, bullet: base.experience[5].details[0], answer: "About 40 customers a day" },
    ];
    await run(picked, { answers });
    const block = prompts[0].match(/Candidate answers[^\n]*\n(\[.*\])/)![1];
    const sent = JSON.parse(block);
    expect(sent).toHaveLength(1);
    expect(picked.experience[sent[0].index].company).toBe("Dataforce");
  });
});

describe("the fact guard still reads the full base", () => {
  it("keeps a fact from a Crescent bullet the selection did not pick", async () => {
    const unpicked = base.experience[crescentIdx].details.find((d: string) => !picked.experience[crescentIdx].details.includes(d));
    expect(unpicked).toBeTruthy();
    const reply = structuredClone(picked);
    reply.experience[crescentIdx].details[0] = `${picked.experience[crescentIdx].details[0]}; ${unpicked}`.slice(0, 400);
    const out = await run(reply);
    expect(out!.resume.experience[crescentIdx].details[0]).toBe(reply.experience[crescentIdx].details[0]);
  });

  it("still strips an invented employer, tool and metric, and puts back the selected bullet, never an unselected one", async () => {
    const reply = structuredClone(picked);
    reply.experience[crescentIdx].details[1] = "Led Kubernetes migration for Palantir Technologies, cutting costs 73%";
    const out = await run(reply);
    const text = JSON.stringify(out!.resume);
    expect(text).not.toMatch(/Palantir|Kubernetes|73%/);
    const kept = out!.resume.experience[crescentIdx].details;
    expect(kept).toHaveLength(picked.experience[crescentIdx].details.length);
    expect(kept).toContain(picked.experience[crescentIdx].details[1]);
    const left = base.experience[crescentIdx].details.filter((d: string) => !picked.experience[crescentIdx].details.includes(d));
    for (const d of left) expect(kept).not.toContain(d);
    expect(checkNoInventedExperience(base, out!.resume)).toEqual([]);
  });
});

describe("drops: on purpose by the selection vs. by the writer", () => {
  it("a job or project the selection left out is not a drop", async () => {
    const out = await run(picked);
    expect(out).not.toBeNull();
    expect(companies(out!.resume)).not.toContain("Chick-fil-A");
  });

  it("a SELECTED job the writer drops is still rejected: no resume, nothing saved", async () => {
    const reply = structuredClone(picked);
    reply.experience.splice(1, 1);
    const out = await run(reply);
    expect(out).toBeNull();
  });

  it("a SELECTED bullet the writer drops comes back in the candidate's words; unselected ones stay out", async () => {
    const reply = structuredClone(picked);
    const lost = reply.experience[crescentIdx].details.pop();
    const out = await run(reply);
    const kept = out!.resume.experience[crescentIdx].details;
    expect(kept).toContain(lost);
    expect(kept).toHaveLength(picked.experience[crescentIdx].details.length);
    expect(allBullets(out!.resume).length).toBe(allBullets(picked).length);
  });

  it("without a selection the writer still gets every job (callers that do not select)", async () => {
    replies = [base];
    const out = await tailorResume({ baseContent: base, company: job.company, role: job.title, jobDescription: job.description });
    expect(companies(out!.resume)).toEqual(companies(base));
    expect(out!.selection).toBeUndefined();
  });
});
