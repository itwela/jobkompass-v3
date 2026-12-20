import { describe, expect, it } from "vitest";
import {
  hasLegacyKeyShape,
  isLegacyStoredKey,
  isPresentableKey,
  lastFourOf,
  maskedKey,
  newExtensionKey,
  sha256Hex,
  storedFormOf,
} from "./extensionKeyFormat";

const LEGACY = "jk_abcdefghijklmnopqrstuvwxyz012345";

describe("extension key format", () => {
  it("makes jk_ + 64 hex keys from 32 random bytes, different every time", () => {
    const a = newExtensionKey();
    const b = newExtensionKey();
    expect(a).toMatch(/^jk_[a-f0-9]{64}$/);
    expect(a).not.toBe(b);
    expect(isPresentableKey(a)).toBe(true);
    expect(hasLegacyKeyShape(a)).toBe(false);
  });

  it("stores only a hash, keeping the last four for display", async () => {
    const key = newExtensionKey();
    const stored = await storedFormOf(key);
    expect(stored).toBe(`sha256:${key.slice(-4)}:${await sha256Hex(key)}`);
    expect(stored).not.toContain(key);
    expect(isLegacyStoredKey(stored)).toBe(false);
    expect(lastFourOf(stored)).toBe(key.slice(-4));
    expect(maskedKey(stored)).toBe(`jk_••••••••${key.slice(-4)}`);
    expect(await storedFormOf(key)).toBe(stored);
  });

  it("recognises legacy plaintext rows and keys", () => {
    expect(hasLegacyKeyShape(LEGACY)).toBe(true);
    expect(isLegacyStoredKey(LEGACY)).toBe(true);
    expect(isPresentableKey(LEGACY)).toBe(true);
    expect(maskedKey(LEGACY)).toBe("jk_••••••••2345");
  });

  it("never treats a stored hash as a key someone could present", async () => {
    const stored = await storedFormOf(LEGACY);
    expect(isPresentableKey(stored)).toBe(false);
    expect(hasLegacyKeyShape(stored)).toBe(false);
  });

  it("rejects junk input", () => {
    for (const value of [undefined, null, 42, "", "jk_", "jk_ab", "sk_abcdefghijkl", "jk_abc def ghi jkl", `jk_${"a".repeat(300)}`]) {
      expect(isPresentableKey(value)).toBe(false);
    }
  });
});
