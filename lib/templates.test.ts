import { describe, expect, it } from "vitest";
import { RANK_FREE, RANK_LIFETIME, RANK_PREMIUM, RANK_STARTER } from "../convex/plans";
import {
  canUseResumeTemplate,
  getResumeTemplatesForRank,
  isValidResumeTemplateId,
  resumeTemplateMinRank,
} from "./templates";

describe("resumeTemplateMinRank", () => {
  it("places each template on its tier: Jake free, every template on a paid plan", () => {
    expect(resumeTemplateMinRank("jake")).toBe(RANK_FREE);
    expect(resumeTemplateMinRank("joseph")).toBe(RANK_STARTER);
    expect(resumeTemplateMinRank("mar")).toBe(RANK_LIFETIME);
  });

  it("treats an unknown template as Premium rather than free", () => {
    expect(resumeTemplateMinRank("nonexistent")).toBe(RANK_PREMIUM);
  });
});

describe("canUseResumeTemplate", () => {
  it("gives every rank Jake", () => {
    expect(canUseResumeTemplate("jake", RANK_FREE)).toBe(true);
    expect(canUseResumeTemplate("jake", RANK_PREMIUM)).toBe(true);
  });

  it("locks Joseph to paid plans (and the old Starter)", () => {
    expect(canUseResumeTemplate("joseph", RANK_FREE)).toBe(false);
    expect(canUseResumeTemplate("joseph", RANK_STARTER)).toBe(true);
    expect(canUseResumeTemplate("joseph", RANK_LIFETIME)).toBe(true);
  });

  it("gives Mar to Lifetime and Premium", () => {
    expect(canUseResumeTemplate("mar", RANK_FREE)).toBe(false);
    expect(canUseResumeTemplate("mar", RANK_STARTER)).toBe(false);
    expect(canUseResumeTemplate("mar", RANK_LIFETIME)).toBe(true);
    expect(canUseResumeTemplate("mar", RANK_PREMIUM)).toBe(true);
  });
});

describe("getResumeTemplatesForRank", () => {
  it("returns only Jake for a free user", () => {
    expect(getResumeTemplatesForRank(RANK_FREE).map((t) => t.id)).toEqual(["jake"]);
  });

  it("returns Jake and Joseph for the old Starter", () => {
    expect(getResumeTemplatesForRank(RANK_STARTER).map((t) => t.id)).toEqual(["jake", "joseph"]);
  });

  it("returns all three for Lifetime and Premium", () => {
    expect(getResumeTemplatesForRank(RANK_LIFETIME).map((t) => t.id)).toEqual(["jake", "joseph", "mar"]);
    expect(getResumeTemplatesForRank(RANK_PREMIUM).map((t) => t.id)).toEqual(["jake", "joseph", "mar"]);
  });
});

describe("isValidResumeTemplateId", () => {
  it("accepts the shipped templates and rejects anything else", () => {
    expect(isValidResumeTemplateId("jake")).toBe(true);
    expect(isValidResumeTemplateId("mar")).toBe(true);
    expect(isValidResumeTemplateId("vertex")).toBe(false);
  });
});
