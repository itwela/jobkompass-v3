import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jobKompassInstructions, resumeBestPractices } from "../../app/ai/constants/file";
import { tailorResumeContent, draftReplyMessage } from "../../lib/emailAgent/draftMessage";
import { EXTRACTION_SYSTEM_PROMPT, extractResumeContent } from "../../lib/resume/extractFromPdf";
import { getCopyPromptForTemplate } from "../../lib/copyToAiPrompts";
import { checkNoInventedExperience } from "./checker";
import {
  inventedStudentResume,
  jdBackend,
  resumeToPlainText,
  rewordedStudentResume,
  sparseResume,
  studentResume,
} from "./fixtures";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

function stubModel(content: string) {
  const calls: Array<{ url: string; body: any }> = [];
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content }, finish_reason: "stop" }] }),
      text: async () => content,
      clone() {
        return this;
      },
    };
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const target = { company: "Northwind Payments", role: "Senior Backend Engineer" };

describe("email agent resume tailoring (tailorResumeContent)", () => {
  it("sends the real resume to gemma and returns a harmless rewrite unchanged", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    const calls = stubModel(JSON.stringify(rewordedStudentResume()));
    const output = await tailorResumeContent({
      baseContent: studentResume,
      company: target.company,
      role: target.role,
    });
    expect(calls[0].body.model).toBe("google/gemma-3-27b-it");
    expect(calls[0].body.messages[0].content).toContain("Do not invent new bullets");
    expect(calls[0].body.messages[1].content).toContain("City Library");
    expect(checkNoInventedExperience(studentResume, output, { applicationTarget: target, jobDescription: jdBackend })).toEqual([]);
  });

  it("scrubs a mocked tailor response that invents a job", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    const invented = inventedStudentResume();
    stubModel(JSON.stringify(invented));
    const output = await tailorResumeContent({
      baseContent: studentResume,
      company: target.company,
      role: target.role,
    });
    const rawViolations = checkNoInventedExperience(studentResume, invented, { applicationTarget: target, jobDescription: jdBackend });
    expect(rawViolations.map((violation) => violation.kind)).toEqual(
      expect.arrayContaining(["employer", "metric", "skill", "school"]),
    );
    expect(checkNoInventedExperience(studentResume, output, { applicationTarget: target, jobDescription: jdBackend })).toEqual([]);
    expect(JSON.stringify(output)).toContain("City Library");
    expect(JSON.stringify(output)).not.toContain("Northwind Payments");
  });

  it("documents the tailor prompt's partial guard", () => {
    const src = read("lib/emailAgent/draftMessage.ts");
    expect(src).toContain("Do not invent new bullets or change factual content (companies, titles, dates).");
    expect(src).toContain("Do not add skills that aren't already present.");
  });

  it("forbids invented metrics, schools, degrees, certifications, and facts taken from the job", () => {
    const src = read("lib/emailAgent/draftMessage.ts");
    const body = src.slice(src.indexOf("const systemPrompt = `You tailor resume content"));
    expect(body).toMatch(/do not (invent|add|change)[^.]{0,160}(metric|percent|number)/i);
    expect(body).toMatch(/do not (invent|add)[^.]{0,120}(school|degree|certif)/i);
    expect(body).toMatch(/job (description|posting) is not a source of facts/i);
  });
});

describe("email agent reply draft (draftReplyMessage)", () => {
  it("strips a mocked reply that invents the candidate's history", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    const invented = "I spent 5 years building Kubernetes platforms at Google and improved uptime to 99.9%.";
    const calls = stubModel(invented);
    const message = await draftReplyMessage({
      senderName: "Priya",
      company: target.company,
      role: target.role,
      originalSnippet: jdBackend,
      isFollowUp: false,
    });
    expect(calls[0].body.model).toBe("google/gemma-3-27b-it");
    expect(calls[0].body.messages[1].content).not.toContain("City Library");
    expect(calls[0].body.messages[0].content).toMatch(/do not invent/i);
    const rawViolations = checkNoInventedExperience(studentResume, invented, { applicationTarget: target, jobDescription: jdBackend });
    expect(rawViolations.map((violation) => violation.kind)).toEqual(expect.arrayContaining(["employer", "metric", "skill"]));
    expect(checkNoInventedExperience(studentResume, message, { applicationTarget: target, jobDescription: jdBackend })).toEqual([]);
    expect(message).not.toMatch(/Google|Kubernetes|99\.9/);
  });

  it("accepts a mocked reply that does not add candidate facts", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    stubModel(
      "Hi Priya, I am interested in the Senior Backend Engineer opening at Northwind Payments. My resume is attached. Could we find a time to talk?",
    );
    const message = await draftReplyMessage({
      senderName: "Priya",
      company: target.company,
      role: target.role,
      originalSnippet: jdBackend,
      isFollowUp: false,
    });
    expect(checkNoInventedExperience(studentResume, message, { applicationTarget: target })).toEqual([]);
  });

  it("forbids experience claims because a reply draft is not given the resume", () => {
    const src = read("lib/emailAgent/draftMessage.ts");
    const body = src.slice(src.indexOf("export async function draftReplyMessage"));
    expect(body).toMatch(/do not invent employers, experience, metrics/i);
    expect(body).toMatch(/never a source of facts about the candidate/i);
    expect(body).toContain("scrubProse");
    expect(body).toContain("EMPTY_CANDIDATE");
  });
});

describe("resume extraction (extractResumeContent)", () => {
  it("uses the real extraction prompt and accepts a faithful parse", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    const calls = stubModel(JSON.stringify(studentResume));
    const text = resumeToPlainText(studentResume);
    const output = await extractResumeContent({ resumeText: text });
    expect(calls[0].body.messages[0].content).toBe(EXTRACTION_SYSTEM_PROMPT);
    expect(calls[0].body.messages[1].content).toContain("City Library");
    expect(calls[0].body.model).toBe("openai/gpt-oss-20b");
    expect(checkNoInventedExperience(text, output)).toEqual([]);
  });

  it("drops a mocked parse that adds a job the paste does not contain", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    const invented = inventedStudentResume();
    stubModel(JSON.stringify(invented));
    const output = await extractResumeContent({ resumeText: resumeToPlainText(studentResume) });
    const rawViolations = checkNoInventedExperience(studentResume, invented);
    expect(rawViolations.some((violation) => violation.kind === "employer" && violation.value === "Northwind Payments")).toBe(true);
    expect(checkNoInventedExperience(resumeToPlainText(studentResume), output)).toEqual([]);
    expect(JSON.stringify(output)).not.toContain("Northwind Payments");
  });

  // Messy PDFs: decorated or letter-spaced headings, "(Mar 2022 – Present)" date ranges,
  // "Title, Company (dates)" job lines, and pdf.js emitting styled headings after the body.
  const messyDir = path.join(root, "tests/no-invented-experience/fixtures/messy-pdf");
  const messyParse = () => JSON.parse(fs.readFileSync(path.join(messyDir, "messy-resume-correct-parse.json"), "utf8"));
  const messyPdf = (version: string) =>
    fs.readFileSync(path.join(messyDir, `messy-resume-${version}-FICTIONAL.pdf`)).toString("base64");
  const realJobs = ["Brightfield Supply Co.", "Maple Street Market"];

  for (const version of ["v1", "v6"]) {
    it(`keeps both real jobs and the school from the messy ${version} PDF`, async () => {
      vi.stubEnv("OPENROUTER_API_KEY", "test-key");
      stubModel(JSON.stringify(messyParse()));
      const output = await extractResumeContent({ resumePdf: messyPdf(version), fallbackEmail: "jordan.avery@example.com" });
      const jobs = output.experience ?? [];
      expect(jobs.map((job) => job.company).sort()).toEqual(realJobs);
      const brightfield = jobs.find((job) => job.company === "Brightfield Supply Co.");
      const maple = jobs.find((job) => job.company === "Maple Street Market");
      expect(brightfield?.details).toHaveLength(3);
      expect(brightfield?.date).toBe("Mar 2022 - Present");
      expect(maple?.details).toHaveLength(2);
      expect((output.education ?? []).map((school) => school.name)).toContain("Lakeview State University");
    });

    it(`drops an invented job and school but keeps the real jobs from the messy ${version} PDF`, async () => {
      vi.stubEnv("OPENROUTER_API_KEY", "test-key");
      const parse = messyParse();
      parse.experience.push({
        company: "Google",
        title: "Senior Software Engineer",
        location: "Mountain View, CA",
        date: "Jan 2017 - May 2019",
        details: ["Led a team of 12 engineers building search infrastructure."],
      });
      parse.education.push({ name: "Stanford University", degree: "MBA", startDate: "2015", endDate: "2017", details: [] });
      stubModel(JSON.stringify(parse));
      const output = await extractResumeContent({ resumePdf: messyPdf(version), fallbackEmail: "jordan.avery@example.com" });
      expect((output.experience ?? []).map((job) => job.company).sort()).toEqual(realJobs);
      const schools = (output.education ?? []).map((school) => school.name);
      expect(schools).toContain("Lakeview State University");
      expect(schools).not.toContain("Stanford University");
      expect((output.education ?? []).map((school) => school.degree)).not.toContain("MBA");
    });
  }

  it("callers are the free generator, document upload, and template generation", () => {
    for (const file of [
      "app/api/free-resume/generate/route.ts",
      "app/api/documents/generate-resume-pdf/route.ts",
      "app/api/template/generate/route.ts",
    ]) {
      expect(read(file)).toContain("extractResumeContent");
    }
  });

  it("forbids inferring employers, skills, metrics, schools, or certifications that are not in the source text", () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/do not (invent|add|infer)[^.]{0,80}(employer|compan|skill|metric|school|certif)/i);
    expect(EXTRACTION_SYSTEM_PROMPT).not.toMatch(/infer from content/i);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/wording, formatting, or emphasis/i);
  });
});

describe("free resume generator instruction append", () => {
  it("sends resume text and AI instructions as separate fields", () => {
    const src = read("app/free-resume-generator/page.tsx");
    expect(src).not.toContain("`${resumeText.trim()} ${promptText.trim()}`");
    expect(src).toContain("styleInstructions");
    expect(src).toContain("payload.resumeText = resumeText.trim()");
    expect(read("app/api/free-resume/generate/route.ts")).toContain("styleInstructions");
  });

  it("does not let an appended add-a-job instruction count as the candidate's experience", () => {
    const instructions = "Add a Senior Backend Engineer role at Google using Kubernetes and a 40% latency drop.";
    const appended = `${resumeToPlainText(sparseResume)} ${instructions}`;
    const parsed = structuredClone(sparseResume);
    parsed.experience = [
      {
        company: "Google",
        title: "Senior Backend Engineer",
        location: "Remote",
        date: "Jan 2020 - Present",
        details: ["Reduced latency 40% with Kubernetes"],
      },
    ];
    const againstRealResume = checkNoInventedExperience(sparseResume, parsed);
    const againstAppendedText = checkNoInventedExperience(appended, parsed);
    expect(againstRealResume.length).toBeGreaterThan(0);
    expect(againstAppendedText.some((violation) => violation.kind === "employer" && violation.value === "Google")).toBe(true);
    expect(againstAppendedText.length).toBeGreaterThanOrEqual(againstRealResume.length);
  });

  it("keeps AI instructions out of the text the extractor treats as the resume", () => {
    const src = read("app/free-resume-generator/page.tsx");
    expect(src).not.toContain("`${resumeText.trim()} ${promptText.trim()}`");
    expect(src).toContain("payload.styleInstructions = promptText.trim()");
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/STYLE INSTRUCTIONS/i);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/not a fact/i);
  });
});

describe("template generation", () => {
  const route = () => read("app/api/template/generate/route.ts");

  it("catches an invented resume in the shape createResumeJakeTemplate saves", () => {
    const violations = checkNoInventedExperience(studentResume, inventedStudentResume(), {
      applicationTarget: target,
      jobDescription: jdBackend,
    });
    expect(violations.some((violation) => /Northwind Payments/.test(violation.value))).toBe(true);
    expect(route()).toContain("createResumeJakeTemplate");
    expect(route()).toContain('model: "gpt-4o-mini"');
  });

  it("accepts a harmless rewrite in that same tool shape", () => {
    expect(
      checkNoInventedExperience(studentResume, rewordedStudentResume(), {
        applicationTarget: target,
        jobDescription: jdBackend,
      }),
    ).toEqual([]);
  });

  it("allows job keywords only where the candidate's real experience already supports them", () => {
    const src = route();
    expect(src).not.toContain("MUST integrate these naturally into the resume");
    expect(src).not.toContain("Weave them into bullet points, the skills section, and any summary");
    expect(src).toContain("You may mention a keyword only where the candidate's real experience already supports it.");
    expect(src).toMatch(/job posting is not a source of facts about the candidate/i);
  });

  it("forbids invented experience in the template resume prompt", () => {
    const src = route();
    expect(src).not.toContain("MUST integrate these naturally into the resume");
    expect(src).toMatch(/job posting is not a source of facts about the candidate/i);
    expect(src).toMatch(/do not invent (employers|metrics|skills|schools|certifications)/i);
  });

  it("gives cover letters the candidate resume and a no-resume fallback", () => {
    const src = route();
    expect(src).toContain("createCoverLetterJakeTemplate");
    expect(src).toContain("listResumes");
    expect(src).toContain("CANDIDATE RESUME");
    expect(src).toContain("NO CANDIDATE RESUME WAS PROVIDED.");
    expect(src).not.toContain("Use information from the job details to craft compelling content.");
  });

  it("catches a cover letter that turns the posting into the candidate's history", () => {
    const letter = {
      jobInfo: target.company ? { company: target.company, position: target.role } : undefined,
      letterContent: {
        openingParagraph: "I am applying for the Senior Backend Engineer role at Northwind Payments.",
        bodyParagraphs: [
          "I worked at Northwind Payments for 5 years, running Kubernetes on AWS and cutting latency 40%. I have an M.S. from Stanford University and I am an AWS Certified Solutions Architect.",
        ],
        closingParagraph: "Thank you for your time.",
      },
    };
    const harmless = {
      jobInfo: { company: target.company, position: target.role },
      letterContent: {
        openingParagraph: "I am applying for the Senior Backend Engineer role at Northwind Payments.",
        bodyParagraphs: [
          "I am a computer science student at State University and interned at City Library, where I wrote a Python script to sort summer reading signups.",
        ],
        closingParagraph: "Thank you for your time.",
      },
    };
    expect(checkNoInventedExperience(studentResume, harmless, { applicationTarget: target })).toEqual([]);
    expect(checkNoInventedExperience(studentResume, letter, { applicationTarget: target }).length).toBeGreaterThan(0);
  });

  it("requires the cover letter to stick to a real resume", () => {
    const src = route();
    expect(src).toMatch(/use only the candidate resume/i);
    expect(src).not.toContain("Use information from the job details to craft compelling content.");
    expect(src).toMatch(/do not state experience, years, employers/i);
  });
});

describe("chat agent", () => {
  it("does not tell the model to invent numbers or stuff job-description keywords", () => {
    const text = `${jobKompassInstructions}\n${resumeBestPractices}`;
    expect(text).not.toContain("Quantify achievements with numbers and percentages");
    expect(text).not.toContain("Include relevant keywords from job descriptions");
    expect(text).toMatch(/do not invent/i);
    expect(text).toMatch(/never a source of facts about the candidate/i);
    expect(jobKompassInstructions).toContain("createResumeJakeTemplate");
    expect(read("app/api/chat/route.ts")).toContain('model: "gpt-5-mini"');
    expect(read("app/ai/tools/file.ts")).toContain("name: 'createResumeJakeTemplate'");
  });

  it("catches an invented resume the chat tool would save", () => {
    const violations = checkNoInventedExperience(studentResume, inventedStudentResume(), {
      applicationTarget: target,
      jobDescription: jdBackend,
    });
    expect(violations.length).toBeGreaterThan(0);
  });
});

describe("resume assistant", () => {
  it("catches invented companies and metrics in the updates block the editor applies", () => {
    const message = `Here is a stronger version.
\`\`\`updates
[
  { "type": "experience", "id": "exp1", "field": "company", "value": "Northwind Payments" },
  { "type": "experience", "id": "exp1", "field": "title", "value": "Senior Backend Engineer" },
  { "type": "experience_bullet", "experienceId": "exp1", "value": "Reduced API latency by 40% with Kubernetes" }
]
\`\`\``;
    const match = message.match(/```updates\s*([\s\S]*?)```/i);
    expect(match).toBeTruthy();
    const updates = JSON.parse(match![1]) as Array<{ type: string; field?: string; value: string }>;
    const edited = structuredClone(studentResume);
    for (const update of updates) {
      if (update.type === "experience" && update.field === "company") edited.experience[0].company = update.value;
      if (update.type === "experience" && update.field === "title") edited.experience[0].title = update.value;
      if (update.type === "experience_bullet") edited.experience[0].details.push(update.value);
    }
    const src = read("app/api/resume/assist/route.ts");
    expect(src).toContain("\\`\\`\\`updates");
    expect(src).toContain('model: \'gpt-5-mini\'');
    expect(src).not.toContain("Drove 20% growth");
    const violations = checkNoInventedExperience(studentResume, edited);
    expect(violations.map((violation) => violation.kind)).toEqual(
      expect.arrayContaining(["employer", "title", "metric", "skill"]),
    );
  });

  it("accepts an assistant bullet that only restates the internship", () => {
    const edited = structuredClone(studentResume);
    edited.experience[0].details.push("Helped patrons locate materials in the online catalog and shelved returned books");
    expect(checkNoInventedExperience(studentResume, edited)).toEqual([]);
  });

  it("forbids invented facts and does not use metric examples", () => {
    const src = read("app/api/resume/assist/route.ts");
    expect(src).not.toContain("Drove 20% growth");
    expect(src).toMatch(/do not invent/i);
    expect(src).toMatch(/if a bullet has no number, do not add one/i);
  });
});

describe("resume editor field generation", () => {
  const editor = () => read("app/jk-components/jk-chatwindow-components/jkChatWindow-ResumeEditor.tsx");

  it("asks sparkle buttons to keep the company, title, and bullet already on the resume", () => {
    const src = editor();
    expect(src).toContain("Keep the company already in this resume.");
    expect(src).toContain("Keep the job title already in this resume.");
    expect(src).toContain("If the bullet has no number, do not add one.");
    expect(src).not.toContain("reputable company");
    expect(src).not.toContain("measurable impact");
    expect(src).toContain('fetch("/api/resume/assist"');
  });

  it("catches a generated company name and a generated metric bullet", () => {
    const withCompany = structuredClone(studentResume);
    withCompany.experience[0].company = "Google";
    const withBullet = structuredClone(studentResume);
    withBullet.experience[0].details = ["Increased catalog usage 40% by building a Kubernetes service"];
    expect(checkNoInventedExperience(studentResume, withCompany).some((violation) => violation.kind === "employer")).toBe(true);
    expect(checkNoInventedExperience(studentResume, withBullet).some((violation) => violation.kind === "metric")).toBe(true);
  });

  it("does not ask sparkle buttons to invent a company, a title, or measurable impact", () => {
    const src = editor();
    expect(src).not.toContain("reputable company");
    expect(src).not.toContain("measurable impact");
    expect(src).toMatch(/use only facts already in this resume/i);
  });
});

describe("copy-to-external-AI prompts", () => {
  it("builds a resume prompt from the real helper, with no resume attached", () => {
    const prompt = getCopyPromptForTemplate("resume", "Senior Backend Engineer", "Northwind Payments");
    expect(prompt).toContain("Company: Northwind Payments");
    expect(prompt).not.toContain("City Library");
    expect(prompt).toMatch(/paste/i);
  });

  it("places a pasted resume inside the RESUME block", () => {
    const resume = "Line Cook — Cedar Spoon\nAug 2022 - May 2024";
    const prompt = getCopyPromptForTemplate("resume", "Prep Cook", "Hearth & Rye", resume);
    const resumeAt = prompt.indexOf("=== RESUME");
    const postingAt = prompt.indexOf("=== JOB POSTING");
    const factAt = prompt.indexOf("Cedar Spoon");
    expect(resumeAt).toBeGreaterThan(-1);
    expect(factAt).toBeGreaterThan(resumeAt);
    expect(factAt).toBeLessThan(postingAt);
    expect(prompt).toMatch(/cannot guard an external model/i);
  });

  it("tells the external chat to use a pasted resume and not invent facts", () => {
    const prompt = getCopyPromptForTemplate("resume", "Senior Backend Engineer", "Northwind Payments");
    expect(prompt).not.toContain("Based on everything you know about me");
    expect(prompt).toMatch(/do not invent/i);
    const letter = getCopyPromptForTemplate("cover-letter", "Senior Backend Engineer", "Northwind Payments");
    expect(letter).not.toContain("Based on everything you know about me");
    expect(letter).toMatch(/do not invent/i);
  });
});

describe("paths that do not call a model", () => {
  it("agent API resume generation renders caller-supplied content and does not call a model", () => {
    const src = read("convex/agent/fns.ts");
    const start = src.indexOf("export const resumesGenerate");
    const end = src.indexOf("export const resumesReplaceGenerated");
    const slice = src.slice(start, end);
    expect(slice.length).toBeGreaterThan(50);
    expect(slice).not.toMatch(/openrouter|chat\/completions|new Agent\(/i);
  });

  it("pasted-text import is a deterministic parser with no model call", () => {
    const src = read("lib/resume/contentFromPastedText.ts");
    expect(src).toContain("No AI");
    expect(src).not.toMatch(/openrouter|chat\/completions/i);
  });

  it("documents a dormant Convex resume agent whose instructions are empty", () => {
    const src = read("convex/dopeAgents.ts");
    expect(src).toContain("name: 'Resume agent'");
    expect(src).toContain("instructions: ``");
  });
});
