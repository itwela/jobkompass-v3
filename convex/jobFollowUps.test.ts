import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@convex-dev/auth/server", () => ({ getAuthUserId: async () => session.userId }));
vi.mock("./_generated/api", () => {
  const ref = (path: string): any => new Proxy({}, { get: (_t, k) => (k === "path" ? path : ref(path ? `${path}.${String(k)}` : String(k))) });
  return { internal: ref(""), api: ref(""), components: ref("") };
});

const { listForJob } = await import("./jobFollowUps");
const { remove } = await import("./jobs");
const fns = await import("./agent/fns");
const { agentRoutes } = await import("./agent/routes");
const { agentErrorData } = await import("./agent/auth");
const { registerAgentRoutes } = await import("./agent/dispatch");
const { MAX_FOLLOW_UPS_PER_JOB } = await import("./jobFollowUpLog");

/** Runs a Convex function's handler against the in-memory db below. */
const run = (fn: unknown, ctx: unknown, args: Record<string, unknown>): Promise<any> => (fn as any)._handler(ctx, args);

function fakeCtx() {
  const rows = new Map<string, any>();
  let n = 0;
  const copy = (r: any) => (r ? { ...r } : null);
  const db = {
    get: async (id: string) => copy(rows.get(id)),
    insert: async (table: string, doc: object) => {
      const _id = `${table}:${++n}`;
      rows.set(_id, { _id, _creationTime: n, ...doc });
      return _id;
    },
    delete: async (id: string) => void rows.delete(id),
    query: (table: string) => {
      const conds: ((r: any) => boolean)[] = [];
      const q = { eq: (f: string, v: unknown) => (conds.push((r) => r[f] === v), q) };
      const chain: any = {
        withIndex: (_i: string, fn: (x: typeof q) => unknown) => (fn(q), chain),
        take: async (k: number) => [...rows.values()].filter((r) => r._id.startsWith(`${table}:`) && conds.every((c) => c(r))).slice(0, k).map(copy),
      };
      return chain;
    },
  };
  return { ctx: { db }, db, rows };
}

const entry = (jobId: string, extra: Record<string, unknown> = {}) => ({ userId: "ada", jobId, channel: "email", recipient: "jane@acme.com", followUpNumber: 1, summary: "Checked in", ...extra });
const errorOf = async (p: Promise<unknown>) => agentErrorData(await p.then(() => null, (e) => e));

describe("follow-up log", () => {
  let s: ReturnType<typeof fakeCtx>;
  let ada: string, adaOther: string, bob: string;
  const logs = () => [...s.rows.values()].filter((r) => r._id.startsWith("jobFollowUps:"));

  beforeEach(async () => {
    s = fakeCtx();
    session.userId = null;
    s.rows.set("user-ada", { _id: "user-ada", convex_user_id: "ada" });
    s.rows.set("user-bob", { _id: "user-bob", convex_user_id: "bob" });
    ada = await s.db.insert("jobs", { userId: "ada", title: "Engineer", status: "Applied", updatedAt: 5 });
    adaOther = await s.db.insert("jobs", { userId: "ada", title: "Designer", status: "Applied", updatedAt: 5 });
    bob = await s.db.insert("jobs", { userId: "bob", title: "Analyst", status: "Applied", updatedAt: 5 });
  });

  it("logs an entry, names the agent, and leaves the job alone", async () => {
    const before = { ...s.rows.get(ada) };
    const identity = { agentName: "Summit", agentId: "unknown", model: "unknown", provider: "unknown" };
    const out = await run(fns.jobsFollowUpsAdd, s.ctx, entry(ada, { identity, sentAt: "2026-12-14T17:00:00Z", totalFollowUps: 2 }));
    expect(out).toMatchObject({ jobId: ada, channel: "email", followUpNumber: 1, totalFollowUps: 2, sentAt: Date.UTC(2026, 11, 14, 17), loggedBy: "Summit" });
    expect(out).not.toHaveProperty("userId");
    expect(logs()).toHaveLength(1);
    expect(logs()[0].userId).toBe("ada");
    expect(s.rows.get(ada)).toEqual(before);
  });

  it("does not name an unknown agent", async () => {
    const identity = { agentName: "unknown", agentId: "unknown", model: "unknown", provider: "unknown" };
    expect(await run(fns.jobsFollowUpsAdd, s.ctx, entry(ada, { identity }))).not.toHaveProperty("loggedBy");
  });

  it("returns a job's log oldest first, from the list route and inside the job", async () => {
    await run(fns.jobsFollowUpsAdd, s.ctx, entry(ada, { followUpNumber: 2, sentAt: "2026-12-21" }));
    await run(fns.jobsFollowUpsAdd, s.ctx, entry(ada, { followUpNumber: 1, sentAt: "2026-12-14" }));
    await run(fns.jobsFollowUpsAdd, s.ctx, entry(adaOther));
    const list = await run(fns.jobsFollowUpsList, s.ctx, { userId: "ada", jobId: ada });
    expect(list.map((f: any) => f.followUpNumber)).toEqual([1, 2]);
    const job = await run(fns.jobsGetWithFollowUps, s.ctx, { userId: "ada", id: ada });
    expect(job).toMatchObject({ _id: ada, title: "Engineer", status: "Applied" });
    expect(job.followUps).toEqual(list);
    expect(await run(fns.jobsGet, s.ctx, { userId: "ada", id: ada })).not.toHaveProperty("followUps");
  });

  it("refuses another person's job for every read and write", async () => {
    await run(fns.jobsFollowUpsAdd, s.ctx, entry(bob, { userId: "bob" }));
    await expect(run(fns.jobsFollowUpsAdd, s.ctx, entry(bob))).rejects.toThrow("Job not found");
    await expect(run(fns.jobsFollowUpsList, s.ctx, { userId: "ada", jobId: bob })).rejects.toThrow("Job not found");
    await expect(run(fns.jobsGetWithFollowUps, s.ctx, { userId: "ada", id: bob })).rejects.toThrow("Job not found");
    expect(logs()).toHaveLength(1);
    session.userId = "user-ada";
    expect(await run(listForJob, s.ctx, { jobId: bob })).toEqual([]);
    session.userId = null;
    expect(await run(listForJob, s.ctx, { jobId: bob })).toEqual([]);
    session.userId = "user-bob";
    expect(await run(listForJob, s.ctx, { jobId: bob })).toHaveLength(1);
  });

  it("answers bad input with a 400 and a full log with a 409", async () => {
    expect(await errorOf(run(fns.jobsFollowUpsAdd, s.ctx, entry(ada, { followUpNumber: 0 })))).toMatchObject({ status: 400, code: "invalid_param", message: "'followUpNumber' must be a whole number, 1 or higher" });
    for (let i = 0; i < MAX_FOLLOW_UPS_PER_JOB; i++) await s.db.insert("jobFollowUps", entry(ada, { sentAt: i }));
    expect(await errorOf(run(fns.jobsFollowUpsAdd, s.ctx, entry(ada)))).toMatchObject({ status: 409, code: "limit_reached" });
  });

  it("deleting a job deletes its log and no other, from the app and the agent API", async () => {
    for (const id of [ada, ada, adaOther]) await run(fns.jobsFollowUpsAdd, s.ctx, entry(id));
    await run(fns.jobsFollowUpsAdd, s.ctx, entry(bob, { userId: "bob" }));
    await run(fns.jobsRemove, s.ctx, { userId: "ada", id: ada });
    expect(logs().map((r) => r.jobId)).toEqual([adaOther, bob]);
    session.userId = "user-ada";
    await expect(run(remove, s.ctx, { id: bob })).rejects.toThrow("Not authorized");
    await run(remove, s.ctx, { id: adaOther });
    expect(logs().map((r) => r.jobId)).toEqual([bob]);
  });
});

describe("over HTTP, through the real dispatcher", () => {
  async function setup() {
    const s = fakeCtx();
    const job = await s.db.insert("jobs", { userId: "ada", title: "Engineer", status: "Applied", updatedAt: 5 });
    const handlers = new Map<string, any>();
    registerAgentRoutes({ route: (r: any) => handlers.set(`${r.method} ${r.path}`, r.handler) } as never);
    const activity: any[] = [];
    const call = async (ref: any, args: any) => {
      const name = String(ref.path);
      if (name === "agent.keys.lookupByHash") return { userId: "ada", keyId: "key1", keyName: "laptop", identity: { agentName: "Summit" } };
      if (name === "agent.fns.agentPlanRank") return 99;
      if (name === "agent.fns.activityRecord") return void activity.push(args.row);
      if (name.startsWith("agent.fns.")) return await run((fns as any)[name.slice("agent.fns.".length)], s.ctx, args);
      return null;
    };
    const ctx = { runQuery: call, runMutation: call };
    const send = async (method: string, path: string, body?: unknown) => {
      const handler = handlers.get(`${method} ${path.split("?")[0]}`);
      const res: Response = await handler._handler(ctx, new Request(`https://x.test${path}`, { method, headers: { Authorization: "Bearer k" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
      return { status: res.status, ...(await res.json()) };
    };
    return { job, send, activity };
  }
  const good = { channel: "email", recipient: "jane@acme.com", followUpNumber: 1, summary: "Checked in", body: "Hi Jane, private words" };

  it("logs with a body, lists it back, and keeps the message out of the activity log", async () => {
    const { job, send, activity } = await setup();
    const sentAt = Date.UTC(2026, 11, 14, 17);
    const added = await send("POST", "/agent/jobs/followups", { ...good, jobId: job, followUpNumber: "1", sentAt });
    expect(added).toMatchObject({ status: 200, ok: true, data: { jobId: job, followUpNumber: 1, sentAt, body: good.body, loggedBy: "Summit" } });
    expect((await send("GET", `/agent/jobs/followups?jobId=${encodeURIComponent(job)}`)).data).toEqual([added.data]);
    expect((await send("GET", `/agent/jobs/get?id=${encodeURIComponent(job)}`)).data).toMatchObject({ title: "Engineer", followUps: [added.data] });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ actionType: "jobs.followups", target: job, status: "success", agentName: "Summit" });
    expect(JSON.stringify(activity)).not.toContain("private words");
  });

  it("answers bad requests clearly", async () => {
    const { job, send } = await setup();
    const post = (body: object) => send("POST", "/agent/jobs/followups", body);
    expect(await post({ ...good, jobId: job, channel: "sms" })).toMatchObject({ status: 400, error: { code: "invalid_param", message: "Param 'channel' must be one of: email, linkedin" } });
    expect(await post({ ...good, jobId: job, note: "x" })).toMatchObject({ status: 400, error: { code: "unknown_param" } });
    expect(await post({ ...good, jobId: job, summary: "" })).toMatchObject({ status: 400, error: { code: "missing_param" } });
    expect(await post({ ...good, jobId: job, followUpNumber: 1.5 })).toMatchObject({ status: 400, error: { message: "'followUpNumber' must be a whole number, 1 or higher" } });
    expect(await post({ ...good, jobId: "jobs:nope" })).toMatchObject({ status: 404, error: { code: "not_found" } });
  });
});

describe("agent routes", () => {
  const route = (method: string, path: string) => agentRoutes.find((r) => r.method === method && r.path === path)!;

  it("the follow-up route takes a body and declares every param", () => {
    const post = route("POST", "/agent/jobs/followups");
    expect(post.rejectSecretFields).toBeUndefined();
    expect(post.params.map((p) => p.name)).toEqual(["jobId", "channel", "recipient", "followUpNumber", "totalFollowUps", "sentAt", "subject", "summary", "body"]);
    expect(post.params.filter((p) => p.required).map((p) => p.name)).toEqual(["jobId", "channel", "recipient", "followUpNumber", "summary"]);
    expect(post.params.find((p) => p.name === "channel")!.enum).toEqual(["email", "linkedin"]);
    expect(route("GET", "/agent/jobs/followups").params.map((p) => p.name)).toEqual(["jobId"]);
  });

  it("names Follow Up in the status docs without closing the list", () => {
    for (const [method, path] of [["GET", "/agent/jobs"], ["POST", "/agent/jobs"], ["PATCH", "/agent/jobs"]]) {
      const status = route(method, path).params.find((p) => p.name === "status")!;
      expect(status.description).toContain("Follow Up");
      expect(status.enum).toBeUndefined();
    }
  });
});
