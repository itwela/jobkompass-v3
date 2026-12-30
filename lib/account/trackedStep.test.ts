import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reasonOf } from "@/convex/accountEventsModel";

describe("why a request failed", () => {
  it("uses the reply's own code when it is a known one", () => {
    expect(reasonOf(422, "no_text")).toBe("no_text");
    expect(reasonOf(422, "something typed")).toBe("unreadable");
  });
  it("falls back to the status, and to our fault", () => {
    expect(reasonOf(402, undefined)).toBe("limit");
    expect(reasonOf(429, undefined)).toBe("rate_limited");
    expect(reasonOf(502, undefined)).toBe("ai_failed");
    expect(reasonOf(500, undefined)).toBe("crashed");
    expect(reasonOf(503, "toString")).toBe("crashed");
  });
});

describe("every step a new person takes is recorded", () => {
  const src = (p: string) => readFileSync(join(__dirname, "../..", p), "utf8");
  it.each([
    ["app/api/onboarding/resume/route.ts", "resume_read"],
    ["app/api/onboarding/job/route.ts", "job_saved"],
    ["app/api/jobs/add/route.ts", "job_saved"],
    ["app/api/onboarding/tailor/route.ts", "resume_written"],
    ["app/api/stripe/checkout/route.ts", "checkout_opened"],
  ])("%s", (file, event) => expect(src(file)).toContain(`trackedStep("${event}", handle)`));
});
