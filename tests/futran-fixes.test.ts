/**
 * Regressions from the first production tailor on the bullet selection (Futran, AI Engineer -
 * Healthcare Domain, template mar):
 *  1. Crescent got the Stripe/order bullet twice ("…orders; worked…" and "…orders, and worked…").
 *  2. The Dope bullet gained "serving as an enterprise knowledge assistant".
 *  3. The page guard cut the RAG Chat App project while the last page was a third empty.
 *  4. No question for AWS SageMaker; number questions took slots from must-have questions.
 *  5. "vector databases" scored missing next to "Pinecone, RAG / vector search".
 * The posting below is a paraphrase of the requirement lines only.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tailorResume, finishWritten } from "../lib/resume/tailorResume";
import { capToSelection, fitToPages, selectBullets, type SelectionJob } from "../lib/resume/bulletSelection";
import { bulletCore, dedupeNearIdenticalBullets, nearIdentical } from "../lib/resume/bulletDedupe";
import { addedDescriptors, preserveDescriptors } from "../lib/resume/descriptorGuard";
import { looselyShown, mergeQuestions, mustHaveQuestions } from "../lib/resume/mustHaveConfirm";
import { findEvidence, scoreMustHaves } from "../lib/chat/mustHaves";
import { withoutUnselected, type BulletQuestion } from "../lib/resume/bulletQuestions";
import { scrubInventedExperience } from "../lib/resume/noInventedFacts";
import { checkNoInventedExperience } from "./no-invented-experience/checker";

const FIX = path.join(__dirname, "../lib/resume/fixtures/siri-fde");
const base = JSON.parse(fs.readFileSync(path.join(FIX, "base.json"), "utf8")).content;

const FUTRAN_MUST_HAVES = ["Python", "TensorFlow", "PyTorch", "scikit-learn", "LangChain", "RAG", "vector databases", "REST API", "AWS SageMaker", "Java"];
const futran: SelectionJob & { title: string } = {
  title: "AI Engineer - Healthcare Domain (Remote)",
  description: [
    "Required: strong programming skills in Python and/or Java.",
    "Hands-on experience with ML frameworks (TensorFlow, PyTorch, scikit-learn) and/or LLM/GenAI tooling (LangChain, RAG, prompt engineering, vector databases).",
    "Experience building and consuming REST APIs and integrating ML/AI services into full-stack or backend applications.",
    "Familiarity with a cloud AI/ML platform (AWS SageMaker, Azure ML, or GCP Vertex AI).",
    "Working knowledge of MLOps: CI/CD for ML, model monitoring and versioning. Strong SQL.",
    "Hands-on experience with AI coding assistants. Comfortable working with client stakeholders in a regulated healthcare environment.",
  ].join("\n"),
  mustHaves: FUTRAN_MUST_HAVES,
};

const CRESCENT = 0;
const DOPE = base.experience.findIndex((e: any) => e.company === "Dope Marketing");
const STRIPE_BASE = base.experience[CRESCENT].details.find((d: string) => d.startsWith("Integrated Stripe"));
const STRIPE_WRITER = STRIPE_BASE.replace("; worked directly", ", and worked directly");
const DOPE_BASE = base.experience[DOPE].details[0];
const DOPE_FUTRAN =
  "Built an internal AI platform serving as an enterprise knowledge assistant, letting about 5 leaders query company data conversationally for the first time, pairing RAG with custom connectors to internal systems that had no off-the-shelf integrations";

// ---- 1. the same bullet twice ----------------------------------------------------------

describe("1. near-identical bullets", () => {
  it("the Futran pair is one bullet: punctuation and a connective apart", () => {
    expect(STRIPE_BASE).toContain("; worked directly with the vendor");
    expect(nearIdentical(STRIPE_BASE, STRIPE_WRITER)).toBe(true);
    expect(bulletCore(STRIPE_BASE)).toEqual(bulletCore(STRIPE_WRITER));
  });

  it("different bullets, or the same sentence with a different number, are not", () => {
    expect(nearIdentical(STRIPE_BASE, base.experience[CRESCENT].details[1])).toBe(false);
    expect(nearIdentical("Cut review time by 20% across 200 videos", "Cut review time by 30% across 200 videos")).toBe(false);
    expect(nearIdentical("Won 1st place at a hackathon", "Won 1st place at a hackathon during the fellowship")).toBe(false);
  });

  it("keeps the writer's wording, in the first copy's place", () => {
    const resume = structuredClone(base);
    resume.experience[CRESCENT].details = [base.experience[CRESCENT].details[2], STRIPE_BASE, base.experience[CRESCENT].details[1], STRIPE_WRITER];
    const { resume: out, removed } = dedupeNearIdenticalBullets(resume, base);
    expect(out.experience[CRESCENT].details).toEqual([base.experience[CRESCENT].details[2], STRIPE_WRITER, base.experience[CRESCENT].details[1]]);
    expect(removed).toEqual([expect.objectContaining({ kept: STRIPE_WRITER, removed: STRIPE_BASE })]);
  });

  it("the selection never picks the same base bullet twice", () => {
    const doubled = structuredClone(base);
    doubled.experience[CRESCENT].details.push(STRIPE_WRITER);
    const sel = selectBullets(doubled, futran);
    const picked = sel.content.experience[CRESCENT].details as string[];
    for (let i = 0; i < picked.length; i++) for (let j = i + 1; j < picked.length; j++) expect(nearIdentical(picked[i], picked[j])).toBe(false);
  });

  it("root cause: the guard's by-index rebuild appends base bullets past the writer's last one; they are dropped", () => {
    const sel = selectBullets(base, futran);
    const given = sel.content;
    const crescent = given.experience.find((e: any) => e.company === base.experience[CRESCENT].company);
    const written = structuredClone(given);
    const w = written.experience.find((e: any) => e.company === crescent.company);
    w.details = w.details.map((d: string) => (d === STRIPE_BASE ? STRIPE_WRITER : d));
    // Anything the guard must strip makes it rebuild jobs from the full base, merging by index.
    written.experience.find((e: any) => e.company === "Dope Marketing").details[1] += " on Kubernetes";
    const guarded: any = scrubInventedExperience(base, written, { applicationTarget: { company: "Futran", role: futran.title } });
    const g = guarded.experience.find((e: any) => e.company === crescent.company);
    expect(g.details.length).toBeGreaterThan(w.details.length);
    const scoped: any = withoutUnselected(base, given, written, guarded);
    const s = scoped.experience.find((e: any) => e.company === crescent.company);
    expect(s.details).toEqual(w.details);
  });
});

describe("1. the per-role cap holds after every restore pass", () => {
  it("cuts an item back to what the selection gave it, keeping must-have carriers", () => {
    const sel = selectBullets(base, futran);
    const final = structuredClone(sel.content);
    const crescent = final.experience[0];
    const extra = base.experience[CRESCENT].details.filter((d: string) => !crescent.details.includes(d)).slice(0, 2);
    crescent.details = [...crescent.details, ...extra];
    const { resume, removed } = capToSelection(final, sel, futran, { base });
    expect(resume.experience[0].details).toHaveLength(sel.content.experience[0].details.length);
    expect(removed).toHaveLength(2);
    for (const term of sel.onMaster) expect(findEvidence([JSON.stringify(resume)], term)).not.toBeNull();
  });

  it("allows one new owner-stated bullet over the cap, never a base copy", () => {
    const sel = selectBullets(base, futran);
    const final = structuredClone(sel.content);
    const n = final.experience[0].details.length;
    final.experience[0].details.push("Owner stated: led the vendor onboarding call series with the print partner");
    final.experience[0].details.push(base.experience[CRESCENT].details.find((d: string) => !sel.content.experience[0].details.includes(d)));
    const { resume } = capToSelection(final, sel, futran, { base, ownerStatements: ["I led the vendor onboarding call series"] });
    expect(resume.experience[0].details).toHaveLength(n + 1);
    expect(resume.experience[0].details).toContain("Owner stated: led the vendor onboarding call series with the print partner");
  });
});

// ---- 2. added descriptors ----------------------------------------------------------------

describe("2. a rewrite may not add what a product is", () => {
  const withDope = (bullet: string) => {
    const out = structuredClone(base);
    out.experience[DOPE].details[0] = bullet;
    return out;
  };

  it("the exact Futran bullet: the appositive is cut, the rest (answer number, RAG) stays", () => {
    const { resume, restored } = preserveDescriptors(base, withDope(DOPE_FUTRAN), { grounding: ["About 5 users."] });
    const out = resume.experience[DOPE].details[0];
    expect(out).not.toMatch(/enterprise|knowledge assistant|serving as/i);
    expect(out).toBe(
      "Built an internal AI platform, letting about 5 leaders query company data conversationally for the first time, pairing RAG with custom connectors to internal systems that had no off-the-shelf integrations",
    );
    expect(restored).toContainEqual(expect.objectContaining({ descriptor: "enterprise knowledge assistant", kind: "added" }));
  });

  it.each([
    ["acting as", "Built an internal AI platform acting as the company's knowledge assistant that let leadership query company data conversationally"],
    ["as an", "Built an internal AI platform as an enterprise copilot that let leadership query company data conversationally, pairing RAG with custom connectors"],
    ["functioning as", "Built an internal AI platform functioning as a clinical decision assistant for leadership, pairing RAG with custom connectors to internal systems"],
  ])("variant (%s) loses the added role phrase", (_label, bullet) => {
    const out = preserveDescriptors(base, withDope(bullet)).resume.experience[DOPE].details[0];
    expect(out).toMatch(/internal AI platform/);
    expect(out).not.toMatch(/assistant|copilot/i);
  });

  it("a new noun for what it is (new head noun, or a category word the source never uses) reverts to the base bullet", () => {
    for (const bullet of [
      "Built an enterprise knowledge assistant on an internal AI platform that let leadership query company data conversationally",
      "Built an internal AI platform, a healthcare AI platform that let leadership query company data conversationally, pairing RAG with custom connectors",
    ]) {
      expect(preserveDescriptors(base, withDope(bullet)).resume.experience[DOPE].details[0]).toBe(DOPE_BASE);
    }
  });

  it("legit keyword rewording the fact supports still passes", () => {
    const ok = [
      "Built an internal AI platform that let about 5 leaders query company data conversationally for the first time, pairing RAG with custom connectors to internal systems that had no off-the-shelf integrations",
    ];
    for (const bullet of ok) expect(preserveDescriptors(base, withDope(bullet), { grounding: ["About 5 users."] }).resume.experience[DOPE].details[0]).toBe(bullet);
    const apis = structuredClone(base);
    apis.experience[DOPE].details[1] = "Designed and shipped REST APIs granting AI agents instant access to millions of housing and client records, cutting manual lookup time from hours to minutes (by over ~60%)";
    expect(preserveDescriptors(base, apis).resume.experience[DOPE].details[1]).toBe(apis.experience[DOPE].details[1]);
    const crescent = structuredClone(base);
    crescent.experience[CRESCENT].details[2] = crescent.experience[CRESCENT].details[2].replace("Built LLM pipelines", "Built production LLM pipelines");
    expect(preserveDescriptors(base, crescent).resume.experience[CRESCENT].details[2]).toBe(crescent.experience[CRESCENT].details[2]);
    expect(addedDescriptors("Built a RAG chat app that answers questions from vector-searched content", "Built a retrieval-augmented chat app that answers questions from vector-searched content")).toEqual([]);
  });

  it("the summary loses an added role phrase too", () => {
    const out = structuredClone(base);
    out.personalInfo.summary = "AI Engineer who builds production LLM and RAG applications on AWS, including an internal AI platform serving as an enterprise knowledge assistant.";
    const { resume } = preserveDescriptors(base, out);
    expect(resume.personalInfo.summary).toBe("AI Engineer who builds production LLM and RAG applications on AWS, including an internal AI platform.");
  });
});

// ---- 1 + 2 through the real writer path (model mocked) -------------------------------------

describe("1 + 2. tailorResume and the chat's second guard pass end with no duplicate and no added descriptor", () => {
  const sel = selectBullets(base, futran);
  let replies: unknown[] = [];
  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ resume: replies[0], questions: [] }) }, finish_reason: "stop" }] }), { status: 200 })),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const futranReply = () => {
    const reply = structuredClone(sel.content);
    for (const item of reply.experience) {
      item.details = item.details.map((d: string) => (d === STRIPE_BASE ? STRIPE_WRITER : d === DOPE_BASE ? DOPE_FUTRAN : d));
    }
    return reply;
  };
  const expectClean = (resume: any) => {
    for (const section of ["experience", "projects"]) {
      for (const item of resume[section] ?? []) {
        const given = sel.content[section].find((g: any) => (g.company ?? g.name) === (item.company ?? item.name));
        expect(item.details.length).toBeLessThanOrEqual(given.details.length);
        for (let i = 0; i < item.details.length; i++)
          for (let j = i + 1; j < item.details.length; j++) expect(nearIdentical(item.details[i], item.details[j])).toBe(false);
      }
    }
    const text = JSON.stringify(resume);
    expect(text).not.toMatch(/enterprise knowledge assistant|serving as/i);
    expect(text).not.toContain("orders; worked directly");
  };

  it("the selection picked the Stripe bullet for Crescent (the Futran setup)", () => {
    expect(sel.content.experience[0].details).toContain(STRIPE_BASE);
    expect(sel.content.experience.map((e: any) => e.company)).toContain("Dope Marketing");
  });

  it("tailorResume", async () => {
    replies = [futranReply()];
    const out = await tailorResume({ baseContent: base, company: "Futran", role: futran.title, jobDescription: futran.description, select: futran, answers: [], instructionsFromOwner: true });
    expectClean(out!.resume);
    expect(out!.resume.experience[0].details).toContain(STRIPE_WRITER);
  });

  it("the chat path: a second full-base guard pass, then finishWritten", async () => {
    replies = [futranReply()];
    const out = await tailorResume({ baseContent: base, company: "Futran", role: futran.title, jobDescription: futran.description, select: futran });
    // Anything the second pass must strip (here a tool the base does not show) makes it rebuild from the full base.
    const drafted = structuredClone(out!.resume);
    drafted.experience[1].details[0] += " on Kubernetes";
    const reguarded: any = scrubInventedExperience(base, drafted, { applicationTarget: { company: "Futran", role: futran.title } });
    // The second pass alone brings back every left-out job and the base's extra bullets.
    expect(reguarded.experience.length).toBe(base.experience.length);
    const { resume } = finishWritten({ baseContent: base, writerContent: out!.selection!.content, written: out!.resume, guarded: reguarded, selection: out!.selection });
    expect(resume.experience.map((e: any) => e.company)).toEqual(sel.content.experience.map((e: any) => e.company));
    expectClean(resume);
  });
});

// ---- 3. page fill --------------------------------------------------------------------------

describe("3. the page guard refills the last page", () => {
  // A toy renderer: a page holds 20 lines; an item heading takes 3, a bullet one line per 60 chars.
  const LINES = 20;
  const linesOf = (c: any) =>
    ["experience", "projects"].reduce((n, s) => n + (c[s] ?? []).reduce((m: number, it: any) => m + 3 + it.details.reduce((k: number, d: string) => k + Math.ceil(d.length / 60), 0), 0), 0);
  const render = vi.fn(async (c: any) => new Uint8Array(linesOf(c)));
  const count = async (pdf: Uint8Array) => Math.max(1, Math.ceil(pdf.length / LINES));
  const fill = async (pdf: Uint8Array) => (pdf.length - (Math.ceil(pdf.length / LINES) - 1) * LINES) / LINES;
  const job: SelectionJob = { title: "AI Engineer", description: "LLM pipelines on Bedrock with Python and vector databases. ".repeat(3), mustHaves: ["Python", "vector databases"] };
  /** A bullet n lines long. */
  const L = (s: string, n: number) => `${s} ${"x".repeat(60 * n)}`.slice(0, 60 * n - 1);
  const content = {
    experience: [
      { company: "Acme", title: "AI Engineer", date: "2025 - Present", details: [L("Built Python LLM pipelines on Bedrock", 2), L("Shipped Python agents", 2), L("Ran Python evals", 2)] },
      { company: "Globex", title: "Engineer", date: "2022 - 2024", details: [L("Built Python services", 2), L("Owned the Python data layer", 2)] },
      { company: "Initech", title: "Engineer", date: "2020 - 2022", details: [L("Kept the billing reports running", 1), L("Maintained the old invoicing tool", 2), L("Wrote the release notes", 1)] },
    ],
    projects: [
      // The only line showing "vector databases" (the RAG Chat App bullet on the Futran run).
      { name: "RAG Chat App", details: ["Built a chat app that answers from vector-searched content"] },
      { name: "Side Project", details: [L("Made a small game", 1)] },
      { name: "Big Project", details: [L("Did a thing with LLM pipelines", 3), L("Did another thing", 4), L("Third thing", 3)] },
    ],
  };
  const withBack = (out: any, bullet: string) => {
    // The final resume with one trimmed bullet put back where it was.
    const keep = new Set(["experience", "projects"].flatMap((s) => (out.content[s] ?? []).flatMap((i: any) => i.details)));
    keep.add(bullet);
    const c = structuredClone(content) as any;
    for (const s of ["experience", "projects"]) c[s] = c[s].map((i: any) => ({ ...i, details: i.details.filter((d: string) => keep.has(d)) })).filter((i: any) => i.details.length);
    return c;
  };

  it("44 lines on a 40-line limit: the binary search cuts 7 lines, the refill puts a 3-line bullet back, the page ends full", async () => {
    render.mockClear();
    expect(linesOf(content)).toBe(44);
    const out = await fitToPages(content, { job, pages: 2, render, count, fill });
    expect(out.fits).toBe(true);
    expect(out.pages).toBe(2);
    expect(out.refilled.map((r) => r.bullet)).toEqual([L("Third thing", 3)]);
    expect(out.trimmed.map((t) => t.bullet)).toEqual([L("Did another thing", 4)]);
    expect(linesOf(out.content)).toBe(40);
    expect(out.lastPageFill).toBe(1);
    // Greedy until one more overflows: no bullet still out would fit back.
    for (const t of out.trimmed) expect(linesOf(withBack(out, t.bullet))).toBeGreaterThan(40);
    expect(out.renders).toBeLessThanOrEqual(1 + 6 + 8);
  });

  it("the only carrier of a met must-have (RAG Chat App, vector databases) is never cut, even on a hard limit", async () => {
    const out = await fitToPages(content, { job, pages: 1, render, count, fill });
    expect(out.content.projects.map((p: any) => p.name)).toContain("RAG Chat App");
    expect(scoreMustHaves(job.mustHaves, out.content).met).toEqual(["Python", "vector databases"]);
    for (const t of out.trimmed) expect(linesOf(withBack(out, t.bullet))).toBeGreaterThan(20);
  });

  it("without a fill measurement it still tries the two strongest removed bullets", async () => {
    const out = await fitToPages(content, { job, pages: 2, render, count });
    expect(linesOf(out.content)).toBeLessThanOrEqual(40);
    expect(out.refilled.length).toBeGreaterThanOrEqual(1);
  });
});

// ---- 4. questions ---------------------------------------------------------------------------

describe("4. must-have questions", () => {
  const record = JSON.stringify(base);

  it("a vendor word alone does not hide a must-have (AWS SageMaker on a resume full of AWS)", () => {
    expect(record).toMatch(/AWS/);
    expect(looselyShown("AWS SageMaker", record)).toBe(false);
    expect(looselyShown("GCP Vertex AI", record)).toBe(false);
    expect(looselyShown("Azure ML", record)).toBe(false);
    // Still not asked: the record plainly shows these in other words.
    expect(looselyShown("RAG pipeline", record)).toBe(true);
    expect(looselyShown("AWS Lambda functions", record)).toBe(true);
  });

  it("every unmet Futran must-have is asked, SageMaker included", () => {
    const notOnBase = scoreMustHaves(FUTRAN_MUST_HAVES, base).missing;
    expect(notOnBase).toEqual(["TensorFlow", "PyTorch", "scikit-learn", "AWS SageMaker"]);
    const qs = mustHaveQuestions({ content: base, terms: notOnBase, resumeText: record });
    expect(qs.map((q) => q.question)).toEqual([
      "The posting requires TensorFlow. Have you used it, and where?",
      "The posting requires PyTorch. Have you used it, and where?",
      "The posting requires scikit-learn. Have you used it, and where?",
      "The posting requires AWS SageMaker. Have you used it, and where?",
    ]);
  });

  it("must-have questions take the slots first; number questions fill what is left of five", () => {
    const mh = mustHaveQuestions({ content: base, terms: ["TensorFlow", "PyTorch", "scikit-learn", "AWS SageMaker"], resumeText: record });
    const metric: BulletQuestion[] = [1, 2, 3].map((i) => ({ id: `m${i}`, section: "experience", index: 0, bullet: base.experience[0].details[i], question: `How many ${i}?` }));
    const merged = mergeQuestions(mh, metric);
    expect(merged).toHaveLength(5);
    expect(merged.slice(0, 4).every((q) => q.bullet.startsWith("#"))).toBe(true);
    expect(merged[4].id).toBe("m1");
    expect(mergeQuestions([], metric)).toHaveLength(3);
  });
});

// ---- 5. vector databases ----------------------------------------------------------------------

describe("5. vector databases", () => {
  it("is met by the skills line 'Pinecone, RAG / vector search'", () => {
    expect(findEvidence(["Data: PostgreSQL, DynamoDB, Pinecone, RAG / vector search"], "vector databases")).not.toBeNull();
    expect(scoreMustHaves(FUTRAN_MUST_HAVES, base).met).toContain("vector databases");
  });

  it.each([
    ["Pinecone"],
    ["pgvector on Postgres"],
    ["a FAISS index of the documents"],
    ["Weaviate"],
    ["ChromaDB"],
    ["Built a chat app that answers questions from vector-searched content"],
    ["stored embeddings in a vector store"],
  ])("is met by %s", (text) => {
    expect(findEvidence([text], "vector databases")).not.toBeNull();
    expect(findEvidence([text], "Vector DBs")).not.toBeNull();
  });

  it.each([["PostgreSQL, DynamoDB"], ["full-text search on Elasticsearch"], ["generated embeddings with OpenAI"], ["database design"]])("is not met by %s", (text) => {
    expect(findEvidence([text], "vector databases")).toBeNull();
  });

  it("'RAG pipeline' (Synchrony) is met by RAG, as 'MCP Integration' is by MCP; a vague core is not", () => {
    expect(findEvidence(["Data: PostgreSQL, DynamoDB, Pinecone, RAG / vector search"], "RAG pipeline")).not.toBeNull();
    expect(findEvidence(["pairing retrieval-augmented generation with custom connectors"], "RAG pipelines")).not.toBeNull();
    expect(findEvidence(["Built the data layer in Postgres"], "Data pipeline")).toBeNull();
    expect(findEvidence(["Shipped LLM pipelines"], "RAG pipeline")).toBeNull();
  });

  it("a '#' confirmation on the base counts (no question is asked for it)", () => {
    const noPinecone = structuredClone(base);
    noPinecone.skills.technical = noPinecone.skills.technical.map((s: string) => s.replace("Pinecone, RAG / vector search", "RAG"));
    noPinecone.projects = noPinecone.projects.filter((p: any) => !/RAG Chat/.test(p.name));
    expect(scoreMustHaves(["vector databases"], noPinecone).missing).toEqual(["vector databases"]);
    const answers = ["Used vector databases. Pinecone, for the Rate My Professor RAG app"];
    expect(scoreMustHaves(["vector databases"], { base: noPinecone, answers }).met).toEqual(["vector databases"]);
  });

  it("the fact guard lets the posting's wording into skills only when the resume shows it", () => {
    const out = structuredClone(base);
    out.skills.technical = [...out.skills.technical, "vector databases"];
    expect(checkNoInventedExperience(base, out).map((v) => v.value)).not.toContain("vector databases");
    const plain = { personalInfo: { firstName: "Sam" }, experience: [{ company: "Contoso", title: "Engineer", date: "2021", details: ["Built billing services in Node.js"] }], skills: { technical: ["Node.js"] } };
    const withVec = { ...structuredClone(plain), skills: { technical: ["Node.js", "vector databases"] } };
    expect(checkNoInventedExperience(plain, withVec).length).toBeGreaterThan(0);
  });
});
