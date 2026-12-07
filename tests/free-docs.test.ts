import { describe, expect, it } from "vitest";
import { PLAN_SPECS } from "@/convex/plans";
import { canSpendFreeDoc, freeDocsLine, freeDocsState } from "@/lib/freeDocs";

const FREE = PLAN_SPECS.free.documentsPerMonth;

describe("freeDocsState", () => {
  it("is null for paid plans", () => {
    expect(freeDocsState({ isFree: false, loading: false, used: 0, limit: PLAN_SPECS.premium.documentsPerMonth })).toBeNull();
  });

  it("is null while the plan or usage is loading", () => {
    expect(freeDocsState({ isFree: true, loading: true, used: 0, limit: FREE })).toBeNull();
    expect(freeDocsState({ isFree: true, loading: false, used: undefined, limit: FREE })).toBeNull();
    expect(freeDocsState({ isFree: true, loading: false, used: null, limit: FREE })).toBeNull();
  });

  it("counts what is left this month", () => {
    expect(freeDocsState({ isFree: true, loading: false, used: 0, limit: FREE })).toEqual({ used: 0, limit: FREE, left: FREE });
    expect(freeDocsState({ isFree: true, loading: false, used: 1, limit: FREE })).toEqual({ used: 1, limit: FREE, left: FREE - 1 });
  });

  it("never goes below zero (an answers update can push usage past the limit)", () => {
    expect(freeDocsState({ isFree: true, loading: false, used: FREE + 3, limit: FREE })?.left).toBe(0);
  });

  it("ignores a broken limit rather than showing a wrong number", () => {
    expect(freeDocsState({ isFree: true, loading: false, used: 0, limit: 0 })).toBeNull();
    expect(freeDocsState({ isFree: true, loading: false, used: Number.NaN, limit: FREE })).toBeNull();
  });
});

describe("canSpendFreeDoc", () => {
  it("leaves paid and unknown states to the server", () => {
    expect(canSpendFreeDoc(null)).toBe(true);
  });

  it("allows while documents are left and stops at zero", () => {
    expect(canSpendFreeDoc({ used: 1, limit: 2, left: 1 })).toBe(true);
    expect(canSpendFreeDoc({ used: 2, limit: 2, left: 0 })).toBe(false);
  });
});

describe("freeDocsLine", () => {
  const at = (used: number) => freeDocsState({ isFree: true, loading: false, used, limit: FREE })!;

  it("says a generation uses a doc and how many are left", () => {
    expect(freeDocsLine(at(0))).toBe(`Uses 1 free doc. ${FREE} of ${FREE} left this month.`);
  });

  it("names the last one", () => {
    expect(freeDocsLine(at(FREE - 1))).toBe("Uses your last free doc this month.");
    expect(freeDocsLine(at(FREE - 1), "update")).toBe("Updating uses your last free doc this month.");
  });

  it("says an answers update uses a doc before it is clicked", () => {
    expect(freeDocsLine({ used: 0, limit: 5, left: 5 }, "update")).toBe("Updating uses 1 free doc. 5 of 5 left this month.");
  });

  it("says when none are left", () => {
    expect(freeDocsLine(at(FREE))).toBe(`You've used your ${FREE} free docs this month.`);
    expect(freeDocsLine(at(FREE), "update")).toBe(`You've used your ${FREE} free docs this month.`);
  });

  it("keeps copy plain: no em dashes", () => {
    for (let used = 0; used <= FREE; used++) {
      expect(freeDocsLine(at(used))).not.toMatch(/—/);
      expect(freeDocsLine(at(used), "update")).not.toMatch(/—/);
    }
  });
});
