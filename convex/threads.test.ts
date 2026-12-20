import { describe, expect, it } from "vitest";
import { clampTitle, MAX_TITLE_CHARS, ownsThread } from "./threads";

describe("ownsThread", () => {
  it("only the owner's ids match", () => {
    expect(ownsThread({ userId: "u1" }, ["u1"])).toBe(true);
    expect(ownsThread({ userId: "u1" }, ["u2", "u1"])).toBe(true);
    expect(ownsThread({ userId: "u2" }, ["u1"])).toBe(false);
  });

  it("denies a legacy thread with no owner", () => {
    expect(ownsThread({}, ["u1"])).toBe(false);
    expect(ownsThread({ userId: "" }, [""])).toBe(false);
    expect(ownsThread(null, ["u1"])).toBe(false);
  });
});

describe("clampTitle", () => {
  it("cuts long titles", () => {
    expect(clampTitle("x".repeat(5000))).toHaveLength(MAX_TITLE_CHARS);
    expect(clampTitle("  Hello  ")).toBe("Hello");
  });
});
