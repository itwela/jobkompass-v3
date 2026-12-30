/**
 * The meter: every request JobKompass sends to a model goes through `meteredFetch`, which
 * records who caused it, what it was for, where it came from and what it cost.
 *
 *   route or Convex action  -> opens a scope (what the person did, and from where)
 *   lib code inside it      -> meteredFetch("write-resume", url, init)
 *   the scope's sink        -> writes one row to aiUsage (convex/aiUsage.ts)
 *
 * Rules:
 * - Recording never changes, delays past the end of the request, or fails the AI call.
 * - Rows hold counts, ids and costs. Never prompt text, answers or the provider key itself.
 * - The cost is the one OpenRouter reports on the response. It is never guessed: a call that
 *   came back without a price is stored without one and counted as such.
 *
 * No node:* imports here: Convex's default runtime and vitest load this file too. The
 * AsyncLocalStorage that carries the scope lives in ./meterNode and installs itself.
 */

/** Where the person was. */
export type AiSurface = "web" | "extension" | "cli" | "free";

/** What they did (the "why"). One per route or action that spends. */
export type AiTrigger =
  | "chat"
  | "rename-chat"
  | "resume-assistant"
  | "tailor-resume"
  | "answer-questions"
  | "cli-questions"
  | "generate-template"
  | "interview-prep"
  | "import-resume"
  | "add-job"
  | "save-job-extension"
  | "performance-insight"
  | "free-resume"
  | "retired-email-agent"
  | "unlabelled";

/** Which model job inside it (the "what"). */
export type AiStep =
  | "chat-reply"
  | "web-search"
  | "chat-title"
  | "resume-assistant"
  | "write-document"
  | "write-resume"
  | "rewrite-bullets"
  | "find-must-haves"
  | "read-resume"
  | "read-job-post"
  | "interview-deck"
  | "performance-insight"
  | "email"
  | "agent";

export type AiStatus = "ok" | "error" | "timeout";

export interface AiCallRow {
  callId: string;
  /** Shared by every call one action caused. */
  runId: string;
  /** 1 for the first call of the run. */
  seq: number;
  /** 1 for the first try of this step in the run, 2 for a retry or fallback. */
  attempt: number;
  at: number;
  surface: AiSurface;
  trigger: AiTrigger;
  step: AiStep;
  model: string;
  provider?: string;
  /** sha256 fingerprint of the OpenRouter key used. Never the key. */
  keyFp?: string;
  /** The customer's own CLI or extension key that made the request. */
  clientKeyId?: string;
  status: AiStatus;
  httpStatus?: number;
  finishReason?: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cachedTokens?: number;
  /** USD, as reported by OpenRouter. Missing when the response carried no price. */
  costUsd?: number;
  generationId?: string;
}

export interface AiRejection {
  callId: string;
  /** Why a paid answer was thrown away, e.g. "bad-json". */
  rejected: string;
}

export type AiSink = (event: { row: AiCallRow } | { rejection: AiRejection }) => Promise<unknown>;

export interface MeterScopeOptions {
  trigger: AiTrigger;
  surface: AiSurface;
  /** What the Agents SDK's own calls are for in this scope. */
  agentStep?: AiStep;
  clientKeyId?: string;
  sink: AiSink;
}

export interface MeterScope extends MeterScopeOptions {
  runId: string;
  calls: number;
  attempts: Map<AiStep, number>;
  /** Writes still in flight, chained so a rejection lands after its row. */
  tail: Promise<unknown>;
}

interface ScopeStorage {
  getStore(): MeterScope | undefined;
  run<T>(scope: MeterScope, fn: () => T): T;
}

let storage: ScopeStorage | undefined;

export function installMeterStorage(s: ScopeStorage): void {
  storage = s;
}

export function newScope(options: MeterScopeOptions): MeterScope {
  return { ...options, runId: crypto.randomUUID(), calls: 0, attempts: new Map(), tail: Promise.resolve() };
}

export function runInScope<T>(scope: MeterScope, fn: () => T): T {
  if (!storage) return fn();
  return storage.run(scope, fn);
}

const FLUSH_TIMEOUT_MS = 8000;

/** Waits for the scope's writes, up to a few seconds. Never throws. */
export async function flushScope(scope: MeterScope): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => { timer = setTimeout(resolve, FLUSH_TIMEOUT_MS); });
  // A call that finishes while we wait extends the chain, so re-check until it is quiet.
  const drain = (async () => {
    for (let seen: Promise<unknown> | null = null; seen !== scope.tail; ) {
      seen = scope.tail;
      await seen;
    }
  })();
  await Promise.race([drain, limit]);
  clearTimeout(timer);
}

function enqueue(scope: MeterScope, work: () => Promise<unknown>): void {
  scope.tail = scope.tail.then(work).catch((e) => {
    console.error(`[ai-usage] could not record a call: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}`);
  });
}

const fingerprints = new Map<string, Promise<string | undefined>>();

/** First 12 hex characters of the key's sha256: enough to tell keys apart, useless as a key. */
export function keyFingerprint(key: string | undefined | null): Promise<string | undefined> {
  const k = key?.trim();
  if (!k) return Promise.resolve(undefined);
  let found = fingerprints.get(k);
  if (!found) {
    found = crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(k))
      .then((d) => [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12))
      .catch(() => undefined);
    fingerprints.set(k, found);
  }
  return found;
}

const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** Reads tokens, cost and provider off a Chat Completions response body. */
export function readUsage(body: unknown): Pick<AiCallRow, "inputTokens" | "outputTokens" | "reasoningTokens" | "cachedTokens" | "costUsd" | "provider" | "generationId" | "finishReason"> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, any>;
  const u = (b.usage && typeof b.usage === "object" ? b.usage : {}) as Record<string, any>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
  return {
    inputTokens: count(u.prompt_tokens),
    outputTokens: count(u.completion_tokens),
    reasoningTokens: count(u.completion_tokens_details?.reasoning_tokens),
    cachedTokens: count(u.prompt_tokens_details?.cached_tokens),
    costUsd: count(u.cost),
    provider: text(b.provider, 60),
    generationId: text(b.id, 80),
    finishReason: text(b.choices?.[0]?.finish_reason, 40),
  };
}

function withoutUndefined<T extends object>(row: T): T {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as T;
}

function modelOf(init?: RequestInit): string {
  if (typeof init?.body !== "string") return "unknown";
  try {
    const m = JSON.parse(init.body)?.model;
    return typeof m === "string" && m ? m.slice(0, 120) : "unknown";
  } catch {
    return "unknown";
  }
}

const callOf = new WeakMap<Response, { scope: MeterScope; callId: string }>();
let warned = false;

/**
 * fetch, metered. Same arguments, same result, same errors as fetch. `scope` is only passed
 * where there is no AsyncLocalStorage (Convex's default runtime).
 */
export async function meteredFetch(step: AiStep, input: RequestInfo | URL, init?: RequestInit, scope: MeterScope | undefined = storage?.getStore()): Promise<Response> {
  if (!scope) {
    if (!warned) {
      warned = true;
      console.error(`[ai-usage] "${step}" ran outside a tracked scope, so its cost was not recorded. Wrap the route with meteredRoute.`);
    }
    return fetch(input, init);
  }

  const at = Date.now();
  const attempt = (scope.attempts.get(step) ?? 0) + 1;
  scope.attempts.set(step, attempt);
  const seq = ++scope.calls;
  const callId = crypto.randomUUID();
  const fp = keyFingerprint(new Headers(init?.headers).get("authorization")?.replace(/^Bearer\s+/i, ""));
  const base = {
    callId, runId: scope.runId, seq, attempt, at,
    surface: scope.surface, trigger: scope.trigger, step, model: modelOf(init), clientKeyId: scope.clientKeyId,
  };
  const save = (rest: Pick<AiCallRow, "status"> & Partial<AiCallRow>) =>
    enqueue(scope, async () => scope.sink({ row: withoutUndefined({ ...base, keyFp: await fp, latencyMs: Date.now() - at, ...rest }) }));

  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    save({ status: name === "AbortError" || name === "TimeoutError" ? "timeout" : "error", latencyMs: Date.now() - at });
    throw error;
  }

  callOf.set(response, { scope, callId });
  let copy: Response;
  // Measuring must never break the call it measures: no copy, no cost, but the caller gets its answer.
  try { copy = response.clone(); } catch { save({ status: response.ok ? "ok" : "error", httpStatus: response.status }); return response; }
  // The body is read alongside the caller, not before it: the caller never waits for the meter.
  const read = copy.json().then(
    (body) => ({ body, ms: Date.now() - at, name: "" }),
    (error) => ({ body: null, ms: Date.now() - at, name: error instanceof Error ? error.name : "" }),
  );
  enqueue(scope, async () => {
    const { body, ms, name } = await read;
    const failed = !response.ok || !!(body as { error?: unknown } | null)?.error;
    const status: AiStatus = name === "AbortError" || name === "TimeoutError" ? "timeout" : failed || !body ? "error" : "ok";
    const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
    await scope.sink({
      row: withoutUndefined({
        ...base,
        keyFp: await fp,
        status,
        httpStatus: response.ok && typeof code === "number" ? code : response.status,
        latencyMs: ms,
        ...readUsage(body),
      }),
    });
  });
  return response;
}

/**
 * Marks a paid answer the code could not use (bad JSON, dropped jobs), so money spent on
 * retries shows up as waste instead of hiding in the total.
 */
export function rejectAnswer(response: Response | null | undefined, reason: string): void {
  const call = response ? callOf.get(response) : undefined;
  if (!call) return;
  enqueue(call.scope, () => call.scope.sink({ rejection: { callId: call.callId, rejected: reason.slice(0, 40) } }));
}

/** The step the Agents SDK's calls count as in the current scope. */
export function currentAgentStep(): AiStep {
  return storage?.getStore()?.agentStep ?? "agent";
}
