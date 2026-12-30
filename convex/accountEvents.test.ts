import { describe as group, expect, it } from "vitest";
import { alertsUs, cleanDetail, describe, EVENTS, fromBrowser, isEvent, progressOf, REASONS, SETUP_STEPS, type AccountEvent } from "./accountEventsModel";
import { creditText, isKeyProblem, lowCredit, newAccountText, safeName, stepFailedText, welcomeText } from "./alertText";

const at = (n: number, event: string, rest: Partial<AccountEvent> = {}): AccountEvent => ({ at: n, event, ...rest });

group("what may be stored", () => {
  it("refuses events that are not on the list, and server events sent by a browser", () => {
    expect(fromBrowser({ event: "resume_read", detail: "pdf" })).toBeNull();
    expect(fromBrowser({ event: "account_created" })).toBeNull();
    expect(fromBrowser({ event: "toString" })).toBeNull();
    expect(fromBrowser({ event: "constructor" })).toBeNull();
    expect(isEvent("__proto__")).toBe(false);
  });
  it("never keeps free text", () => {
    expect(fromBrowser({ event: "setup_step", detail: "Ada Lovelace, ada@example.com" })).toBeNull();
    expect(fromBrowser({ event: "view_opened", detail: "my-secret-job" })).toEqual({ event: "view_opened", detail: "other" });
    expect(fromBrowser({ event: "upgrade_pressed", detail: "hello" })).toEqual({ event: "upgrade_pressed", detail: undefined });
    expect(cleanDetail("resume_read", "resume-of-ada.pdf")).toBeUndefined();
  });
  it("keeps every setup step", () => {
    for (const s of SETUP_STEPS) expect(fromBrowser({ event: "setup_step", detail: s })).toEqual({ event: "setup_step", detail: s });
  });
  it("treats app screens and buttons as presses, which need a yes", () => {
    const records = Object.entries(EVENTS).filter(([, e]) => e.kind === "record").map(([k]) => k).sort();
    expect(records).toEqual(["account_created", "checkout_opened", "email_sent", "file_refused", "job_saved", "resume_downloaded", "resume_read", "resume_written", "setup_skipped", "setup_step"]);
  });
});

group("where someone stopped", () => {
  it("sees a person who opened setup and left", () => {
    expect(progressOf([at(1, "account_created"), at(2, "setup_step", { detail: "resume" })])).toMatchObject({ stage: "opened", skippedAt: null, problem: null, lastAt: 2 });
  });
  it("sees a skip, whatever order the rows come in", () => {
    expect(progressOf([at(3, "setup_skipped", { detail: "job" }), at(1, "account_created"), at(2, "resume_read", { outcome: "ok" })])).toMatchObject({ stage: "resume", skippedAt: "job" });
  });
  it("keeps a problem until the same thing works", () => {
    const failed = at(2, "resume_read", { outcome: "failed", reason: "no_text", detail: "pdf" });
    expect(progressOf([failed]).problem).toBe("Tried to add their resume from a PDF: the PDF had no readable text");
    expect(progressOf([failed, at(3, "resume_read", { outcome: "ok", detail: "text" })]).problem).toBeNull();
    expect(progressOf([failed, at(3, "job_saved", { outcome: "ok" })]).problem).not.toBeNull();
  });
  it("clears a refused file once the resume is in", () => {
    const word = at(1, "file_refused", { detail: "word" });
    expect(progressOf([word]).problem).toContain("Word");
    expect(progressOf([word, at(2, "resume_read", { outcome: "ok" })]).problem).toBeNull();
  });
  it("does not count a try that is still running or failed", () => {
    expect(progressOf([at(1, "resume_written", { outcome: "started" })]).stage).toBe("joined");
    expect(progressOf([at(1, "resume_written", { outcome: "failed", reason: "crashed" })]).stage).toBe("joined");
  });
  it("has words for every event", () => {
    for (const [event, spec] of Object.entries(EVENTS)) {
      for (const detail of [undefined, ...((spec as { detail?: readonly string[] }).detail ?? [])]) {
        const { text } = describe(at(1, event, { detail, outcome: "ok" }));
        if (detail || !("detail" in spec)) expect(text, `${event} ${detail}`).not.toMatch(/undefined|_/);
      }
    }
  });
});

group("alerts", () => {
  it("go out for our failures, not for a scan or a spent plan", () => {
    expect(Object.keys(REASONS).filter(alertsUs).sort()).toEqual(["ai_failed", "crashed", "never_finished"]);
  });
  it("read a refused key and low credit", () => {
    expect([401, 402, 403, 429, 500, undefined].map(isKeyProblem)).toEqual([true, true, true, false, false, false]);
    expect(lowCredit({ creditLeftUsd: 9.79, limitRemainingUsd: 24 })).toBeNull();
    expect(lowCredit({ creditLeftUsd: 4, limitRemainingUsd: 24 })).toEqual({ left: 4, of: "account" });
    expect(lowCredit({ creditLeftUsd: 9, limitRemainingUsd: 0 })).toEqual({ left: 0, of: "limit" });
    expect(lowCredit({})).toBeNull();
    expect(creditText({ left: -0.2, of: "account" }, "x").text).toContain("$0.00");
  });
  it("never carry a link or address typed as a name", () => {
    for (const bad of ["Win at https://evil.example", "evil.com", "a@b.co", "x".repeat(61), ""]) expect(safeName(bad)).toBe("");
    expect(safeName(" Ada \n Lovelace ")).toBe("Ada Lovelace");
    expect(newAccountText("evil.com", "L").subject).toBe("Someone just joined JobKompass");
    expect(welcomeText("https://evil.example", "S").text.startsWith("Hi,")).toBe(true);
    expect(stepFailedText(at(1, "resume_written", { outcome: "failed", reason: "never_finished" }), "Ada", "L").text).toContain("Ada: tried to get a resume written: it never finished.");
  });
});
