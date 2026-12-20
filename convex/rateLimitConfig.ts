import { DAY, HOUR, MINUTE, SECOND, type RateLimitConfig } from "@convex-dev/rate-limiter";

/**
 * One place to change AI rate limits.
 *
 * `rate` is how many requests refill over `period`. `capacity` is the burst.
 * A fixed window allows `rate` requests per `period` and then waits out the window.
 *
 * These numbers are only enforced after the Convex rate-limiter component is
 * deployed. Until then every check fails open. See docs/rate-limiting.md.
 */
export const RATE_LIMITS = {
  /** Signed-in product AI: chat, assist, templates, jobs, PDF extract, retitle, performance. */
  ai: { kind: "token bucket", rate: 30, period: HOUR, capacity: 8 },
  /** Logged-out calls to those same routes. Keyed by a hash of the IP. */
  anonymousAi: { kind: "token bucket", rate: 8, period: HOUR, capacity: 3 },
  /** Free resume generator. Always per IP hash, even when a session exists. */
  freeResume: { kind: "fixed window", rate: 20, period: HOUR },
  /** Chrome extension job parse. Keyed by the extension user's id. */
  extension: { kind: "token bucket", rate: 15, period: HOUR, capacity: 3 },
  /** Inbox classification, tailoring, and reply drafts. Separate so a poll cannot lock out chat. */
  emailAgent: { kind: "token bucket", rate: 40, period: HOUR, capacity: 8 },
  /** Email change and verification codes. Keyed by user id: caps how many emails one account can trigger. */
  emailCode: { kind: "fixed window", rate: 5, period: HOUR },
  /**
   * PDF renders a signed-in browser asks for (resume editor autosave, template switch, cover
   * letter export). No model call, only a compile, so far looser than `ai`: autosave fires
   * every few seconds of editing.
   */
  render: { kind: "token bucket", rate: 600, period: HOUR, capacity: 60 },
  /** Every agent API (/agent/*) call. Keyed by user id. Generous: CLI scripts batch. */
  agent: { kind: "token bucket", rate: 600, period: HOUR, capacity: 60 },
  /** Agent API calls that render a PDF (LaTeX compile + storage). Keyed by user id. */
  agentRender: { kind: "token bucket", rate: 30, period: HOUR, capacity: 6 },
  /** File upload URLs handed to a signed-in browser. Keyed by user id. */
  upload: { kind: "token bucket", rate: 600, period: HOUR, capacity: 60 },
  /** Password-reset emails. Keyed by a hash of the address. */
  passwordReset: { kind: "fixed window", rate: 6, period: HOUR },
} satisfies Record<string, RateLimitConfig>;

export type BucketName = keyof typeof RATE_LIMITS;

/**
 * The free generator's line. When `freeResume` is spent, the request waits for
 * that IP hash's next window instead of failing. See docs/rate-limiting.md.
 *
 * Only the IP hash, a random ticket, a status and times are stored. The resume,
 * the PDF and the email stay in the browser.
 */
export const FREE_RESUME_QUEUE = {
  /** Waiting or ready-but-unclaimed entries one IP hash may hold at once. */
  maxActivePerKey: 1,
  /** How long a ready spot is held for the browser to come back and claim it. */
  claimGraceMs: 10 * MINUTE,
  /** A waiting entry that still has no spot this long after it joined expires. */
  maxWaitMs: 2 * HOUR,
  /** Shortest wait before trying again when another request took the spot. */
  minRetryMs: 5 * SECOND,
  /** Claimed, expired and cancelled rows are deleted after this long. */
  keepFinishedMs: DAY,
} as const;

export type QueueStatus = "waiting" | "ready" | "claimed" | "expired" | "cancelled";

/** What `freeResumeQueue.admit` decided for one free generator request. */
export type FreeResumeAdmission =
  /** Run now. `claimed` when a ready ticket was spent, `failOpen` when the limiter is missing. */
  | { outcome: "allowed"; claimed?: boolean; failOpen?: boolean }
  /** Over the limit and now in line (or already in line with this ticket). Times are server time. */
  | { outcome: "queued"; ticket: string; readyAt: number; expiresAt: number; reattached?: boolean }
  /** Over the limit and this IP hash already holds a spot. No ticket: it belongs to whoever joined. */
  | { outcome: "alreadyQueued"; readyAt: number }
  /** The ticket sent with the request was already used. */
  | { outcome: "ticketUsed" }
  /** Over the limit and the line is not offered (the shared `ip:unknown` key). */
  | { outcome: "limited"; retryAfter: number };

const QUEUE_TICKET = /^[a-f0-9]{32}$/;

/** Tickets are 32 hex characters minted by `freeResumeQueue.admit`. */
export function isQueueTicket(value: unknown): value is string {
  return typeof value === "string" && QUEUE_TICKET.test(value);
}

/** Buckets a Next route may ask for. The mutation picks the real bucket from auth. */
export type ClientBucket = "ai" | "freeResume" | "render";

export const RATE_LIMIT_FRIENDLY =
  "Too many AI requests. Try again in a few minutes.";

const ANONYMOUS_KEY = /^ip:(?:[a-f0-9]{32}|unknown)$/;

/** Accept only keys this server minted. Anything else shares the unknown bucket. */
export function sanitizeAnonymousKey(key: string | undefined | null): string {
  if (typeof key === "string" && ANONYMOUS_KEY.test(key)) return key;
  return "ip:unknown";
}

/** Auth and extension user ids only. Rejects blank, huge, or control-character keys. */
export function sanitizeUserKey(userId: string | undefined | null): string | null {
  if (typeof userId !== "string") return null;
  const trimmed = userId.trim();
  if (!trimmed || trimmed.length > 200) return null;
  if (/[\u0000-\u001f]/.test(trimmed)) return null;
  return trimmed;
}

export function resolvePublicConsume(input: {
  bucket: ClientBucket;
  userId: string | null;
  anonymousKey: string | undefined;
}): { bucket: BucketName; key: string } {
  const anonymousKey = sanitizeAnonymousKey(input.anonymousKey);
  if (input.bucket === "freeResume") {
    return { bucket: "freeResume", key: anonymousKey };
  }
  const userKey = sanitizeUserKey(input.userId);
  if (userKey) return { bucket: input.bucket === "render" ? "render" : "ai", key: userKey };
  return { bucket: "anonymousAi", key: anonymousKey };
}

/** HTTP Retry-After is seconds. The component reports milliseconds. */
export function retryAfterSeconds(retryAfterMs: number | undefined): number {
  if (typeof retryAfterMs !== "number" || !Number.isFinite(retryAfterMs) || retryAfterMs <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(retryAfterMs / 1000));
}

export type ConsumeResult = {
  ok: boolean;
  /** Milliseconds, matching the component. Zero when the request is allowed. */
  retryAfter: number;
  /** True when the limiter was missing or threw and the request was allowed anyway. */
  failOpen?: boolean;
};

export function limitKeyForBucket(bucket: BucketName, key: string): string | null {
  if (bucket === "freeResume" || bucket === "anonymousAi") {
    return sanitizeAnonymousKey(key);
  }
  return sanitizeUserKey(key);
}
