import { describe, expect, it } from "vitest";
import { base64Url, newShareId } from "./resumeShares";

describe("share ids", () => {
  it("are 16 random bytes as base64url (22 characters)", () => {
    const ids = new Set(Array.from({ length: 200 }, () => newShareId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("encodes like Node's base64url", () => {
    for (const len of [0, 1, 2, 3, 16, 17]) {
      const bytes = crypto.getRandomValues(new Uint8Array(len));
      expect(base64Url(bytes)).toBe(Buffer.from(bytes).toString("base64url"));
    }
  });
});
