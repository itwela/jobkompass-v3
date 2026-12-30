import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { keyFingerprint, meteredFetch, readUsage, rejectAnswer, type AiCallRow, type AiSink } from "./meter";
import { withMeter } from "./meterNode";

const KEY = "sk-or-v1-test-only-not-a-key";
const init = (model = "openai/gpt-5-mini"): RequestInit => ({
  method: "POST",
  headers: { Authorization: `Bearer ${KEY}` },
  body: JSON.stringify({ model, messages: [{ role: "user", content: "PRIVATE RESUME TEXT" }] }),
});
const body = (cost: number | undefined, extra = {}) => ({
  id: "gen-1", provider: "OpenAI", choices: [{ finish_reason: "stop", message: { content: "PRIVATE ANSWER" } }],
  usage: { prompt_tokens: 100, completion_tokens: 20, cost, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens_details: { reasoning_tokens: 5 } },
  ...extra,
});
const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

function recorder() {
  const rows: AiCallRow[] = [];
  const rejections: { callId: string; rejected: string }[] = [];
  const order: string[] = [];
  const sink: AiSink = async (e) => {
    if ("row" in e) { rows.push(e.row); order.push("row"); } else { rejections.push(e.rejection); order.push("rejection"); }
  };
  return { rows, rejections, order, sink };
}

afterEach(() => vi.unstubAllGlobals());

describe("meteredFetch", () => {
  it("records who, what, model, tokens and the reported cost, and leaves the body readable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(body(0.0123))));
    const r = recorder();
    const out = await withMeter({ trigger: "chat", surface: "web", clientKeyId: "k1", sink: r.sink }, async () => (await meteredFetch("chat-reply", "https://x", init())).json());
    expect(out.choices[0].message.content).toBe("PRIVATE ANSWER");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({
      trigger: "chat", surface: "web", step: "chat-reply", model: "openai/gpt-5-mini", provider: "OpenAI", clientKeyId: "k1",
      status: "ok", httpStatus: 200, seq: 1, attempt: 1, costUsd: 0.0123, inputTokens: 100, outputTokens: 20, cachedTokens: 40, reasoningTokens: 5, generationId: "gen-1",
    });
  });

  it("never stores prompt text, answers or the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(body(1))));
    const r = recorder();
    await withMeter({ trigger: "chat", surface: "web", sink: r.sink }, () => meteredFetch("chat-reply", "https://x", init()));
    const saved = JSON.stringify(r.rows);
    expect(saved).not.toContain("PRIVATE");
    expect(saved).not.toContain(KEY);
    expect(r.rows[0].keyFp).toBe(await keyFingerprint(KEY));
    expect(r.rows[0].keyFp).toMatch(/^[0-9a-f]{12}$/);
  });

  it("counts retries per step and groups them under one run", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(body(0.01))));
    const r = recorder();
    await withMeter({ trigger: "tailor-resume", surface: "cli", sink: r.sink }, async () => {
      await meteredFetch("find-must-haves", "https://x", init("a"));
      await meteredFetch("write-resume", "https://x", init("b"));
      await meteredFetch("write-resume", "https://x", init("c"));
    });
    expect(r.rows.map((x) => [x.step, x.seq, x.attempt])).toEqual([["find-must-haves", 1, 1], ["write-resume", 2, 1], ["write-resume", 3, 2]]);
    expect(new Set(r.rows.map((x) => x.runId)).size).toBe(1);
  });

  it("keeps two people's requests apart when they run at the same time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { await new Promise((f) => setTimeout(f, 5)); return reply(body(0.01)); }));
    const a = recorder(), b = recorder();
    await Promise.all([
      withMeter({ trigger: "chat", surface: "web", sink: a.sink }, () => meteredFetch("chat-reply", "https://x", init())),
      withMeter({ trigger: "free-resume", surface: "free", sink: b.sink }, () => meteredFetch("read-resume", "https://x", init())),
    ]);
    expect(a.rows.map((x) => x.trigger)).toEqual(["chat"]);
    expect(b.rows.map((x) => x.trigger)).toEqual(["free-resume"]);
  });

  it("records refusals, errors inside a 200, timeouts and dropped connections", async () => {
    const r = recorder();
    const results = [
      async () => reply({ error: { code: 402, message: "no credits" } }, 402),
      async () => reply({ error: { code: 502 } }, 200),
      async () => { throw new DOMException("late", "TimeoutError"); },
      async () => { throw new TypeError("fetch failed"); },
    ];
    vi.stubGlobal("fetch", vi.fn(() => results.shift()!()));
    await withMeter({ trigger: "chat", surface: "web", sink: r.sink }, async () => {
      for (let i = 0; i < 4; i++) await meteredFetch("chat-reply", "https://x", init()).catch(() => null);
    });
    expect(r.rows.map((x) => [x.status, x.httpStatus])).toEqual([["error", 402], ["error", 502], ["timeout", undefined], ["error", undefined]]);
    expect(r.rows.every((x) => x.costUsd === undefined)).toBe(true);
  });

  it("passes the caller fetch's own errors through unchanged", async () => {
    const boom = new TypeError("fetch failed");
    vi.stubGlobal("fetch", vi.fn(async () => { throw boom; }));
    await expect(withMeter({ trigger: "chat", surface: "web", sink: recorder().sink }, () => meteredFetch("chat-reply", "https://x", init()))).rejects.toBe(boom);
  });

  it("marks a thrown-away answer after its row", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(body(0.03))));
    const r = recorder();
    await withMeter({ trigger: "tailor-resume", surface: "web", sink: r.sink }, async () => rejectAnswer(await meteredFetch("write-resume", "https://x", init()), "bad-json"));
    expect(r.order).toEqual(["row", "rejection"]);
    expect(r.rejections[0]).toEqual({ callId: r.rows[0].callId, rejected: "bad-json" });
  });

  it("never fails the AI call when recording fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn(async () => reply(body(0.01))));
    const res = await withMeter({ trigger: "chat", surface: "web", sink: async () => { throw new Error("db down"); } }, () => meteredFetch("chat-reply", "https://x", init()));
    expect(res.ok).toBe(true);
  });

  it("does not guess a price that did not come back", () => {
    expect(readUsage(body(undefined)).costUsd).toBeUndefined();
    expect(readUsage(body(0)).costUsd).toBe(0);
    expect(readUsage(null)).toEqual({});
  });
});

/* Money must not leave without a record: every model request goes through the meter. */
const ROOT = resolve(__dirname, "../..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) return n === "_generated" || n === "node_modules" ? [] : sources(f);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
  });
}
describe("every AI call is tracked", () => {
  const files = ["app", "lib", "convex", "providers"].flatMap((d) => sources(join(ROOT, d)));

  it("no file calls a model with a plain fetch", () => {
    const bad = files.filter((f) => /(?<![A-Za-z])fetch\(\s*(?:["'`]https:\/\/openrouter\.ai\/api\/v1\/chat|OPENROUTER_CHAT_COMPLETIONS_URL)/.test(readFileSync(f, "utf8")));
    expect(bad.map((f) => relative(ROOT, f))).toEqual([]);
  });

  it("every route that can reach a model opens a scope", () => {
    const resolveImport = (from: string, spec: string) => {
      const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? resolve(from, "..", spec) : null;
      return base ? [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((c) => files.includes(c)) ?? null : null;
    };
    const reaches = (file: string, seen = new Set<string>()): boolean => {
      if (seen.has(file)) return false;
      seen.add(file);
      const src = readFileSync(file, "utf8");
      if (/meteredFetch\(/.test(src) && !file.endsWith("lib/ai/meter.ts")) return true;
      return [...src.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gm)].some((m) => { const t = resolveImport(file, m[1]); return !!t && reaches(t, seen); });
    };
    const routes = files.filter((f) => f.includes("/app/api/") && f.endsWith("route.ts") && reaches(f));
    expect(routes.length).toBeGreaterThan(9);
    const untracked = routes.filter((f) => !/meteredRoute\(/.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));
    // These import a shared helper from a file that also holds a model call, and never make one.
    expect(untracked).toEqual([]);
  });
});
