import { describe, expect, it } from "vitest";
import { timelineOf, type AiCall } from "./timeline";

const T = Date.UTC(2026, 11, 30, 15);
const call = (o: Partial<AiCall>): AiCall => ({ at: T, runId: "r1", trigger: "chat", surface: "web", status: "ok", ...o });
const titles = { trigger: (s: string) => s, surface: (s: string) => s };

describe("one person's timeline", () => {
  it("puts newest first, by New York day", () => {
    const days = timelineOf([{ at: T, event: "setup_step", detail: "resume" }, { at: T - 86_400_000, event: "account_created", detail: "google" }], [], titles);
    expect(days.map((d) => d.day)).toEqual(["2026-12-30", "2026-12-29"]);
  });
  it("shows an AI run once, and as failed only when nothing answered", () => {
    const retry = [call({ status: "error" }), call({ at: T + 1 })];
    expect(timelineOf([], retry, titles)[0].lines).toMatchObject([{ text: "chat", bad: false, runId: "r1" }]);
    expect(timelineOf([], [call({ status: "timeout" })], titles)[0].lines).toMatchObject([{ text: "chat: the AI did not answer", bad: true }]);
  });
  it("does not say the same thing twice", () => {
    const log = [{ at: T, event: "resume_read", outcome: "ok", detail: "pdf" }];
    expect(timelineOf(log, [call({ trigger: "import-resume", at: T + 900 }), call({ runId: "r2", trigger: "rename-chat" })], titles)[0].lines).toHaveLength(1);
    // Older than the log, so the AI record is all there is.
    expect(timelineOf(log, [call({ trigger: "import-resume", at: T - 86_400_000 })], titles)).toHaveLength(2);
  });
});
