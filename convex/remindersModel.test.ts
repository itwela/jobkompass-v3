import { describe, expect, it } from "vitest";
import { progressOf, REMINDERS } from "./accountEventsModel";
import { canEmail, reminderDue, reminderText, type PersonState } from "./remindersModel";
import { SAMPLE } from "../lib/onboarding/sample";

const DAY = 86_400_000, NOW = 1_000 * DAY;
const ago = (days: number) => NOW - days * DAY;
const person = (rest: Partial<PersonState> = {}): PersonState => ({
  email: "ada@mail.com", isAdmin: false, off: false, joinedAt: ago(5), lastSeenAt: ago(5), before: false, hasResume: false, hasWritten: false, sent: [], ...rest,
});
const due = (rest?: Partial<PersonState>) => reminderDue(person(rest), NOW);

describe("who gets a reminder", () => {
  it("picks the email for where they stopped", () => {
    expect(due()).toBe("no_resume");
    expect(due({ hasResume: true })).toBe("no_job");
    expect(due({ hasResume: true, hasWritten: true, joinedAt: ago(60), lastSeenAt: ago(31) })).toBe("quiet");
    expect(due({ before: true, joinedAt: ago(200), lastSeenAt: ago(200) })).toBe("returning");
  });
  it("waits: not on the first day, not while they are still using it", () => {
    expect(due({ joinedAt: ago(1), lastSeenAt: ago(1) })).toBeNull();
    expect(due({ lastSeenAt: ago(0.2) })).toBeNull();
    expect(due({ hasResume: true, joinedAt: ago(2), lastSeenAt: ago(2) })).toBeNull();
    expect(due({ hasResume: true, hasWritten: true, lastSeenAt: ago(29) })).toBeNull();
    expect(due({ before: true, joinedAt: ago(200), lastSeenAt: ago(3) })).toBeNull();
  });
  it("never emails twice before they come back, however long it has been", () => {
    for (const kind of REMINDERS) for (const before of [true, false]) for (const hasResume of [true, false]) for (const hasWritten of [true, false]) {
      expect(due({ before, hasResume, hasWritten, joinedAt: ago(900), lastSeenAt: ago(800), sent: [{ kind, at: ago(700) }] })).toBeNull();
    }
  });
  it("never sends two within a week, even if they came back", () => {
    expect(due({ hasResume: true, joinedAt: ago(20), lastSeenAt: ago(2), sent: [{ kind: "no_resume", at: ago(6) }] })).toBeNull();
    expect(due({ hasResume: true, joinedAt: ago(20), lastSeenAt: ago(2), sent: [{ kind: "no_resume", at: ago(8) }] })).toBe("no_job");
  });
  it("tells an older account what changed before any other email", () => {
    const old = { before: true, hasResume: true, hasWritten: true, joinedAt: ago(300) };
    expect(due({ ...old, lastSeenAt: ago(90) })).toBe("returning");
    expect(due({ ...old, lastSeenAt: ago(31), sent: [{ kind: "returning", at: ago(60) }] })).toBe("quiet");
  });
  it("leaves out admins, anyone who switched it off, and addresses nobody reads", () => {
    expect(due({ off: true })).toBeNull();
    expect(due({ isAdmin: true })).toBeNull();
    for (const email of [undefined, "", "nope", "a@example.com", "a@x.example.org", "a@agentmail.to", "a@b.test"]) expect(canEmail(email), String(email)).toBe(false);
    expect(canEmail("a@examplecompany.com")).toBe(true);
  });
});

describe("what it says", () => {
  const links = { site: "https://s.co", stop: "https://s.co/reminders?t=abc", address: "PO Box 1, Atlanta, GA" };
  it("always carries the off link and the postal address", () => {
    for (const kind of REMINDERS) {
      const { subject, text, replyTo } = reminderText(kind, "Ada Lovelace", links);
      expect(text.startsWith("Hi Ada,")).toBe(true);
      expect(text).toContain(links.stop);
      expect(text).toContain(links.address);
      expect(replyTo).toBeTruthy();
      expect(subject + text).not.toMatch(/undefined|—|\$\{/);
    }
  });
  it("tells older accounts about the policy change, and sends links through sign-in", () => {
    expect(reminderText("returning", "Ada", links).text).toContain("https://s.co/privacy");
    expect(reminderText("no_resume", "Ada", links).text).toContain("https://s.co/auth?next=%2Fonboarding%3Fexample%3D1");
  });
  it("does not repeat a link typed as a name", () => {
    expect(reminderText("quiet", "win at evil.com", links).text.startsWith("Hi,")).toBe(true);
  });
  it("is not counted as something the person did", () => {
    expect(progressOf([{ at: 1, event: "account_created" }, { at: 9, event: "email_sent", detail: "quiet" }]).lastAt).toBe(1);
  });
});

describe("the example resume", () => {
  it("quotes its own summary and marks only parts it has", () => {
    expect(SAMPLE.changes[0].text).toBe(SAMPLE.content.personalInfo.summary);
    for (const i of SAMPLE.marks.experience) expect(SAMPLE.content.experience?.[i]).toBeTruthy();
    expect(JSON.stringify(SAMPLE.content.experience)).not.toMatch(/train/i);
  });
});
