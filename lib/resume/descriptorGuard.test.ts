import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { descriptorPhrases, keepsDescriptor, preserveDescriptors } from "./descriptorGuard";

const FIX = path.join(__dirname, "fixtures/siri-fde");
const base = JSON.parse(fs.readFileSync(path.join(FIX, "base.json"), "utf8")).content;
const v2 = JSON.parse(fs.readFileSync(path.join(FIX, "tailor-v2.json"), "utf8")).resume;
const DOPE = 2;
const DOPE_BASE = base.experience[DOPE].details[0];

describe("descriptor phrases", () => {
  it("reads what a product is from the base bullets", () => {
    expect(descriptorPhrases(DOPE_BASE)).toContain("internal ai platform");
    expect(descriptorPhrases(base.experience[1].details[2])).toContain("desktop app");
    expect(descriptorPhrases(base.experience[1].details[0])).toContain("automated render service");
    expect(descriptorPhrases("Live multi-tenant AI career platform with real users", { leading: true })).toContain("live multi-tenant ai career platform");
  });

  it("ignores a bare 'the tool' with no modifier", () => {
    expect(descriptorPhrases("Shipped the tool to staff")).toEqual([]);
  });

  it("matches case, spacing and plural changes", () => {
    expect(keepsDescriptor("Built an Internal AI  Platform serving as an enterprise knowledge assistant", "internal ai platform")).toBe(true);
    expect(keepsDescriptor("three production tool rollouts", "production tools")).toBe(true);
  });
});

describe("Dope: 'internal AI platform' must not become 'enterprise knowledge assistant'", () => {
  it("the stored bad output (tailor_v2) made exactly that change", () => {
    expect(v2.experience[DOPE].details[0]).toMatch(/internal enterprise knowledge assistant/);
    expect(v2.experience[DOPE].details[0]).not.toMatch(/internal AI platform/);
  });

  it("restores the candidate's own bullet and reports it", () => {
    const { resume, restored } = preserveDescriptors(base, v2);
    expect(resume.experience[DOPE].details[0]).toBe(DOPE_BASE);
    expect(restored).toContainEqual(
      expect.objectContaining({ section: "experience", index: DOPE, field: "details", descriptor: "internal ai platform", to: DOPE_BASE }),
    );
  });

  it("cuts the posting's phrase out when it is added next to the original noun (#33's allowance is gone)", () => {
    const out = structuredClone(base);
    out.experience[DOPE].details[0] =
      "Built an internal AI platform serving as an enterprise knowledge assistant that let about 5 leadership users query company data conversationally, pairing RAG with custom connectors to internal systems";
    const { resume, restored } = preserveDescriptors(base, out);
    expect(resume.experience[DOPE].details[0]).toBe(
      "Built an internal AI platform that let about 5 leadership users query company data conversationally, pairing RAG with custom connectors to internal systems",
    );
    expect(restored).toContainEqual(expect.objectContaining({ field: "details", descriptor: "enterprise knowledge assistant", kind: "added" }));
  });

  it("leaves untouched bullets, other jobs and trimmed resumes alone", () => {
    const trimmed = structuredClone(base);
    trimmed.experience = [base.experience[DOPE]];
    trimmed.projects = [];
    const { resume, restored } = preserveDescriptors(base, trimmed);
    expect(resume).toEqual(trimmed);
    expect(restored).toEqual([]);
  });

  it("restores a project description that renames what the project is", () => {
    const out = structuredClone(base);
    out.projects[0].description = "Enterprise knowledge assistant for job seekers";
    const { resume } = preserveDescriptors(base, out);
    expect(resume.projects[0].description).toBe(base.projects[0].description);
  });
});
