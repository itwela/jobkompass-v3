import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getFunctionName } from "convex/server";

const { calls, handlers, setAuth, clearAuth, convexAuthNextjsToken } = vi.hoisted(() => ({
  calls: [] as { fn: string; args: Record<string, unknown> }[],
  handlers: {} as Record<string, (args: Record<string, unknown>) => unknown>,
  setAuth: vi.fn(),
  clearAuth: vi.fn(),
  convexAuthNextjsToken: vi.fn(),
}));

vi.mock("convex/browser", () => ({
  ConvexHttpClient: class ConvexHttpClient {
    setAuth = setAuth;
    clearAuth = clearAuth;
    async mutation(ref: unknown, args: Record<string, unknown>) {
      const fn = getFunctionName(ref as never);
      calls.push({ fn, args });
      const handler = handlers[fn];
      if (!handler) throw new Error(`Could not find public function for '${fn}'`);
      return handler(args);
    }
  },
}));

vi.mock("@convex-dev/auth/nextjs/server", () => ({
  convexAuthNextjsToken: () => convexAuthNextjsToken(),
}));

import { admitFreeResume, alreadyQueuedMessage, responseForAdmission } from "./freeResumeQueue";

const TICKET = "ab".repeat(16);
const NOW = 1_800_000_000_000;

function request(ip = "203.0.113.10") {
  return new NextRequest("http://localhost/api/free-resume/generate", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
  });
}

beforeEach(() => {
  // The guard and the queue only call Convex with the server secret.
  process.env.RESUME_EXPORT_SECRET = "test-export-secret";
  calls.length = 0;
  for (const k of Object.keys(handlers)) delete handlers[k];
  setAuth.mockReset();
  clearAuth.mockReset();
  convexAuthNextjsToken.mockReset();
  convexAuthNextjsToken.mockResolvedValue(null);
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://placeholder.convex.cloud";
  delete process.env.CONVEX_URL;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("responseForAdmission", () => {
  it("lets an allowed or claimed request run", () => {
    expect(responseForAdmission({ outcome: "allowed" })).toBeNull();
    expect(responseForAdmission({ outcome: "allowed", claimed: true })).toBeNull();
  });

  it("answers a place in line with 202, the ticket and the wait", async () => {
    const res = responseForAdmission(
      { outcome: "queued", ticket: TICKET, readyAt: NOW + 480_000, expiresAt: NOW + 7_200_000 },
      NOW,
    );
    expect(res?.status).toBe(202);
    expect(res?.headers.get("Cache-Control")).toBe("no-store");
    expect(res?.headers.get("Retry-After")).toBe("480");
    expect(await res?.json()).toEqual({
      queued: true,
      ticket: TICKET,
      readyAt: NOW + 480_000,
      expiresAt: NOW + 7_200_000,
      waitMs: 480_000,
    });
  });

  it("refuses a second place in line with a friendly 429 and no ticket", async () => {
    const res = responseForAdmission({ outcome: "alreadyQueued", readyAt: NOW + 7 * 60_000 + 1 }, NOW);
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Retry-After")).toBe("421");
    const body = await res?.json();
    expect(body).toMatchObject({ alreadyQueued: true, readyAt: NOW + 7 * 60_000 + 1 });
    expect(body.error).toBe("You already have a resume in line. It starts in about 8 min.");
    expect(body.ticket).toBeUndefined();
  });

  it("answers a used ticket with 409", async () => {
    const res = responseForAdmission({ outcome: "ticketUsed" }, NOW);
    expect(res?.status).toBe(409);
    expect(await res?.json()).toMatchObject({ ticketUsed: true });
  });

  it("keeps the plain 429 when the line is not offered", async () => {
    const res = responseForAdmission({ outcome: "limited", retryAfter: 125_000 }, NOW);
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Retry-After")).toBe("125");
    expect((await res?.json()).error).toBe("Too many requests. Please try again later.");
  });

  it("words the wait in minutes", () => {
    expect(alreadyQueuedMessage(30_000)).toBe("You already have a resume in line. It starts in under a minute.");
    expect(alreadyQueuedMessage(61_000)).toBe("You already have a resume in line. It starts in about 2 min.");
  });
});

describe("admitFreeResume", () => {
  it("sends the hashed IP and a valid ticket to freeResumeQueue.admit", async () => {
    handlers["freeResumeQueue:admit"] = () => ({ outcome: "allowed", claimed: true });
    const res = await admitFreeResume(request(), { acceptsQueue: true, ticket: TICKET });
    expect(res).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe("freeResumeQueue:admit");
    expect(calls[0].args.ticket).toBe(TICKET);
    expect(calls[0].args.anonymousKey).toMatch(/^ip:[a-f0-9]{32}$/);
    expect(JSON.stringify(calls[0].args)).not.toContain("203.0.113.10");
  });

  it("drops a ticket that is not one of ours", async () => {
    handlers["freeResumeQueue:admit"] = () => ({ outcome: "allowed" });
    await admitFreeResume(request(), { acceptsQueue: true, ticket: "../../etc" });
    expect(calls[0].args).not.toHaveProperty("ticket");
  });

  it("returns the 202 when the request joins the line", async () => {
    handlers["freeResumeQueue:admit"] = () => ({
      outcome: "queued",
      ticket: TICKET,
      readyAt: Date.now() + 300_000,
      expiresAt: Date.now() + 7_200_000,
    });
    const res = await admitFreeResume(request(), { acceptsQueue: true });
    expect(res?.status).toBe(202);
    const body = await res?.json();
    expect(body.queued).toBe(true);
    expect(body.ticket).toBe(TICKET);
  });

  it("uses the plain limit, not the line, when the page did not ask for it", async () => {
    handlers["rateLimits:consume"] = () => ({ ok: false, retryAfter: 60_000 });
    const res = await admitFreeResume(request(), { acceptsQueue: undefined });
    expect(res?.status).toBe(429);
    expect(calls.map((c) => c.fn)).toEqual(["rateLimits:consume"]);
    expect(calls[0].args.bucket).toBe("freeResume");
  });

  it("falls back to today's 429 when the queue function is not deployed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    handlers["rateLimits:consume"] = () => ({ ok: false, retryAfter: 480_000 });
    const res = await admitFreeResume(request("198.51.100.7"), { acceptsQueue: true, ticket: TICKET });
    expect(calls.map((c) => c.fn)).toEqual(["freeResumeQueue:admit", "rateLimits:consume"]);
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Retry-After")).toBe("480");
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("using the plain limit");
    expect(logged).not.toContain("198.51.100.7");
    expect(logged).not.toContain(TICKET);
  });

  it("still fails open when neither function is deployed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await admitFreeResume(request(), { acceptsQueue: true });
    expect(calls.map((c) => c.fn)).toEqual(["freeResumeQueue:admit", "rateLimits:consume"]);
    expect(res).toBeNull();
  });

  it("falls back when the queue answers with something unexpected", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    handlers["freeResumeQueue:admit"] = () => ({ ok: true });
    handlers["rateLimits:consume"] = () => ({ ok: true, retryAfter: 0 });
    expect(await admitFreeResume(request(), { acceptsQueue: true })).toBeNull();
    expect(calls.map((c) => c.fn)).toEqual(["freeResumeQueue:admit", "rateLimits:consume"]);
  });

  it("allows the request without Convex configured, as before", async () => {
    delete process.env.NEXT_PUBLIC_CONVEX_URL;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await admitFreeResume(request(), { acceptsQueue: true })).toBeNull();
    expect(calls).toEqual([]);
  });
});
