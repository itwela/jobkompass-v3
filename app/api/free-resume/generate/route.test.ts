import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getFunctionName } from "convex/server";

const { calls, answers, extractResumeContent } = vi.hoisted(() => ({
  calls: [] as string[],
  answers: {} as Record<string, unknown>,
  extractResumeContent: vi.fn(),
}));

vi.mock("convex/browser", () => ({
  ConvexHttpClient: class ConvexHttpClient {
    setAuth() {}
    clearAuth() {}
    async query(ref: unknown) {
      const fn = getFunctionName(ref as never);
      calls.push(fn);
      return answers[fn];
    }
    async mutation(ref: unknown, args: Record<string, unknown>) {
      const fn = getFunctionName(ref as never);
      calls.push(fn);
      if (!(fn in answers)) throw new Error(`Could not find public function for '${fn}'`);
      return typeof answers[fn] === "function" ? (answers[fn] as (a: unknown) => unknown)(args) : answers[fn];
    }
  },
}));

vi.mock("@convex-dev/auth/nextjs/server", () => ({ convexAuthNextjsToken: async () => null }));
vi.mock("@/lib/resume/extractFromPdf", () => ({ extractResumeContent }));

import { POST } from "./route";

const TICKET = "cd".repeat(16);

function post(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/free-resume/generate", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
    body: JSON.stringify(body),
  });
}

const valid = { email: "ada@example.com", templateId: "jake", resumeText: "Ada Lovelace\nEngineer" };

beforeEach(() => {
  // The guard and the queue only call Convex with the server secret.
  process.env.RESUME_EXPORT_SECRET = "test-export-secret";
  calls.length = 0;
  for (const k of Object.keys(answers)) delete answers[k];
  extractResumeContent.mockReset();
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://placeholder.convex.cloud";
  answers["emailList:checkEmail"] = { found: true };
  answers["freeResumeStats:checkFreeResumeLimit"] = { canGenerate: true, isPlusOrPro: false, count: 0, limit: 2 };
});

describe("POST /api/free-resume/generate and the line", () => {
  it("returns 202 with a ticket and does not run the model when the request joins the line", async () => {
    const readyAt = Date.now() + 8 * 60_000;
    answers["freeResumeQueue:admit"] = { outcome: "queued", ticket: TICKET, readyAt, expiresAt: readyAt + 3_600_000 };
    const res = await POST(post({ ...valid, acceptsQueue: true }));
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toMatchObject({ queued: true, ticket: TICKET, readyAt });
    expect(body.waitMs).toBeGreaterThan(7 * 60_000);
    // The resume, PDF and email are never sent to the queue.
    expect(JSON.stringify(body)).not.toContain("ada@example.com");
    expect(extractResumeContent).not.toHaveBeenCalled();
  });

  it("passes the ticket back so a ready spot can be claimed", async () => {
    let seen: Record<string, unknown> = {};
    answers["freeResumeQueue:admit"] = (args: Record<string, unknown>) => {
      seen = args;
      return { outcome: "allowed", claimed: true };
    };
    extractResumeContent.mockRejectedValue(new Error("model down"));
    const res = await POST(post({ ...valid, acceptsQueue: true, queueTicket: TICKET }));
    expect(seen.ticket).toBe(TICKET);
    expect(seen).not.toHaveProperty("email");
    // Past the limit: it went on to the model (mocked to fail here).
    expect(extractResumeContent).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(502);
  });

  it("checks the email and the 2-per-email limit before it spends a slot or joins the line", async () => {
    answers["freeResumeStats:checkFreeResumeLimit"] = { canGenerate: false, count: 2, limit: 2 };
    answers["freeResumeQueue:admit"] = { outcome: "queued", ticket: TICKET, readyAt: Date.now(), expiresAt: Date.now() };
    const res = await POST(post({ ...valid, acceptsQueue: true }));
    expect(res.status).toBe(403);
    expect(calls).not.toContain("freeResumeQueue:admit");
    expect(calls).not.toContain("rateLimits:consume");
  });

  it("rejects a bad request before the limit", async () => {
    const res = await POST(post({ ...valid, templateId: "not-a-template", acceptsQueue: true }));
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("keeps today's 429 for callers that do not accept the line", async () => {
    answers["rateLimits:consume"] = { ok: false, retryAfter: 300_000 };
    const res = await POST(post(valid));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("300");
    expect(calls).toContain("rateLimits:consume");
    expect(calls).not.toContain("freeResumeQueue:admit");
  });
});
