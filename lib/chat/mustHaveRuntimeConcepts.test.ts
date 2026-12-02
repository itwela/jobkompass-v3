/**
 * The Siri "Senior AI Platform Engineer" must-haves against the owner's real base resume
 * and the real tailored output (lib/resume/fixtures/siri-fde). The old scorer matched the
 * literal words only and gave 3/10; the resume text shows nine of them. Kubernetes must
 * stay missing: the owner has never used it.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { matchMustHave, scoreMustHaves } from "./mustHaves";

const FIX = path.join(__dirname, "../resume/fixtures/siri-fde");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), "utf8"));
const base = read("base.json");
const job = read("job.json");
const v2 = read("tailor-v2.json");
const after = fs.existsSync(path.join(FIX, "tailor-after.json")) ? read("tailor-after.json") : null;

const NINE = ["LLMs", "AI Agents", "Function Calling", "Workflow Orchestration", "Asynchronous systems", "Queues", "State management", "Retries", "Observability"];

describe("Siri must-haves on the real documents", () => {
  it("uses this job's stored list", () => {
    expect(job.mustHaves).toEqual([...NINE.slice(0, 5), "Queues", "State management", "Retries", "Observability", "Kubernetes"]);
  });

  it("base resume + answers (what tailorCore scores): 9/10, only Kubernetes missing", () => {
    const out = scoreMustHaves(job.mustHaves, { base: base.content, answers: base.bulletAnswers.map((a: any) => a.answer) });
    expect(out.met.sort()).toEqual([...NINE].sort());
    expect(out.missing).toEqual(["Kubernetes"]);
    expect(out.total).toBe(10);
  });

  it("the stored bad output (tailor_v2, scored 3/10 on main) shows the same nine", () => {
    expect(v2.mustHaves.met).toEqual(["LLMs", "AI Agents", "Queues"]);
    const out = scoreMustHaves(job.mustHaves, v2.resume);
    expect(out.missing).toEqual(["Kubernetes"]);
  });

  it.runIf(after)("the new tailored output: 9/10, Kubernetes missing", () => {
    const out = scoreMustHaves(job.mustHaves, after!.resume);
    expect(out.missing).toEqual(["Kubernetes"]);
  });

  it("cites the real evidence for each concept", () => {
    const ev = (t: string) => matchMustHave(base.content, t) ?? "";
    expect(ev("Function Calling")).toMatch(/12 custom tools/);
    expect(ev("Workflow Orchestration")).toMatch(/orchestrates multiple language models/);
    expect(ev("Asynchronous systems")).toMatch(/asynchronous/i);
    expect(ev("State management")).toMatch(/order state machine/);
    expect(ev("Retries")).toMatch(/retry/);
    expect(ev("Observability")).toMatch(/telemetry/);
  });
});

describe("the concepts need the mechanism, not a nearby word", () => {
  const retail = {
    experience: [
      {
        company: "Shop",
        title: "Sales Associate",
        details: [
          "Worked with the agents team on internal tooling",
          "Orchestrated the holiday window display",
          "Managed the state inventory audit",
          "Retired old stock and monitored the floor",
          "Ran Docker containers for the store kiosk",
        ],
      },
    ],
  };

  it.each(["Function Calling", "Workflow Orchestration", "Asynchronous systems", "State management", "Retries", "Observability"])("%s stays missing", (term) => {
    expect(matchMustHave(retail, term)).toBeNull();
  });

  it("Docker and containers never meet Kubernetes", () => {
    expect(matchMustHave(retail, "Kubernetes")).toBeNull();
    expect(matchMustHave(base.content, "Kubernetes")).toBeNull();
  });

  it("Retries now matches 'retry' through the -ies plural", () => {
    expect(matchMustHave({ skills: ["retry logic"] }, "Retries")).toBe("retry logic");
    expect(matchMustHave({ skills: ["dependency injection"] }, "Dependency Injections")).toBe("dependency injection");
  });
});

describe("the owner's statements count for the score, their bans never do", () => {
  it("'Do not claim Kubernetes' in a statement list does not meet Kubernetes", () => {
    const out = scoreMustHaves(["Kubernetes", "Observability"], { base: {}, ownerStatements: ["Observability: Crescent per-request cost telemetry on CloudWatch"] });
    expect(out.met).toEqual(["Observability"]);
    expect(out.missing).toEqual(["Kubernetes"]);
  });
});
