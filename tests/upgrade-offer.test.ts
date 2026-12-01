import { describe, expect, it } from "vitest";
import { upgradeOffer, trialEndLabel, formatUsd, priceNumber, planName } from "../lib/upgradeOffer";

describe("upgradeOffer (pricing v2)", () => {
  it("search from Free: the M17 sheet, word for word", () => {
    const o = upgradeOffer("Search functionality", "free");
    expect(o.target).toBe("premium");
    expect(o.headline).toBe("Search is part of Premium");
    expect(o.currentName).toBe("Free");
    expect(o.adds).toEqual([
      "180 AI documents a month, up from 2",
      "Unlimited tracked jobs, up from 10",
      "Access to all templates",
      "Chrome extension",
      "Search across your jobs, documents and chats",
    ]);
    expect(o.lifetime).toBe(true);
  });

  it("treats a signed-out or unknown plan as Free", () => {
    expect(upgradeOffer("Search functionality", null).currentName).toBe("Free");
    expect(upgradeOffer("Search functionality", "enterprise").currentName).toBe("Free");
  });

  it("the CLI: Premium only, so no Lifetime line", () => {
    const fromFree = upgradeOffer("jk CLI", "free");
    expect(fromFree.headline).toBe("The jk CLI is part of Premium");
    expect(fromFree.adds[0]).toBe("jk CLI and agent access");
    expect(fromFree.lifetime).toBe(false);

    const fromLifetime = upgradeOffer("jk CLI", "lifetime");
    expect(fromLifetime.currentName).toBe("Lifetime");
    expect(fromLifetime.adds).toEqual([
      "jk CLI and agent access",
      "180 AI documents a month, up from 60",
      "Priority support",
    ]);
    expect(fromLifetime.lifetime).toBe(false);
  });

  it("the old Plus also gets unlimited jobs from Premium", () => {
    expect(upgradeOffer("jk CLI", "plus-annual").adds).toEqual([
      "jk CLI and agent access",
      "180 AI documents a month, up from 60",
      "Unlimited tracked jobs, up from 100",
      "Priority support",
    ]);
  });

  it("documents and jobs", () => {
    expect(upgradeOffer("AI-generated documents", "free").headline).toBe("180 AI documents a month with Premium");
    expect(upgradeOffer("AI-generated documents", "lifetime").lifetime).toBe(false);
    expect(upgradeOffer("Job tracking", "free").headline).toBe("Track every job with Premium");
  });

  it("templates and the extension name Premium, with Lifetime beside it", () => {
    const t = upgradeOffer("Mar resume template", "free");
    expect(t.headline).toBe("The Mar template is part of Premium");
    expect(t.lifetime).toBe(true);
    expect(upgradeOffer("The Mar template", "free").headline).toBe("The Mar template is part of Premium");
    expect(upgradeOffer("Chrome extension", "free").headline).toBe("The Chrome extension is part of Premium");
  });

  it("offers nothing on Premium (or the old Pro)", () => {
    expect(upgradeOffer("Job tracking", "premium").target).toBeNull();
    expect(upgradeOffer("AI-generated documents", "premium-quarterly").headline).toBe("You've used this month's 180 AI documents");
    expect(upgradeOffer("Plans", "pro").headline).toBe("You're on Premium");
  });
});

describe("helpers", () => {
  it("trial end is today + days", () => {
    expect(trialEndLabel(3, new Date(2026, 11, 1))).toBe("Dec 4");
  });
  it("plan names and prices", () => {
    expect(planName("Pro-Annual")).toBe("Premium");
    expect(planName("lifetime")).toBe("Lifetime");
    expect(formatUsd(priceNumber("$39") / 3)).toBe("$13.00");
  });
});
