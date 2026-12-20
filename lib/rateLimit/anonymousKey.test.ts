import { createHash, createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeAnonymousKey } from "../../convex/rateLimitConfig";

type HeaderSource = { get(name: string): string | null };

const IP = "203.0.113.10";
const SALT_A = "test-salt-a";
const SALT_B = "test-salt-b";

function headers(values: Record<string, string>): HeaderSource {
  const map = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]));
  return { get: (name) => map.get(name.toLowerCase()) ?? null };
}

/** A fresh module each time, so the once-per-process warning starts unset. */
async function load() {
  vi.resetModules();
  return (await import("./anonymousKey")).anonymousKeyFromHeaders;
}

const unsalted = (ip: string) => `ip:${createHash("sha256").update(ip).digest("hex").slice(0, 32)}`;
const salted = (ip: string, salt: string) =>
  `ip:${createHmac("sha256", salt).update(ip).digest("hex").slice(0, 32)}`;

let savedSalt: string | undefined;

beforeEach(() => {
  savedSalt = process.env.RATE_LIMIT_IP_SALT;
  delete process.env.RATE_LIMIT_IP_SALT;
});

afterEach(() => {
  if (savedSalt === undefined) delete process.env.RATE_LIMIT_IP_SALT;
  else process.env.RATE_LIMIT_IP_SALT = savedSalt;
  vi.restoreAllMocks();
});

describe("anonymousKeyFromHeaders", () => {
  it("hashes the first forwarded IP and never returns the raw address", async () => {
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    const keyFor = await load();
    const key = keyFor(headers({ "x-forwarded-for": `${IP}, 10.0.0.1` }));
    expect(key).toMatch(/^ip:[a-f0-9]{32}$/);
    expect(key).not.toContain(IP);
    expect(keyFor(headers({ "x-forwarded-for": IP }))).toBe(key);
    expect(keyFor(headers({ "x-real-ip": IP }))).toBe(key);
    expect(keyFor(headers({ "x-real-ip": "198.51.100.4" }))).not.toBe(key);
  });

  it("shares one bucket when no proxy header is present", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await load())(headers({}))).toBe("ip:unknown");
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    expect((await load())(headers({}))).toBe("ip:unknown");
    expect((await load())(headers({ "x-forwarded-for": "x".repeat(129) }))).toBe("ip:unknown");
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("salted IP hash", () => {
  it("uses HMAC-SHA256 keyed with RATE_LIMIT_IP_SALT, not the plain hash", async () => {
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    const key = (await load())(headers({ "x-forwarded-for": IP }));
    expect(key).toBe(salted(IP, SALT_A));
    expect(key).not.toBe(unsalted(IP));
  });

  it("is deterministic for the same salt and IP", async () => {
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    const first = (await load())(headers({ "x-forwarded-for": IP }));
    const second = (await load())(headers({ "x-forwarded-for": IP }));
    expect(second).toBe(first);
  });

  it("gives a different key for a different salt", async () => {
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    const a = (await load())(headers({ "x-forwarded-for": IP }));
    process.env.RATE_LIMIT_IP_SALT = SALT_B;
    const b = (await load())(headers({ "x-forwarded-for": IP }));
    expect(b).not.toBe(a);
  });

  it("keeps the ip:<32 hex> shape the Convex side accepts", async () => {
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    const keyFor = await load();
    for (const ip of [IP, "2001:db8::1", "198.51.100.4"]) {
      const key = keyFor(headers({ "x-forwarded-for": ip }));
      expect(key).toMatch(/^ip:[a-f0-9]{32}$/);
      expect(sanitizeAnonymousKey(key)).toBe(key);
    }
  });

  it("does not warn when the salt is set", async () => {
    process.env.RATE_LIMIT_IP_SALT = SALT_A;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (await load())(headers({ "x-forwarded-for": IP }));
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("without RATE_LIMIT_IP_SALT", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])("falls back to the unsalted hash when the salt is %s", async (_label, value) => {
    if (value !== undefined) process.env.RATE_LIMIT_IP_SALT = value;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const key = (await load())(headers({ "x-forwarded-for": IP }));
    expect(key).toBe(unsalted(IP));
    expect(sanitizeAnonymousKey(key)).toBe(key);
  });

  it("warns once per process and never logs the IP", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const keyFor = await load();
    keyFor(headers({ "x-forwarded-for": IP }));
    keyFor(headers({ "x-forwarded-for": "198.51.100.4" }));
    keyFor(headers({ "x-real-ip": "198.51.100.5" }));
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("RATE_LIMIT_IP_SALT");
    expect(logged).not.toContain(IP);
    expect(logged).not.toContain("198.51.100");
  });

  it("logs an error (not a crash) when the salt is missing in production", async () => {
    const savedEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const keyFor = await load();
      expect(keyFor(headers({ "x-forwarded-for": IP }))).toBe(unsalted(IP));
      expect(error.mock.calls.flat().join(" ")).toContain("RATE_LIMIT_IP_SALT is not set in production");
      keyFor(headers({ "x-forwarded-for": IP }));
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = savedEnv;
    }
  });
});
