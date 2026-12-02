/**
 * Checker fixes found on the owner's real base resume (lib/resume/fixtures/siri-fde):
 * the base failed its own check, so the guard threw away every project rewrite.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkNoInventedExperience } from "./checker";

const base = JSON.parse(fs.readFileSync(path.join(__dirname, "../../lib/resume/fixtures/siri-fde/base.json"), "utf8")).content;

describe("checker on the real base resume", () => {
  it("the base passes its own check ('with Next.js', 'with API-key auth', 'for CitySwipe' are not employers)", () => {
    expect(checkNoInventedExperience(base, base)).toEqual([]);
  });

  it("a rewritten project bullet that keeps those phrases passes", () => {
    const out = structuredClone(base);
    out.projects[0].details[2] = "Built an agent-first CLI with API-key auth and per-user ownership checks so AI agents can drive the platform";
    expect(checkNoInventedExperience(base, out)).toEqual([]);
  });

  it("a new 'at/with/for' employer the base never says is still flagged", () => {
    const out = structuredClone(base);
    out.projects[0].details[2] = "Built an agent-first CLI with Palantir Foundry for Lockheed Martin";
    const values = checkNoInventedExperience(base, out).map((v) => v.value);
    expect(values.join(" | ")).toMatch(/Palantir|Lockheed/);
  });

  it("an owner statement cannot ground an 'at/for' employer phrase", () => {
    const source = { ...base, ownerStatements: ["Built tools for Lockheed Martin"] };
    const out = structuredClone(base);
    out.experience[0].details[0] = "Built internal tools for Lockheed Martin";
    expect(checkNoInventedExperience(source, out).map((v) => v.value)).toContain("Lockheed Martin");
  });

  it("a bullet's capitalised opening verb is not read as part of a company name", () => {
    const out = structuredClone(base);
    out.experience[0].details[0] = "Built AgentCore agents that run the personalized-book pipelines on Amazon Bedrock";
    expect(checkNoInventedExperience(base, out).filter((v) => v.kind === "employer")).toEqual([]);
  });

  it("a two-word invented company after the verb is still flagged", () => {
    const out = structuredClone(base);
    out.experience[0].details[0] = "Joined Acme Robotics to build personalized-book pipelines on Amazon Bedrock";
    expect(checkNoInventedExperience(base, out).map((v) => v.value)).toContain("Acme Robotics");
  });
});

describe("'with <tool>' is not an employer", () => {
  it("AgentCore after 'with' is a listed skill, not a company", () => {
    const out = structuredClone(base);
    out.experience[0].details[2] = "Built LLM pipelines on Amazon Bedrock with AgentCore agents that turn interviews into written chapters";
    expect(checkNoInventedExperience(base, out).filter((v) => v.kind === "employer")).toEqual([]);
  });

  it("'at <skill>' is still an employer claim, and an unknown tool after 'with' still flags", () => {
    const out = structuredClone(base);
    out.experience[0].details[2] = "Worked at Stripe on LLM pipelines";
    expect(checkNoInventedExperience(base, out).map((v) => v.value)).toContain("Stripe");
    out.experience[0].details[2] = "Built LLM pipelines on Amazon Bedrock with Databricks";
    expect(checkNoInventedExperience(base, out).map((v) => v.value)).toContain("Databricks");
  });
});

describe("Title Case skill phrases are not companies", () => {
  it("'AgentCore AI Agents' and 'for AI Agent Workflow Orchestration' pass on the real base", () => {
    const out = structuredClone(base);
    out.experience[0].details[2] = "Built AgentCore AI Agents that invoke tools on Step Functions and Bedrock pipelines";
    out.projects[0].details[0] =
      "Engineered a distributed AI agent architecture backed by 12 custom tools, using the OpenAI Agents SDK for AI Agent Workflow Orchestration, that generates tailored resumes and cover letters";
    expect(checkNoInventedExperience(base, out).filter((v) => v.kind === "employer")).toEqual([]);
  });

  it("a phrase with an unknown word or an organisation suffix is still an employer", () => {
    const out = structuredClone(base);
    out.experience[0].details[2] = "Built AgentCore AI Agents for Acme Robotics on Step Functions";
    expect(checkNoInventedExperience(base, out).map((v) => v.value).join("|")).toMatch(/Acme Robotics/);
    out.experience[0].details[2] = "Built Bedrock pipelines for Agents Company";
    expect(checkNoInventedExperience(base, out).map((v) => v.value).join("|")).toMatch(/Agents Company/);
  });
});

describe("Siri run: bullets the guard used to swap back", () => {
  it("'with Step Functions' names the listed skill", () => {
    const out = structuredClone(base);
    out.experience[0].details[1] = "Built workflow orchestration with Step Functions and Bedrock/AgentCore pipelines";
    expect(checkNoInventedExperience(base, out).filter((v) => v.kind === "employer")).toEqual([]);
  });

  it("the summary may name the target role without its parenthetical", () => {
    const out = structuredClone(base);
    out.personalInfo.summary = "Forward Deployed Engineer targeting the Senior AI Platform Engineer role, shipping production AI software end to end on AWS.";
    const target = { company: "Siri Info Solutions (end client undisclosed)", role: "Senior AI Platform Engineer (Forward Deployment Engineer)" };
    expect(checkNoInventedExperience(base, out, { applicationTarget: target })).toEqual([]);
    // Claiming to have held it is still a title claim.
    out.personalInfo.summary = "Worked as Senior AI Platform Engineer at Crescent People.";
    expect(checkNoInventedExperience(base, out, { applicationTarget: target }).length).toBeGreaterThan(0);
  });
});

describe("slash-compound skills", () => {
  const withSkill = (s: string) => {
    const out = structuredClone(base);
    out.skills.technical = [...out.skills.technical, s];
    return out;
  };

  it("PL/SQL is not grounded by SQL alone", () => {
    expect(checkNoInventedExperience(base, withSkill("PL/SQL")).map((v) => v.value)).toContain("PL/SQL");
  });

  it("CI/CD, which the base has, still passes", () => {
    expect(checkNoInventedExperience(base, withSkill("CI/CD"))).toEqual([]);
  });

  it("UI/UX is flagged when the base never says UX", () => {
    expect(checkNoInventedExperience(base, withSkill("UI/UX")).map((v) => v.value)).toContain("UI/UX");
  });
});
