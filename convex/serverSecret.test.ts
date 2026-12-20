import { afterEach, describe, expect, it } from "vitest";
import { constantTimeEqual, isServerSecret } from "./serverSecret";

describe("constantTimeEqual", () => {
  it("matches equal strings", () => {
    expect(constantTimeEqual("s3cret-value", "s3cret-value")).toBe(true);
  });

  it("rejects different strings, prefixes and extensions", () => {
    expect(constantTimeEqual("s3cret-valuf", "s3cret-value")).toBe(false);
    expect(constantTimeEqual("s3cret", "s3cret-value")).toBe(false);
    expect(constantTimeEqual("s3cret-value-and-more", "s3cret-value")).toBe(false);
    // Repeats of the expected value must not wrap around into a match.
    expect(constantTimeEqual("abab", "ab")).toBe(false);
  });

  it("rejects empty or missing values on either side", () => {
    expect(constantTimeEqual("", "")).toBe(false);
    expect(constantTimeEqual("x", "")).toBe(false);
    expect(constantTimeEqual("", "x")).toBe(false);
    expect(constantTimeEqual(undefined, "x")).toBe(false);
    expect(constantTimeEqual("x", undefined)).toBe(false);
    expect(constantTimeEqual(null, null)).toBe(false);
  });
});

describe("isServerSecret", () => {
  const saved = process.env.RESUME_EXPORT_SECRET;
  afterEach(() => {
    if (saved === undefined) delete process.env.RESUME_EXPORT_SECRET;
    else process.env.RESUME_EXPORT_SECRET = saved;
  });

  it("checks against RESUME_EXPORT_SECRET", () => {
    process.env.RESUME_EXPORT_SECRET = "server-side";
    expect(isServerSecret("server-side")).toBe(true);
    expect(isServerSecret("server-sidE")).toBe(false);
  });

  it("refuses everything when the secret is unset", () => {
    delete process.env.RESUME_EXPORT_SECRET;
    expect(isServerSecret("")).toBe(false);
    expect(isServerSecret("anything")).toBe(false);
  });
});
