import { describe, expect, it } from "vitest";
import { CODE_TTL_MS, MAX_ATTEMPTS, checkCode, cleanCode, codeFrom, hashCode, isValidEmail, normalizeEmail } from "./emailChangeLogic";

describe("email codes", () => {
  it("makes 8 digits from any 32-bit number", () => {
    expect(codeFrom(0)).toBe("00000000");
    expect(codeFrom(42)).toBe("00000042");
    expect(codeFrom(4294967295)).toBe("94967295");
  });

  it("hashes the same code the same way, and differently per user", async () => {
    const a = await hashCode("1234 5678", "u1");
    expect(a).toBe(await hashCode("12345678", "u1"));
    expect(a).not.toBe(await hashCode("12345678", "u2"));
    expect(a).not.toBe(await hashCode("12345679", "u1"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("12345678");
  });

  it("keeps only digits from what was typed", () => {
    expect(cleanCode(" 12-34 56.78 ")).toBe("12345678");
  });

  it("normalizes and validates addresses", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(isValidEmail("ada@example.com")).toBe(true);
    for (const bad of ["", "ada", "ada@", "@example.com", "ada@example", "a b@example.com", "ada@@example.com".replace("@@", "@ @")]) {
      expect(isValidEmail(bad), bad).toBe(false);
    }
  });
});

describe("checkCode", () => {
  const pending = { codeHash: "good", expiresAt: 1000 + CODE_TTL_MS, attempts: 0 };
  it("accepts the right code in time", () => {
    expect(checkCode(pending, "good", 1000)).toEqual({ status: "ok" });
  });
  it("has nothing to check without a request", () => {
    expect(checkCode(null, "good", 1000)).toEqual({ status: "none" });
  });
  it("expires, even for the right code", () => {
    expect(checkCode(pending, "good", pending.expiresAt + 1)).toEqual({ status: "expired" });
  });
  it("counts down wrong tries, then locks", () => {
    expect(checkCode(pending, "bad", 1000)).toEqual({ status: "wrong", left: MAX_ATTEMPTS - 1 });
    expect(checkCode({ ...pending, attempts: MAX_ATTEMPTS - 2 }, "bad", 1000)).toEqual({ status: "wrong", left: 1 });
    expect(checkCode({ ...pending, attempts: MAX_ATTEMPTS - 1 }, "bad", 1000)).toEqual({ status: "locked" });
  });
  it("stays locked once the tries are spent, even for the right code", () => {
    expect(checkCode({ ...pending, attempts: MAX_ATTEMPTS }, "good", 1000)).toEqual({ status: "locked" });
  });
  it("still takes the right code on the last try", () => {
    expect(checkCode({ ...pending, attempts: MAX_ATTEMPTS - 1 }, "good", 1000)).toEqual({ status: "ok" });
  });
});
