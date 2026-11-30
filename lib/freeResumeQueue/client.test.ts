import { describe, expect, it } from "vitest";
import {
  clockSkew,
  isPendingStale,
  lineProgress,
  parsePending,
  queueAction,
  readGenerateResponse,
  toLocalTime,
  type PendingQueue,
} from "./client";
import { formatCountdown, waitPhrase } from "./format";

const TICKET = "ab".repeat(16);

function res(status: number, headers: Record<string, string> = {}) {
  return { status, statusText: "", headers: { get: (n: string) => headers[n] ?? null } };
}

describe("formatCountdown", () => {
  it("shows mm:ss and rounds up so 00:00 means it is time", () => {
    expect(formatCountdown(7 * 60_000 + 42_000)).toBe("07:42");
    expect(formatCountdown(7 * 60_000 + 41_001)).toBe("07:42");
    expect(formatCountdown(999)).toBe("00:01");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-5_000)).toBe("00:00");
    expect(formatCountdown(Number.NaN)).toBe("00:00");
  });

  it("adds hours from an hour up", () => {
    expect(formatCountdown(59 * 60_000 + 59_000)).toBe("59:59");
    expect(formatCountdown(60 * 60_000)).toBe("1:00:00");
  });
});

describe("waitPhrase", () => {
  it("says about N min, rounded up", () => {
    expect(waitPhrase(7 * 60_000 + 42_000)).toBe("about 8 min");
    expect(waitPhrase(8 * 60_000)).toBe("about 8 min");
    expect(waitPhrase(60_000)).toBe("about 1 min");
  });

  it("handles the last minute and the end", () => {
    expect(waitPhrase(59_000)).toBe("under a minute");
    expect(waitPhrase(0)).toBe("a moment");
    expect(waitPhrase(-1)).toBe("a moment");
  });
});

describe("readGenerateResponse", () => {
  it("reads a place in line", () => {
    const out = readGenerateResponse(res(202), {
      queued: true,
      ticket: TICKET,
      readyAt: 1_000_000,
      expiresAt: 2_000_000,
      waitMs: 480_000,
    });
    expect(out).toEqual({ kind: "queued", ticket: TICKET, readyAt: 1_000_000, expiresAt: 2_000_000, waitMs: 480_000 });
  });

  it("does not treat a 202 without a valid ticket as a place in line", () => {
    expect(readGenerateResponse(res(202), { queued: true, ticket: "x", readyAt: 1 }).kind).toBe("error");
  });

  it("reads 'already in line' as its own case, not a rate-limit error", () => {
    const out = readGenerateResponse(res(429, { "Retry-After": "420" }), {
      error: "You already have a resume in line. It starts in about 7 min.",
      alreadyQueued: true,
      readyAt: 5,
      waitMs: 420_000,
    });
    expect(out).toEqual({
      kind: "alreadyQueued",
      readyAt: 5,
      waitMs: 420_000,
      message: "You already have a resume in line. It starts in about 7 min.",
    });
  });

  it("keeps the plain 429 message when the line is not available", () => {
    const out = readGenerateResponse(res(429, { "Retry-After": "125" }), { error: "Too many requests." });
    expect(out).toEqual({
      kind: "rateLimited",
      message: "Too many AI requests right now. Please try again in about 3 minutes.",
    });
  });

  it("reads a used ticket", () => {
    expect(readGenerateResponse(res(409), { error: "This resume already ran in another tab.", ticketUsed: true })).toEqual({
      kind: "ticketUsed",
      message: "This resume already ran in another tab.",
    });
  });

  it("reads the PDF", () => {
    expect(readGenerateResponse(res(200), { success: true, pdfBase64: "JVBERi0" })).toEqual({ kind: "pdf", pdfBase64: "JVBERi0" });
    expect(readGenerateResponse(res(200), { success: true }).kind).toBe("error");
  });

  it("keeps the existing 403 and error handling", () => {
    expect(readGenerateResponse(res(403), { error: "used", limitReached: true }).kind).toBe("limitReached");
    expect(readGenerateResponse(res(403), { error: "Email not found" })).toMatchObject({
      kind: "emailRejected",
      message: "Email not found",
    });
    expect(readGenerateResponse({ ...res(502), statusText: "Bad Gateway" }, { error: "AI extraction failed." })).toEqual({
      kind: "error",
      message: "AI extraction failed.",
      details: "Status: 502 Bad Gateway",
    });
  });
});

describe("clock helpers", () => {
  it("turns server readyAt into this browser's time through the skew", () => {
    // Server clock runs 3 s ahead of the browser.
    const clientNow = 1_000_000;
    const skew = clockSkew(clientNow + 3_000 + 480_000, 480_000, clientNow);
    expect(skew).toBe(3_000);
    expect(toLocalTime(clientNow + 3_000 + 480_000, skew)).toBe(clientNow + 480_000);
  });

  it("measures progress through the wait", () => {
    expect(lineProgress(0, 1000, 0)).toBe(0);
    expect(lineProgress(0, 1000, 250)).toBe(0.25);
    expect(lineProgress(0, 1000, 5000)).toBe(1);
    expect(lineProgress(0, 1000, -5)).toBe(0);
    expect(lineProgress(1000, 1000, 1000)).toBe(1);
  });
});

describe("queueAction", () => {
  it("waits while loading or waiting", () => {
    expect(queueAction(undefined, false)).toBeNull();
    expect(queueAction({ status: "waiting", readyAt: 10, expiresAt: 20 }, false)).toEqual({
      type: "wait",
      readyAt: 10,
      expiresAt: 20,
    });
  });

  it("claims once when ready", () => {
    expect(queueAction({ status: "ready", readyAt: 10, expiresAt: 20 }, false)).toEqual({ type: "claim" });
    expect(queueAction({ status: "ready", readyAt: 10, expiresAt: 20 }, true)).toEqual({ type: "claiming" });
  });

  it("tells this tab's claim from another tab's", () => {
    expect(queueAction({ status: "claimed", readyAt: 10, expiresAt: 20 }, true)).toEqual({ type: "claiming" });
    expect(queueAction({ status: "claimed", readyAt: 10, expiresAt: 20 }, false)).toEqual({ type: "usedElsewhere" });
  });

  it("stops when the spot is gone", () => {
    expect(queueAction(null, false)).toEqual({ type: "expired" });
    expect(queueAction({ status: "expired", readyAt: 10, expiresAt: 20 }, false)).toEqual({ type: "expired" });
    expect(queueAction({ status: "cancelled", readyAt: 10, expiresAt: 20 }, false)).toEqual({ type: "cancelled" });
  });
});

describe("stored place in line", () => {
  const pending: PendingQueue = {
    v: 1,
    ticket: TICKET,
    readyAt: 1_000_000,
    expiresAt: 2_000_000,
    skewMs: 0,
    joinedAt: 500_000,
    payload: { email: "ada@example.com", templateId: "jake", resumeText: "Ada" },
    savedAt: 500_000,
  };

  it("accepts a well-formed record", () => {
    expect(parsePending(pending)).toBe(pending);
    expect(parsePending({ ...pending, payload: { email: "a@b.co", templateId: "jake", resumePdf: "data:application/pdf;base64,AA" } })).not.toBeNull();
  });

  it("rejects anything malformed", () => {
    expect(parsePending(null)).toBeNull();
    expect(parsePending("x")).toBeNull();
    expect(parsePending({ ...pending, v: 2 })).toBeNull();
    expect(parsePending({ ...pending, ticket: "nope" })).toBeNull();
    expect(parsePending({ ...pending, readyAt: "soon" })).toBeNull();
    expect(parsePending({ ...pending, payload: { email: "a@b.co", templateId: "jake" } })).toBeNull();
    expect(parsePending({ ...pending, payload: { templateId: "jake", resumeText: "x" } })).toBeNull();
  });

  it("goes stale a minute after the server's deadline, on this browser's clock", () => {
    expect(isPendingStale(pending, 2_000_000)).toBe(false);
    expect(isPendingStale(pending, 2_060_001)).toBe(true);
    // Server 10 s ahead: its deadline lands 10 s earlier here.
    expect(isPendingStale({ ...pending, skewMs: 10_000 }, 2_050_001)).toBe(true);
  });
});
