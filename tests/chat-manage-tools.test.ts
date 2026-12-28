import { describe, expect, it } from "vitest";
import { RunContext } from "@openai/agents";
import { getFunctionName } from "convex/server";
import { managementTools } from "@/app/ai/tools/manage";
import { createGetUserJobsTool, createGetUserResumesTool } from "@/app/ai/tools/file";
import { traceSteps } from "@/lib/chat/toolTrace";

type Call = { kind: "query" | "mutation"; fn: string; args: Record<string, unknown> };

/** A Convex client that records every call and answers from `answers` by function name. */
function fakeConvex(answers: Record<string, unknown | ((args: any) => unknown)> = {}) {
  const calls: Call[] = [];
  const answer = (kind: Call["kind"]) => async (ref: unknown, args: Record<string, unknown> = {}) => {
    const fn = getFunctionName(ref as never);
    calls.push({ kind, fn, args });
    const a = answers[fn];
    if (a instanceof Error) throw a;
    return typeof a === "function" ? (a as (x: unknown) => unknown)(args) : a;
  };
  return { client: { query: answer("query"), mutation: answer("mutation") } as never, calls };
}

function toolNamed(client: never, name: string) {
  const t = managementTools(client).find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return t;
}

async function call(client: never, name: string, input: unknown) {
  const out = await toolNamed(client, name).invoke(new RunContext(), JSON.stringify(input));
  return (typeof out === "string" ? JSON.parse(out) : out) as Record<string, any>;
}

describe("chat management tools", () => {
  it("builds a strict schema the agent SDK accepts for every tool", () => {
    const tools = managementTools(fakeConvex().client);
    expect(tools.length).toBe(23);
    const names = new Set(tools.map((t) => t.name));
    expect(names.size).toBe(tools.length);
    for (const t of tools) {
      expect(t.type).toBe("function");
      expect((t as any).parameters?.type).toBe("object");
    }
  });

  it("moves a job to Applied and sends only the fields given", async () => {
    const { client, calls } = fakeConvex({
      "jobs:get": { _id: "j1", company: "Whoop", title: "Software Engineer I", status: "Applied", dateApplied: "2026-12-21" },
    });
    const out = await call(client, "updateJob", { jobId: "j1", status: "Applied", dateApplied: "2026-12-21", company: null, notes: null });
    expect(out.success).toBe(true);
    const update = calls.find((c) => c.fn === "jobs:update");
    expect(update?.args).toEqual({ id: "j1", status: "Applied", dateApplied: "2026-12-21" });
    expect(traceSteps([{ name: "updateJob", result: out }])[0].text).toBe("Updated job · Software Engineer I, Whoop · Applied");
  });

  it("accepts Follow Up when updating, filtering and adding jobs", async () => {
    const { client, calls } = fakeConvex({
      "jobs:get": { _id: "j1", company: "Whoop", title: "Engineer", status: "Follow Up" },
      "jobs:list": [{ _id: "j1", company: "Whoop", title: "Engineer", status: "Follow Up" }, { _id: "j2", company: "Acme", title: "Engineer", status: "Applied" }],
    });
    expect((await call(client, "updateJob", { jobId: "j1", status: "Follow Up" })).success).toBe(true);
    expect(calls.find((c) => c.fn === "jobs:update")?.args).toEqual({ id: "j1", status: "Follow Up" });
    const listed = await createGetUserJobsTool(client).invoke(new RunContext(), JSON.stringify({ status: "Follow Up" }));
    expect((typeof listed === "string" ? JSON.parse(listed) : listed).jobs.map((j: any) => j.id)).toEqual(["j1"]);
  });

  it("refuses an update with nothing to change", async () => {
    const { client, calls } = fakeConvex();
    const out = await call(client, "updateJob", { jobId: "j1" });
    expect(out.success).toBe(false);
    expect(calls).toEqual([]);
  });

  it("deletes a job only after finding it, and says which one", async () => {
    const { client, calls } = fakeConvex({ "jobs:get": { _id: "j1", company: "Mastra", title: "Customer Engineer" } });
    const out = await call(client, "deleteJob", { jobId: "j1" });
    expect(out.message).toBe("Deleted Customer Engineer at Mastra from My Jobs.");
    expect(calls.map((c) => c.fn)).toEqual(["jobs:get", "jobs:remove"]);

    const missing = fakeConvex({ "jobs:get": null });
    const none = await call(missing.client, "deleteJob", { jobId: "nope" });
    expect(none.success).toBe(false);
    expect(missing.calls.map((c) => c.fn)).toEqual(["jobs:get"]);
  });

  it("turns a Convex ownership error into a plain failure", async () => {
    const { client } = fakeConvex({ "jobs:update": new Error("[CONVEX M(jobs:update)] Uncaught Error: Not authorized") });
    const out = await call(client, "updateJob", { jobId: "someone-else", status: "Rejected" });
    expect(out.success).toBe(false);
    expect(out.message).toMatch(/not found in this account/);
  });

  it("renames resumes and cover letters through their own mutations", async () => {
    const { client, calls } = fakeConvex();
    await call(client, "renameDocument", { kind: "resume", id: "r1", name: "Itwela Ibomu - Whoop", label: null });
    await call(client, "renameDocument", { kind: "cover-letter", id: "c1", name: "Whoop letter", label: null });
    expect(calls).toEqual([
      { kind: "mutation", fn: "documents:updateResumeFileMetadata", args: { resumeId: "r1", name: "Itwela Ibomu - Whoop" } },
      { kind: "mutation", fn: "documents:updateCoverLetterMetadata", args: { coverLetterId: "c1", name: "Whoop letter" } },
    ]);
  });

  it("moves documents with the type names the folder mutation expects", async () => {
    const { client, calls } = fakeConvex();
    await call(client, "moveDocumentsToFolder", { items: [{ id: "r1", kind: "resume" }, { id: "c1", kind: "cover-letter" }], folderId: null });
    expect(calls[0]).toEqual({
      kind: "mutation",
      fn: "documentFolders:moveDocuments",
      args: { items: [{ id: "r1", type: "resume" }, { id: "c1", type: "cover-letter" }], folderId: null },
    });
  });

  it("keeps a link's saved title and type when only the notes change", async () => {
    const { client, calls } = fakeConvex({
      "resources:list": [{ _id: "l1", type: "job-board", title: "Wellfound", url: "https://wellfound.com", tags: ["startups"] }],
    });
    const out = await call(client, "updateResource", { resourceId: "l1", notes: "Check weekly", title: null, url: null, description: null, tags: null, category: null, type: null });
    expect(out.success).toBe(true);
    expect(calls.find((c) => c.fn === "resources:update")?.args).toEqual({
      id: "l1", type: "job-board", title: "Wellfound", url: "https://wellfound.com", notes: "Check weekly", tags: ["startups"],
    });
  });

  it("creates an interview prep without empty fields", async () => {
    const { client, calls } = fakeConvex({ "interviewPreps:create": "p1" });
    const out = await call(client, "createInterviewPrep", { company: "Whoop", role: "Software Engineer I", interviewDate: "2026-12-23", jobId: null, meetingLink: null });
    expect(out.prepId).toBe("p1");
    expect(calls[0].args).toEqual({ company: "Whoop", role: "Software Engineer I", interviewDate: "2026-12-23" });
  });
});

describe("getUserJobs", () => {
  it("returns compact rows, most recently added first, filtered by status", async () => {
    const jobs = [
      { _id: "a", company: "US Foods", title: "Repack Clerk", status: "Applied", createdAt: Date.parse("2026-10-04"), updatedAt: Date.parse("2026-12-15"), description: "long text" },
      { _id: "b", company: "Nucor", title: "AI Solutions Engineer", status: "Applied", createdAt: Date.parse("2026-11-20"), updatedAt: Date.parse("2026-11-20") },
      { _id: "c", company: "Acme", title: "Engineer", status: "Interested", createdAt: Date.parse("2026-12-01"), updatedAt: Date.parse("2026-12-01") },
    ];
    const { client } = fakeConvex({ "jobs:list": jobs });
    const t = createGetUserJobsTool(client);
    const raw = await t.invoke(new RunContext(), JSON.stringify({ status: "Applied" }));
    const out = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, any>;
    expect(out.count).toBe(2);
    expect(out.jobs.map((j: any) => j.company)).toEqual(["Nucor", "US Foods"]);
    expect(out.jobs[0]).toMatchObject({ id: "b", added: "2026-11-20", status: "Applied" });
    expect(out.jobs[0]).not.toHaveProperty("description");
    expect(traceSteps([{ name: "getUserJobs", result: out }])[0].text).toBe("Read My Jobs · 2 jobs");
  });
  it("lists resumes as rows without their content, so a big library fits in one turn", async () => {
    const big = { experience: [{ bullets: ["x".repeat(20000)] }] };
    const { client } = fakeConvex({
      "documents:listResumes": Array.from({ length: 60 }, (_, i) => ({
        _id: `r${i}`, name: `Resume ${i}`, template: "jake", content: big,
        tailoring: { marks: ["y".repeat(5000)] }, createdAt: Date.UTC(2026, 11, 1), updatedAt: Date.UTC(2026, 11, 20),
      })),
    });
    const t = createGetUserResumesTool(client);
    const raw = await t.invoke(new RunContext(), "{}");
    const out = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, any>;
    expect(out.count).toBe(60);
    expect(out.resumes[0]).toMatchObject({ id: "r0", name: "Resume 0", template: "jake", updated: "2026-12-20" });
    expect(out.resumes[0]).not.toHaveProperty("content");
    expect(out.resumes[0]).not.toHaveProperty("tailoring");
    expect(JSON.stringify(out).length).toBeLessThan(20000);
    expect(traceSteps([{ name: "getUserResumes", result: out }])[0].text).toBe("Read My Documents · 60 resumes");
  });
});
