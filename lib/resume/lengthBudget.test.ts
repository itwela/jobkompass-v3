import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  fillBetween,
  firstSentences,
  itemScore,
  MAX_TRIM_LEVEL,
  MIN_ITEM_SCORE,
  pageBudget,
  remapAnswers,
  remapQuestions,
  requestedPages,
  trimForBudget,
  yearsOfExperience,
} from "./lengthBudget";

const FIX = path.join(__dirname, "fixtures/siri-fde");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), "utf8"));
const base = read("base.json").content;
const job = read("job.json");
const v2 = read("tailor-v2.json").resume;
const rel = { mustHaves: job.mustHaves, text: `${job.title}\n${job.description}` };
const NOW = new Date("2026-12-02T00:00:00Z");

const bulletCount = (r: any) => ["experience", "projects"].reduce((n, s) => n + (r[s] ?? []).reduce((m: number, it: any) => m + (it.details?.length ?? 0), 0), 0);
const names = (r: any, s: string) => (r[s] ?? []).map((it: any) => it.company ?? it.name);

describe("page budget for the Siri run", () => {
  it("the stored bad output had all 55 bullets on 5 pages", () => {
    expect(bulletCount(v2)).toBe(55);
    expect(read("tailor-v2.json").pages).toBe(5);
  });

  it("one page: relevant experience starts in 2024, well under ten years", () => {
    const b = pageBudget(base, rel, [], NOW);
    expect(b.pages).toBe(1);
    expect(b.years).toBeLessThan(10);
  });

  it("the 2016-2024 recording-studio and retail jobs do not count toward the years", () => {
    expect(yearsOfExperience(base.experience, NOW)).toBe(10);
    for (const name of ["Macy's", "Lowe's", "ZOA Energy", "Jimmy Jazz", "Chick-fil-A", "Independent Studio"]) {
      const item = base.experience.find((e: any) => e.company === name);
      expect(itemScore(item, rel)).toBeLessThan(MIN_ITEM_SCORE);
    }
  });

  it("two pages for ten or more relevant years, and the owner's own words win", () => {
    const senior = { experience: [{ company: "A", title: "AI Platform Engineer", date: "2012 - Present", details: ["Built LLM agents with function calling, retries and observability"] }] };
    expect(pageBudget(senior, rel, [], NOW).pages).toBe(2);
    expect(pageBudget(senior, rel, ["Keep it to one page"], NOW).pages).toBe(1);
    expect(pageBudget(base, rel, ["two pages max"], NOW).pages).toBe(2);
    expect(requestedPages(["whatever"])).toBeNull();
  });
});

describe("trimForBudget on the bad output", () => {
  it("level 0 drops what says nothing to this job and keeps the AI/platform work", () => {
    const { resume, report } = trimForBudget(v2, rel, 0, 1);
    const jobs = names(resume, "experience");
    expect(jobs).toEqual(expect.arrayContaining(["Crescent People (Vous Êtes Héritage)", "Dope Marketing"]));
    for (const gone of ["Macy's", "Lowe's", "ZOA Energy", "Jimmy Jazz", "Chick-fil-A", "Independent Studio"]) expect(jobs).not.toContain(gone);
    expect(names(resume, "projects")).toContain("JobKompass - AI Job Tracker & Analytics Platform");
    expect(report.bullets).toBeLessThan(30);
  });

  it("every level keeps fewer or equal bullets than the one before, and keeps the item order", () => {
    let last = Infinity;
    for (let level = 0; level <= MAX_TRIM_LEVEL; level++) {
      const { resume, report } = trimForBudget(v2, rel, level, 1);
      expect(report.bullets).toBeLessThanOrEqual(last);
      last = report.bullets;
      const order = names(resume, "experience").map((n: string) => names(v2, "experience").indexOf(n));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(resume.experience.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("only removes: every kept bullet is a bullet the writer returned", () => {
    const all = new Set(["experience", "projects"].flatMap((s) => v2[s].flatMap((it: any) => it.details)));
    const { resume } = trimForBudget(v2, rel, MAX_TRIM_LEVEL, 1);
    for (const s of ["experience", "projects"]) for (const it of resume[s]) for (const d of it.details) expect(all.has(d)).toBe(true);
  });

  it("Kubernetes never appears after trimming (it was never there)", () => {
    expect(JSON.stringify(trimForBudget(v2, rel, 0, 1).resume)).not.toMatch(/kubernetes/i);
  });
});

describe("questions and answers follow their items", () => {
  it("re-points a question at the trimmed index and drops one whose bullet went", () => {
    const { resume } = trimForBudget(v2, rel, 3, 1);
    const keptDope = resume.experience.findIndex((e: any) => e.company === "Dope Marketing");
    const dopeBullet = resume.experience[keptDope].details[0];
    const macy = v2.experience.findIndex((e: any) => e.company === "Macy's");
    const qs = remapQuestions(
      [
        { section: "experience" as const, index: 2, bullet: dopeBullet },
        { section: "experience" as const, index: macy, bullet: v2.experience[macy].details[0] },
      ],
      v2,
      resume,
    );
    expect(qs).toEqual([{ section: "experience", index: keptDope, bullet: dopeBullet }]);
  });

  it("answers about a dropped job are left out of the writer's input", () => {
    const { resume } = trimForBudget(base, rel, 0, 2);
    const answers = read("base.json").bulletAnswers;
    const moved = remapAnswers(answers, base, resume);
    for (const a of moved) expect(resume[a.section][a.index]).toBeDefined();
    expect(moved.length).toBeLessThanOrEqual(answers.length);
  });
});

describe("fixed sections shrink before bullets", () => {
  it("trims a flat Mar-style skill list by whole category, never orphaning a bare item", () => {
    const r = {
      skills: {
        technical: [
          "Retail: Cash handling", "Visual merchandising",
          "AI & Agents: Amazon Bedrock", "AgentCore", "Function calling",
          "Music: Pro Tools", "Logic Pro",
          "Cloud: SQS", "Step Functions",
          "Food: Food safety",
        ],
      },
    };
    const { resume } = trimForBudget(r, rel, MAX_TRIM_LEVEL, 1);
    const kept: string[] = resume.skills.technical;
    expect(kept.length).toBeLessThan(r.skills.technical.length);
    const groupOf: Record<string, string> = {
      "Visual merchandising": "Retail: Cash handling", AgentCore: "AI & Agents: Amazon Bedrock", "Function calling": "AI & Agents: Amazon Bedrock",
      "Logic Pro": "Music: Pro Tools", "Step Functions": "Cloud: SQS",
    };
    // The relevant groups stay whole, and every bare item still follows its own label.
    expect(kept.join("|")).toContain("AI & Agents: Amazon Bedrock|AgentCore|Function calling");
    expect(kept.join("|")).toContain("Cloud: SQS|Step Functions");
    kept.forEach((item, i) => {
      if (item.includes(":")) return;
      expect(kept.slice(0, i).reverse().find((x) => x.includes(":"))).toBe(groupOf[item]);
    });
  });

  it("drops coursework, extra certifications and technology lines at stricter levels", () => {
    const { resume } = trimForBudget(v2, rel, 3, 1);
    for (const e of resume.education) expect(e.details ?? []).toEqual([]);
    expect(resume.certifications.length).toBeLessThanOrEqual(2);
    for (const p of resume.projects) expect(p.technologies ?? []).toEqual([]);
    expect(resume.coreCompetencies ?? []).toEqual([]);
    // Level 0 keeps them.
    const gentle = trimForBudget(v2, rel, 0, 1).resume;
    expect(gentle.certifications.length).toBe(v2.certifications.length);
  });
});

describe("fillBetween", () => {
  it("puts back the most relevant bullets of the looser level, in the writer's order", () => {
    const fitted = trimForBudget(v2, rel, 5, 1).resume;
    const looser = trimForBudget(v2, rel, 4, 1).resume;
    const fill = fillBetween(fitted, looser, rel);
    expect(fill.count).toBeGreaterThan(0);
    expect(fill.withBullets(0)).toEqual(fitted);
    const one = fill.withBullets(1);
    expect(bulletCount(one)).toBe(bulletCount(fitted) + 1);
    // Within each item the order is the writer's order.
    for (const item of one.experience) {
      const wide = looser.experience.find((e: any) => e.company === item.company);
      const idx = item.details.map((d: string) => wide.details.indexOf(d));
      expect(idx).toEqual([...idx].sort((a: number, b: number) => a - b));
    }
    // Never more than the looser level had, and no new items.
    expect(bulletCount(fill.withBullets(fill.count))).toBeLessThanOrEqual(bulletCount(looser));
    expect(names(fill.withBullets(fill.count), "experience")).toEqual(names(fitted, "experience"));
  });
});

describe("summary at the strictest levels", () => {
  it("keeps the first sentences word for word and never splits a decimal", () => {
    const text = "Engineer on Claude 4.5 pipelines. Sole engineer on a live platform. Ships fast.";
    expect(firstSentences(text, 1)).toBe("Engineer on Claude 4.5 pipelines.");
    expect(firstSentences(text, 2)).toBe("Engineer on Claude 4.5 pipelines. Sole engineer on a live platform.");
    expect(firstSentences(text, 5)).toBe(text);
  });

  it("only the last rungs shorten the summary, and only by cutting", () => {
    const r = { personalInfo: { name: "A", summary: "First sentence here. Second one here. Third one." }, experience: [], projects: [] };
    expect(trimForBudget(r, rel, MAX_TRIM_LEVEL - 2, 1).resume.personalInfo.summary).toBe(r.personalInfo.summary);
    expect(trimForBudget(r, rel, MAX_TRIM_LEVEL, 1).resume.personalInfo.summary).toBe("First sentence here.");
    expect(r.personalInfo.summary.startsWith(trimForBudget(r, rel, MAX_TRIM_LEVEL - 1, 1).resume.personalInfo.summary)).toBe(true);
  });
});
