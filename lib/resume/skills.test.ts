import { describe, expect, it } from "vitest";
import { dedupeResumeSkills, dedupeSkills, dedupeSkillsSection, skillParts } from "./skills";

describe("dedupeSkills", () => {
  it("drops single skills a combined entry already names (the reported resume)", () => {
    expect(dedupeSkills(["React + TypeScript", "React", "TypeScript"])).toEqual(["React + TypeScript"]);
  });

  it("does the same inside one grouped entry, the way the writer often returns skills", () => {
    expect(dedupeSkills(["React + TypeScript, React, TypeScript"])).toEqual(["React + TypeScript"]);
    expect(dedupeSkills(["Frontend: React + TypeScript, React, TypeScript, Tailwind"])).toEqual([
      "Frontend: React + TypeScript, Tailwind",
    ]);
  });

  it("drops a single that comes before the combined entry too", () => {
    expect(dedupeSkills(["React", "Node.js", "React + TypeScript", "TypeScript"])).toEqual(["Node.js", "React + TypeScript"]);
  });

  it("ignores case and spacing, keeping the first spelling", () => {
    expect(dedupeSkills(["TypeScript", "typescript", " Type Script ", "Node.js", "node.js"])).toEqual(["TypeScript", "Node.js"]);
    expect(dedupeSkills(["react+typescript", "React", "TYPESCRIPT"])).toEqual(["react+typescript"]);
  });

  it("treats two combined entries with the same skills in any order as one", () => {
    expect(dedupeSkills(["React + TypeScript", "TypeScript & React"])).toEqual(["React + TypeScript"]);
  });

  it("keeps combined entries that only share some skills", () => {
    expect(dedupeSkills(["React + TypeScript", "React + Node.js"])).toEqual(["React + TypeScript", "React + Node.js"]);
  });

  it("never splits C++, C#, CI/CD or A/B testing", () => {
    expect(skillParts("C++")).toEqual(["c++"]);
    expect(skillParts("CI/CD")).toEqual(["ci/cd"]);
    expect(dedupeSkills(["C++", "C", "C#", "CI/CD", "CD", "A/B testing", "B testing"])).toEqual([
      "C++",
      "C",
      "C#",
      "CI/CD",
      "CD",
      "A/B testing",
      "B testing",
    ]);
  });

  it("dedupes across groups and drops a group left empty", () => {
    expect(dedupeSkills(["Languages: TypeScript, Python", "Frontend: React + TypeScript", "Other: python"])).toEqual([
      "Languages: Python",
      "Frontend: React + TypeScript",
    ]);
  });

  it("keeps commas inside parentheses", () => {
    expect(dedupeSkills(["AWS (Lambda, S3), Docker", "docker"])).toEqual(["AWS (Lambda, S3), Docker"]);
  });

  it("leaves a clean list untouched", () => {
    const list = ["AI & Agents: LLM, MCP, LangChain", "Cloud: AWS Lambda, Amazon S3", "Git"];
    expect(dedupeSkills(list)).toEqual(list);
  });
});

describe("dedupeSkillsSection", () => {
  it("checks technical and additional together, technical first", () => {
    expect(
      dedupeSkillsSection({ technical: ["React + TypeScript", "Python"], additional: ["React", "python", "Public speaking"] }),
    ).toEqual({ technical: ["React + TypeScript", "Python"], additional: ["Public speaking"] });
  });

  it("leaves missing lists missing", () => {
    expect(dedupeSkillsSection({ technical: ["React", "react"] })).toEqual({ technical: ["React"] });
    expect(dedupeSkillsSection(null)).toBeNull();
  });
});

describe("dedupeResumeSkills", () => {
  it("cleans the skills section without touching anything else", () => {
    const resume = {
      personalInfo: { email: "a@b.c" },
      experience: [{ company: "Acme", title: "Engineer", date: "2022", details: ["Built React + TypeScript UI"] }],
      skills: { technical: ["React + TypeScript", "React", "TypeScript"], additional: [] },
    };
    const out = dedupeResumeSkills(resume);
    expect(out.skills).toEqual({ technical: ["React + TypeScript"], additional: [] });
    expect(out.experience).toEqual(resume.experience);
    expect(resume.skills.technical).toHaveLength(3); // input not mutated
  });

  it("returns a resume with no skills as it is", () => {
    const resume = { personalInfo: { email: "a@b.c" } };
    expect(dedupeResumeSkills(resume)).toBe(resume);
  });
});
