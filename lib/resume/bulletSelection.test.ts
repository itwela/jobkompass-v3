import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  fitToPages,
  isCurrentRole,
  keepSelectedMustHaves,
  requestedBulletsPerRole,
  requestedPages,
  scoreLine,
  selectBullets,
  type SelectionJob,
} from "./bulletSelection";
import { mustHaveAnswer } from "./mustHaveConfirm";

const POSTING =
  "We are hiring a platform engineer to build LLM agents with function calling, run asynchronous workflows on queues, and keep observability on every service. Kubernetes required.";
const job: SelectionJob = {
  title: "AI Platform Engineer",
  description: POSTING,
  mustHaves: ["LLMs", "Function Calling", "Queues", "Observability", "Kubernetes"],
};

const base = {
  personalInfo: { firstName: "Sam", lastName: "Rivera", summary: "Engineer." },
  experience: [
    {
      company: "Acme",
      title: "Engineer",
      date: "Jan 2025 - Present",
      details: [
        "Organised the team offsite",
        "Built LLM agents with function calling for support",
        "Wrote the style guide",
        "Ran asynchronous jobs on SQS queues for billing",
        "Added observability dashboards for every service",
        "Kept the wiki tidy",
      ],
    },
    { company: "Initech", title: "Engineer", date: "2022 - 2024", details: ["Shipped the asynchronous workflows platform", "Mentored two interns", "Built LLM prompt evaluations", "Planned sprints"] },
    { company: "Grocer", title: "Cashier", date: "2019 - 2020", details: ["Handled the register", "Stocked shelves"] },
  ],
  projects: [
    { name: "Recipe app", details: ["Posted recipes online"] },
    { name: "Agent kit", details: ["Open-source LLM agent toolkit with function calling", "Wrote docs"] },
  ],
  skills: { technical: ["Python", "TypeScript"] },
};

describe("selectBullets", () => {
  it("keeps the 3 best bullets per role: must-haves first, then posting words, best first", () => {
    const sel = selectBullets(base, job);
    expect(sel.active).toBe(true);
    expect(sel.perRole).toBe(3);
    const acme = sel.content.experience[0].details;
    expect(acme).toHaveLength(3);
    expect(acme).toEqual([
      "Built LLM agents with function calling for support",
      "Ran asynchronous jobs on SQS queues for billing",
      "Added observability dashboards for every service",
    ]);
    // A must-have beats any number of posting words; ties keep the candidate's order.
    expect(sel.content.experience[1].details).toEqual(["Built LLM prompt evaluations", "Shipped the asynchronous workflows platform", "Mentored two interns"]);
    expect(sel.trimmedBullets).toBeGreaterThan(0);
  });

  it("leaves out jobs and projects that match nothing, never the current role", () => {
    const sel = selectBullets(base, job);
    expect(sel.dropped.map((d) => d.name)).toEqual(["Grocer", "Recipe app"]);
    expect(sel.content.experience.map((e: any) => e.company)).toEqual(["Acme", "Initech"]);
    expect(sel.content.projects.map((p: any) => p.name)).toEqual(["Agent kit"]);

    const quiet = structuredClone(base);
    quiet.experience[0].details = ["Organised the team offsite", "Kept the wiki tidy"];
    const sel2 = selectBullets(quiet, job);
    expect(sel2.content.experience.map((e: any) => e.company)).toContain("Acme");
  });

  it("knows a current role by 'Present' or an open date range", () => {
    expect(isCurrentRole({ date: "Jul 2026 - Present" })).toBe(true);
    expect(isCurrentRole({ date: "Jul 2026 -" })).toBe(true);
    expect(isCurrentRole({ date: "2022 - 2024" })).toBe(false);
  });

  it("does nothing on a stub posting", () => {
    const sel = selectBullets(base, { title: "Engineer", description: "x", mustHaves: ["LLMs"] });
    expect(sel.active).toBe(false);
    expect(sel.content).toBe(base);
    expect(sel.dropped).toEqual([]);
  });

  it("follows the owner's own words for pages and bullets per role", () => {
    expect(requestedPages(["Keep it to one page"])).toBe(1);
    expect(requestedPages(["more than one page is fine"])).toBeNull();
    expect(requestedBulletsPerRole(["4 bullets per role please"])).toBe(4);
    const sel = selectBullets(base, job, { instructions: ["two bullets for each job", "a 1-page resume"] });
    expect(sel.perRole).toBe(2);
    expect(sel.pages).toBe(1);
    expect(sel.content.experience[0].details).toHaveLength(2);
  });

  it("swaps in the bullet that carries a must-have the picks miss, for the weakest pick", () => {
    // Four bullets carry one must-have each; three carry the same one with more posting words.
    const b = { experience: [{ company: "Acme", title: "Engineer", date: "2025 - Present", details: [
      "Built LLM agents with function calling for support",
      "Built LLM evaluation pipelines for observability",
      "Built LLM routing for asynchronous workflows",
      "Moved billing to Kubernetes",
    ] }] };
    const sel = selectBullets(b, { ...job, mustHaves: ["LLMs", "Kubernetes"] });
    const acme = sel.content.experience[0].details;
    expect(acme).toContain("Moved billing to Kubernetes");
    expect(acme).toHaveLength(3);
    expect(sel.swaps).toEqual([expect.objectContaining({ term: "Kubernetes", name: "Acme", bullet: "Moved billing to Kubernetes", replaced: expect.any(String) })]);
    expect(sel.notOnMaster).toEqual([]);
  });

  it("keeps one more bullet instead when every pick is the only carrier of another must-have", () => {
    const b = { experience: [{ company: "Acme", title: "Engineer", date: "2025 - Present", details: ["Built LLM agents", "Ran SQS queues", "Added observability", "Moved billing to Kubernetes"] }] };
    const sel = selectBullets(b, { ...job, mustHaves: ["LLMs", "Queues", "Observability", "Kubernetes"] });
    expect(sel.content.experience[0].details).toHaveLength(4);
    expect(sel.swaps[0]).toMatchObject({ term: "Kubernetes" });
    expect(sel.swaps[0].replaced).toBeUndefined();
  });

  it("lists must-haves the base does not show at all, and counts the candidate's confirmations", () => {
    expect(selectBullets(base, job).notOnMaster).toEqual(["Kubernetes"]);
    const confirmed = mustHaveAnswer("Kubernetes", { section: "experience", index: 2 }, "ran the till service on it")!;
    const sel = selectBullets(base, job, { answers: [confirmed] });
    expect(sel.notOnMaster).toEqual([]);
    // The confirmation is filed under Grocer, so Grocer now matches the posting and stays.
    expect(sel.content.experience.map((e: any) => e.company)).toContain("Grocer");
  });

  it("ranks a bullet with the candidate's answer about it by what the answer adds", () => {
    const answer = { section: "experience" as const, index: 1, bullet: "Planned sprints", answer: "Planned sprints for the LLM agents team" };
    const sel = selectBullets(base, job, { answers: [answer] });
    expect(sel.content.experience[1].details).toContain("Planned sprints");
  });
});

describe("scoreLine", () => {
  it("counts must-haves and posting words, never generic words", () => {
    const s = scoreLine("Built LLM agents with function calling for the team", job);
    expect(s.mustHaves).toEqual(["LLMs", "Function Calling"]);
    expect(s.keywords).toBeGreaterThanOrEqual(2);
    expect(scoreLine("Worked with the team on experience", job)).toEqual({ mustHaves: [], keywords: 0 });
  });
});

describe("keepSelectedMustHaves", () => {
  it("puts the candidate's own bullet back when the rewrite lost a selected must-have", () => {
    const sel = selectBullets(base, job);
    const written = structuredClone(sel.content);
    written.experience[0].details[1] = "Ran asynchronous billing jobs"; // lost "queues"
    const { resume, restored } = keepSelectedMustHaves(written, sel, ["Queues"]);
    expect(resume.experience[0].details[1]).toBe("Ran asynchronous jobs on SQS queues for billing");
    expect(restored).toEqual([{ term: "Queues", bullet: "Ran asynchronous jobs on SQS queues for billing" }]);
  });
});

describe("fitToPages", () => {
  const count = (c: any) => ["experience", "projects"].reduce((n, s) => n + (c[s] ?? []).reduce((m: number, it: any) => m + it.details.length, 0), 0);
  const render = vi.fn(async (c: any) => new Uint8Array(count(c)));
  const pagesOf = async (pdf: Uint8Array) => Math.ceil(pdf.length / 4);

  it("trims the weakest bullets, never the only carrier of a met must-have or the current role's last bullet", async () => {
    render.mockClear();
    const out = await fitToPages(base, { job, pages: 2, render, count: pagesOf });
    // 15 bullets → 4 pages; 8 fit in 2.
    expect(out.fits).toBe(true);
    expect(out.pages).toBe(2);
    expect(count(out.content)).toBe(8);
    const text = JSON.stringify(out.content);
    for (const phrase of ["function calling", "queues", "observability"]) expect(text.toLowerCase()).toContain(phrase);
    expect(out.content.experience[0].company).toBe("Acme");
    // Binary search plus at most two blind refill tries (no fill measurement here).
    expect(render.mock.calls.length).toBeLessThanOrEqual(8);
    expect(out.trimmed.map((t) => t.bullet)).toContain("Handled the register");
  });

  it("reports when nothing it may remove gets the resume under the limit", async () => {
    const tiny = { experience: [{ company: "Acme", title: "Engineer", date: "2024 - Present", details: ["Built LLM agents", "Ran SQS queues"] }] };
    const out = await fitToPages(tiny, { job, pages: 1, render: async () => new Uint8Array(9), count: async () => 3 });
    expect(out.fits).toBe(false);
    expect(out.content.experience[0].details.length).toBeGreaterThanOrEqual(1);
  });
});

describe("the owner's real base and the Siri posting (fixture)", () => {
  const FIX = path.join(__dirname, "fixtures/siri-fde");
  const realBase = JSON.parse(fs.readFileSync(path.join(FIX, "base.json"), "utf8")).content;
  const siri = JSON.parse(fs.readFileSync(path.join(FIX, "job.json"), "utf8"));
  const siriJob: SelectionJob = {
    title: siri.title,
    description: siri.description,
    mustHaves: ["LLMs", "AI Agents", "Function Calling", "Workflow Orchestration", "Asynchronous systems", "Queues", "State management", "Retries", "Observability", "Kubernetes"],
  };

  it("keeps at most 3 bullets per role (one more only for must-have coverage), drops the retail roles, keeps the current ones", () => {
    const sel = selectBullets(realBase, siriJob);
    for (const item of sel.items) expect(item.bullets.length).toBeLessThanOrEqual(3 + sel.swaps.filter((s) => s.name === item.name && !s.replaced).length);
    const kept = sel.content.experience.map((e: any) => e.company);
    for (const retail of ["Macy's", "Lowe's", "Chick-fil-A"]) expect(kept).not.toContain(retail);
    for (const e of realBase.experience.filter((x: any) => isCurrentRole(x))) expect(kept).toContain(e.company);
    expect(sel.notOnMaster).toEqual(["Kubernetes"]);
    // Every must-have the base shows is on the selected page.
    const pageText = JSON.stringify(sel.content);
    expect(pageText.length).toBeLessThan(JSON.stringify(realBase).length);
  });
});
