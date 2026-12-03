import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  accountForLength,
  DEFAULT_BULLETS_PER_ROLE,
  DEFAULT_PAGES,
  droppedAtLevel,
  fillBetween,
  itemKey,
  firstSentences,
  isCurrentRole,
  itemScore,
  lineScore,
  MAX_TRIM_LEVEL,
  MIN_ITEM_SCORE,
  nearDuplicate,
  ownerFactTerms,
  pageBudget,
  remapAnswers,
  remapQuestions,
  requestedBulletsPerRole,
  requestedPages,
  trimForBudget,
  writerBase,
} from "./lengthBudget";
import { buildTailorSystemPrompt } from "./writingStandard";

const FIX = path.join(__dirname, "fixtures/siri-fde");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), "utf8"));
const base = read("base.json").content;
const job = read("job.json");
const v2 = read("tailor-v2.json").resume;
const rel = { mustHaves: job.mustHaves, text: `${job.title}\n${job.description}` };

const bulletCount = (r: any) => ["experience", "projects"].reduce((n, s) => n + (r[s] ?? []).reduce((m: number, it: any) => m + (it.details?.length ?? 0), 0), 0);
const names = (r: any, s: string) => (r[s] ?? []).map((it: any) => it.company ?? it.name);
const RETAIL = ["Macy's", "Lowe's", "ZOA Energy", "Jimmy Jazz", "Chick-fil-A", "Independent Studio"];

describe("page budget", () => {
  it("defaults to two pages and about three bullets per role", () => {
    expect(DEFAULT_PAGES).toBe(2);
    expect(DEFAULT_BULLETS_PER_ROLE).toBe(3);
    expect(pageBudget()).toMatchObject({ pages: 2, bulletsPerRole: 3, requested: false });
    // The owner's real preferences say nothing about length: still the default.
    expect(pageBudget(["Always add Us Citizen near the top of my resume.", "I live in Atlanta Ga."])).toMatchObject({ pages: 2, bulletsPerRole: 3, requested: false });
  });

  it("the owner's own words win: one page, three pages, bullets per role", () => {
    expect(pageBudget(["Keep it to one page"])).toMatchObject({ pages: 1, bulletsPerRole: 3, requested: true });
    expect(pageBudget(["This one can be 3 pages"])).toMatchObject({ pages: 3, requested: true });
    expect(pageBudget(["a single-page resume please"]).pages).toBe(1);
    expect(pageBudget(["4 bullets per role"])).toMatchObject({ pages: 2, bulletsPerRole: 4, requested: true });
    expect(pageBudget(["one page", "two bullets for each job"])).toMatchObject({ pages: 1, bulletsPerRole: 2 });
  });

  it("reads only real limits", () => {
    expect(requestedPages(["whatever"])).toBeNull();
    expect(requestedPages(["It can be more than one page"])).toBeNull();
    expect(requestedPages(["at least two pages"])).toBeNull();
    expect(requestedPages(["ten pages"])).toBeNull();
    expect(requestedPages(["8 pages"])).toBe(4);
    expect(requestedBulletsPerRole(["lead with the data work"])).toBeNull();
    expect(requestedBulletsPerRole(["20 bullets per role"])).toBeNull();
  });
});

describe("ranking by job match", () => {
  it("a bullet that shows the posting's must-haves outranks one that does not", () => {
    const strong = "Built LLM agents with function calling, retries and CloudWatch observability";
    const weak = "Merchandised seasonal displays across the store floor";
    expect(lineScore(strong, rel)).toBeGreaterThan(lineScore(weak, rel));
  });

  it("a bullet carrying a fact only the owner's statements add ranks like two must-haves", () => {
    const facts = ownerFactTerms(["Crescent's cost telemetry used CloudWatch.", "Crescent routed Bedrock across Claude Opus and Gemma."], base);
    expect(facts).toEqual(expect.arrayContaining(["cloudwatch", "gemma"]));
    // Words the base already has are not owner-only facts.
    expect(facts).not.toContain("crescent");
    expect(facts).not.toContain("bedrock");
    const routing = "Routed Amazon Bedrock pipelines across Claude Opus and Gemma for chapter generation";
    expect(lineScore(routing, { ...rel, ownerFacts: facts }) - lineScore(routing, rel)).toBe(6);
    expect(ownerFactTerms([], base)).toEqual([]);
  });

  it("the retail and studio jobs say nothing to an AI platform posting", () => {
    for (const name of RETAIL) {
      const item = base.experience.find((e: any) => e.company === name);
      expect(itemScore(item, rel)).toBeLessThan(MIN_ITEM_SCORE);
    }
    expect(itemScore(base.experience[0], rel)).toBeGreaterThanOrEqual(MIN_ITEM_SCORE);
  });
});

describe("trimForBudget on the bad output (55 bullets, 5 pages)", () => {
  it("the stored bad output had all 55 bullets on 5 pages", () => {
    expect(bulletCount(v2)).toBe(55);
    expect(read("tailor-v2.json").pages).toBe(5);
  });

  it("level 0 is the target shape: every job, about 3 bullets each, up to 5 for the best match", () => {
    const { resume, report } = trimForBudget(v2, rel, 0);
    expect(names(resume, "experience")).toEqual(names(v2, "experience"));
    expect(names(resume, "projects")).toEqual(names(v2, "projects"));
    const counts = resume.experience.map((e: any) => e.details.length);
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
    expect(counts.filter((n: number) => n > 3)).toHaveLength(1);
    // The best match is Crescent, which keeps the extra bullets.
    expect(resume.experience[0].details).toHaveLength(5);
    expect(report.droppedItems).toEqual([]);
    expect(report.bullets).toBeLessThan(55);
  });

  it("keeps the bullets that best match the job, in the writer's order", () => {
    const { resume } = trimForBudget(v2, rel, 0);
    const caveman = v2.experience[1].details as string[];
    const kept = resume.experience[1].details as string[];
    expect(kept).toHaveLength(3);
    const idx = kept.map((d) => caveman.indexOf(d));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    const score = (d: string) => lineScore(d, rel);
    const left = caveman.filter((d) => !kept.includes(d));
    expect(Math.min(...kept.map(score))).toBeGreaterThanOrEqual(Math.max(...left.map(score)));
  });

  it("drops the weakest roles and projects first, before any role goes under 3 bullets", () => {
    const { resume, report } = trimForBudget(v2, rel, 1);
    for (const gone of RETAIL) expect(names(resume, "experience")).not.toContain(gone);
    expect(report.droppedItems.map((d) => d.name)).toEqual(expect.arrayContaining(RETAIL));
    expect(names(resume, "experience")).toEqual(expect.arrayContaining(["Crescent People (Vous Êtes Héritage)", "Dope Marketing"]));
    expect(names(resume, "projects")).toContain("JobKompass - AI Job Tracker & Analytics Platform");
    // Every role still on the page keeps the target (or all it had).
    for (const e of resume.experience) {
      const had = v2.experience.find((x: any) => x.company === e.company).details.length;
      expect(e.details.length).toBeGreaterThanOrEqual(Math.min(3, had));
    }
  });

  it("every level keeps fewer or equal bullets than the one before, and keeps the item order", () => {
    let last = Infinity;
    for (let level = 0; level <= MAX_TRIM_LEVEL; level++) {
      const { resume, report } = trimForBudget(v2, rel, level);
      expect(report.bullets).toBeLessThanOrEqual(last);
      last = report.bullets;
      const order = names(resume, "experience").map((n: string) => names(v2, "experience").indexOf(n));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(resume.experience.length).toBeGreaterThanOrEqual(2);
      expect(resume.projects.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("only removes: every kept bullet, skill and line is one the writer returned", () => {
    const all = new Set(["experience", "projects"].flatMap((s) => v2[s].flatMap((it: any) => it.details)));
    const skills = new Set(v2.skills.technical);
    for (let level = 0; level <= MAX_TRIM_LEVEL; level++) {
      const { resume } = trimForBudget(v2, rel, level);
      for (const s of ["experience", "projects"]) for (const it of resume[s]) for (const d of it.details) expect(all.has(d)).toBe(true);
      for (const sk of resume.skills.technical) expect(skills.has(sk)).toBe(true);
      expect(v2.personalInfo.summary.startsWith(resume.personalInfo.summary)).toBe(true);
      // No new keys, no new items.
      expect(resume.experience.length).toBeLessThanOrEqual(v2.experience.length);
    }
  });

  it("Kubernetes never appears after trimming (it was never there)", () => {
    for (let level = 0; level <= MAX_TRIM_LEVEL; level++) expect(JSON.stringify(trimForBudget(v2, rel, level).resume)).not.toMatch(/kubernetes/i);
  });

  it("a bigger bullets-per-role target keeps more at every level", () => {
    for (const level of [0, 3, MAX_TRIM_LEVEL]) {
      expect(trimForBudget(v2, rel, level, 4).report.bullets).toBeGreaterThanOrEqual(trimForBudget(v2, rel, level, 3).report.bullets);
    }
    expect(trimForBudget(v2, rel, 0, 1).resume.experience[1].details).toHaveLength(1);
  });
});

describe("writerBase", () => {
  it("shows the writer every job and project, with room over the final cap", () => {
    const shown = writerBase(base, rel);
    expect(names(shown, "experience")).toEqual(names(base, "experience"));
    expect(names(shown, "projects")).toEqual(names(base, "projects"));
    for (const e of shown.experience) expect(e.details.length).toBeLessThanOrEqual(8);
    expect(bulletCount(shown)).toBeLessThanOrEqual(bulletCount(base));
  });

  it("always shows a bullet the candidate answered a question about", () => {
    const item = { company: "A", title: "Eng", details: ["Merchandised displays", "Built LLM agents with function calling", "Built queues", "Built retries", "Built observability", "Built orchestration", "Built state machines"] };
    const shown = writerBase({ experience: [item, { company: "B", title: "x", details: [] }] }, rel, 1, []);
    expect(shown.experience[0].details).not.toContain("Merchandised displays");
    // Pinned: kept even though it scores lowest.
    const pinned = writerBase({ experience: [{ ...item, company: "B" }, item] }, rel, 1, ["Merchandised displays"]);
    expect(pinned.experience[1].details).toContain("Merchandised displays");
  });
});

describe("questions and answers follow their items", () => {
  it("re-points a question at the trimmed index and drops one whose bullet went", () => {
    const { resume } = trimForBudget(v2, rel, 3);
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

  it("answers keep their item index in the writer's copy (no item is dropped there)", () => {
    const shown = writerBase(base, rel);
    const answers = read("base.json").bulletAnswers;
    expect(remapAnswers(answers, base, shown)).toEqual(answers);
  });
});

describe("fixed sections shrink before bullets go under the target", () => {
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
    const { resume } = trimForBudget(r, rel, MAX_TRIM_LEVEL);
    const kept: string[] = resume.skills.technical;
    expect(kept.length).toBeLessThan(r.skills.technical.length);
    const groupOf: Record<string, string> = {
      "Visual merchandising": "Retail: Cash handling", AgentCore: "AI & Agents: Amazon Bedrock", "Function calling": "AI & Agents: Amazon Bedrock",
      "Logic Pro": "Music: Pro Tools", "Step Functions": "Cloud: SQS",
    };
    expect(kept.join("|")).toContain("AI & Agents: Amazon Bedrock|AgentCore|Function calling");
    expect(kept.join("|")).toContain("Cloud: SQS|Step Functions");
    kept.forEach((item, i) => {
      if (item.includes(":")) return;
      expect(kept.slice(0, i).reverse().find((x) => x.includes(":"))).toBe(groupOf[item]);
    });
  });

  it("drops coursework, extra certifications and technology lines at stricter levels", () => {
    const { resume } = trimForBudget(v2, rel, 4);
    for (const e of resume.education) expect(e.details ?? []).toEqual([]);
    expect(resume.certifications.length).toBeLessThanOrEqual(2);
    for (const p of resume.projects) expect(p.technologies ?? []).toEqual([]);
    expect(resume.coreCompetencies ?? []).toEqual([]);
    const gentle = trimForBudget(v2, rel, 0).resume;
    expect(gentle.certifications.length).toBe(v2.certifications.length);
  });
});

describe("near-duplicate bullets", () => {
  // From a live Siri run: the guard put the original stack bullet back next to its rewrite.
  const rewrite =
    "Architected the full AWS stack in CDK (AWS Lambda, Amazon S3, Cognito, Amazon SQS, AWS Step Functions, SES, DynamoDB, Postgres) with AWS API Gateway exposing the Lambda functions, separate dev/prod environments, web/worker containers, and a CodeBuild/Docker release pipeline owned end to end";
  const original =
    "Architected the full AWS stack in CDK (Lambda, S3, Cognito, SQS, Step Functions, SES, DynamoDB, Postgres) with separate dev/prod environments and a CodeBuild/Docker release pipeline I own end to end";
  const others = [
    "Built LLM pipelines on Amazon Bedrock with multi-LLM routing and AgentCore agents that invoke tools",
    "Orchestrated long-running AI workflows with Step Functions and SQS, checkpointing long-running runs",
    "Built throttle-aware retry around Bedrock model calls with CloudWatch telemetry",
  ];

  it("tells a repeat from a different bullet", () => {
    expect(nearDuplicate(rewrite, original)).toBe(true);
    expect(nearDuplicate(original, others[1])).toBe(false);
    expect(nearDuplicate("", original)).toBe(false);
  });

  it("a repeat gives its place to the next distinct bullet, and only comes back if nothing else is left", () => {
    const item = { company: "Crescent", title: "FDE", date: "2026 - Present", details: [others[0], rewrite, original, others[1], others[2]] };
    const kept = trimForBudget({ experience: [item, { company: "B", title: "x", details: [] }] }, rel, 0, 2).resume.experience[0].details;
    // Crescent is the best match: 2 + 2 = 4 bullets, and not both stack bullets.
    expect(kept).toHaveLength(4);
    expect(kept.filter((d: string) => d.startsWith("Architected"))).toHaveLength(1);
    const tight = trimForBudget({ experience: [{ ...item, details: [rewrite, original] }, { company: "B", title: "x", details: [] }] }, rel, 9, 2).resume;
    expect(tight.experience[0].details).toHaveLength(1);
  });
});

describe("current roles", () => {
  it("a job the candidate still holds is never left out, however little it says to the posting", () => {
    const r = {
      experience: [
        { company: "Studio", title: "Founder", date: "Jan 2026 - Present", details: ["Mixed records", "Booked artists"] },
        ...v2.experience.slice(0, 4),
      ],
      projects: [],
    };
    expect(isCurrentRole(r.experience[0])).toBe(true);
    expect(isCurrentRole({ date: "2019 - 2020" })).toBe(false);
    expect(isCurrentRole({ endDate: "Current" })).toBe(true);
    for (let level = 0; level <= MAX_TRIM_LEVEL; level++) {
      const { resume } = trimForBudget(r, rel, level);
      expect(names(resume, "experience")).toContain("Studio");
      expect(resume.experience[0].details.length).toBeGreaterThanOrEqual(1);
    }
    // A past job that says as little is left out from level 1.
    const past = { ...r, experience: [{ ...r.experience[0], date: "2016 - 2018" }, ...r.experience.slice(1)] };
    expect(names(trimForBudget(past, rel, 1).resume, "experience")).not.toContain("Studio");
  });
});

describe("refilling whole jobs and projects", () => {
  it("lists what a level dropped, best match first, and keeps it when asked", () => {
    const dropped = droppedAtLevel(v2, rel, 1);
    expect(dropped.filter((d) => d.section === "experience").map((d) => d.name)).toEqual(expect.arrayContaining(RETAIL));
    const scores = dropped.map((d) => d.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(droppedAtLevel(v2, rel, 0)).toEqual([]);

    const back = dropped.slice(0, 2);
    const { resume, report } = trimForBudget(v2, rel, 1, 3, back.map((d) => d.key));
    for (const d of back) expect(resume[d.section].map(itemKey)).toContain(d.key);
    expect(report.droppedItems).toHaveLength(dropped.length - 2);
    // Brought back in the resume's own order, with the level's caps, nothing new.
    const order = names(resume, "experience").map((n: string) => names(v2, "experience").indexOf(n));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const e of resume.experience) expect(e.details.length).toBeLessThanOrEqual(5);
  });
});

describe("fillBetween", () => {
  it("puts back the most relevant bullets of the looser level, in the writer's order", () => {
    const fitted = trimForBudget(v2, rel, 6).resume;
    const looser = trimForBudget(v2, rel, 0).resume;
    const fill = fillBetween(fitted, looser, rel);
    expect(fill.count).toBeGreaterThan(0);
    expect(fill.withBullets(0)).toEqual(fitted);
    const one = fill.withBullets(1);
    expect(bulletCount(one)).toBe(bulletCount(fitted) + 1);
    for (const item of one.experience) {
      const wide = looser.experience.find((e: any) => e.company === item.company);
      const idx = item.details.map((d: string) => wide.details.indexOf(d));
      expect(idx).toEqual([...idx].sort((a: number, b: number) => a - b));
    }
    // Never more than the target shape had, and no item comes back.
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
    expect(trimForBudget(r, rel, MAX_TRIM_LEVEL - 2).resume.personalInfo.summary).toBe(r.personalInfo.summary);
    expect(trimForBudget(r, rel, MAX_TRIM_LEVEL).resume.personalInfo.summary).toBe("First sentence here.");
    expect(r.personalInfo.summary.startsWith(trimForBudget(r, rel, MAX_TRIM_LEVEL - 1).resume.personalInfo.summary)).toBe(true);
  });
});

describe("accountForLength: budget trims are not losses, real drops are", () => {
  const shown = writerBase(base, rel);

  it("a budget trim is reported as trimmed for length, nothing as lost", () => {
    const written = structuredClone(shown);
    const final = trimForBudget(written, rel, 1).resume;
    const a = accountForLength({ base, writerInput: shown, written, final });
    expect(a.lost).toEqual({ items: [], bullets: [] });
    expect(a.trimmed.items.map((i) => i.name)).toEqual(expect.arrayContaining(RETAIL));
    // Every base bullet is either kept or trimmed.
    expect(a.kept.reduce((n, k) => n + k.bullets, 0) + a.trimmed.bullets).toBe(bulletCount(base));
  });

  it("a job the writer returned without is lost, never trimmed, even if the budget would have cut it", () => {
    const written = structuredClone(shown);
    written.experience = written.experience.filter((e: any) => e.company !== "Macy's" && e.company !== "Dope Marketing");
    const final = trimForBudget(written, rel, 1).resume;
    const a = accountForLength({ base, writerInput: shown, written, final });
    expect(a.lost.items.map((i) => i.name)).toEqual(["Dope Marketing", "Macy's"]);
    expect(a.trimmed.items.map((i) => i.name)).not.toContain("Macy's");
    expect(a.trimmed.items.map((i) => i.name)).not.toContain("Dope Marketing");
  });

  it("bullets the writer dropped are lost; bullets the budget cut are trimmed", () => {
    const written = structuredClone(shown);
    written.experience[1].details = written.experience[1].details.slice(0, 2);
    const a = accountForLength({ base, writerInput: shown, written, final: written });
    expect(a.lost.bullets).toEqual([{ section: "experience", name: "Caveman Creative", count: shown.experience[1].details.length - 2 }]);
  });
});

describe("writer prompt", () => {
  it("states the budget, asks for every bullet back and keeps keywords to what each fact supports", () => {
    const prompt = buildTailorSystemPrompt({ length: { pages: 2, bulletsPerRole: 3 } });
    expect(prompt).toContain("LENGTH");
    expect(prompt).toContain("fit on 2 pages, with about 3 bullets per role");
    expect(prompt).toContain("Still return every bullet you were given");
    expect(prompt).toMatch(/exact keywords in a bullet only where that bullet's own fact supports them/);
    expect(buildTailorSystemPrompt({ length: { pages: 1, bulletsPerRole: 2 } })).toContain("fit on one page, with about 2 bullets per role");
    expect(buildTailorSystemPrompt()).not.toContain("LENGTH");
  });
});
