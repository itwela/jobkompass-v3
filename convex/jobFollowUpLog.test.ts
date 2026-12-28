import { describe, expect, it } from "vitest";
import { FOLLOW_UP_LIMITS, FollowUpInputError, followUpCount, parseFollowUp, parseSentAt, sortFollowUps, type FollowUpInput } from "./jobFollowUpLog";
import { nextStatusHistory } from "./jobStatusHistory";

const NOW = Date.UTC(2026, 11, 27, 15);
const input = (extra: Partial<FollowUpInput> = {}): FollowUpInput => ({ channel: "email", recipient: "jane@acme.com", followUpNumber: 1, summary: "Checked in", ...extra });
const parse = (extra: Partial<FollowUpInput> = {}) => parseFollowUp(input(extra), NOW);

describe("parseSentAt", () => {
  it("defaults to now", () => {
    expect(parseSentAt(undefined, NOW)).toBe(NOW);
    expect(parseSentAt("", NOW)).toBe(NOW);
  });
  it("takes epoch ms as a number or a string", () => {
    expect(parseSentAt(NOW - 5, NOW)).toBe(NOW - 5);
    expect(parseSentAt(String(NOW - 5), NOW)).toBe(NOW - 5);
  });
  it("takes ISO datetimes, reading a missing offset as UTC", () => {
    const at = Date.UTC(2026, 11, 26, 14, 30);
    for (const s of ["2026-12-26T14:30:00Z", "2026-12-26T09:30:00-05:00", "2026-12-26T14:30", "2026-12-26 14:30", "2026-12-26T14:30:00.000Z"]) expect(parseSentAt(s, NOW), s).toBe(at);
  });
  it("keeps a plain date on that day in US and European timezones", () => {
    const at = parseSentAt("2026-12-26", NOW);
    for (const timeZone of ["Pacific/Honolulu", "America/New_York", "Europe/Berlin"]) {
      expect(new Date(at).toLocaleDateString("en-CA", { timeZone })).toBe("2026-12-26");
    }
  });
  it("accepts today's date even before noon UTC", () => {
    expect(() => parseSentAt("2026-12-27", Date.UTC(2026, 11, 27, 1))).not.toThrow();
  });
  it("refuses anything else, saying why", () => {
    for (const s of ["yesterday", "12/26/2026", "2026-02-30", "2026-13-01", "2026-12-26T99:00", "2026-12-26x"]) expect(() => parseSentAt(s, NOW), s).toThrow(/ISO date/);
    expect(() => parseSentAt(NaN, NOW)).toThrow(/ISO date/);
    expect(() => parseSentAt(Math.round(NOW / 1000), NOW)).toThrow(/milliseconds, not seconds/);
    expect(() => parseSentAt(NOW + 3 * 86_400_000, NOW)).toThrow(/future/);
  });
});

describe("parseFollowUp", () => {
  it("trims text and leaves out what was not given", () => {
    expect(parse({ recipient: " Jane ", subject: "  ", body: "" })).toEqual({ channel: "email", recipient: "Jane", followUpNumber: 1, sentAt: NOW, summary: "Checked in" });
  });
  it("keeps every field", () => {
    const full = { channel: "linkedin", recipient: "Marcus Lee", followUpNumber: 2, totalFollowUps: 2, sentAt: NOW - 1, subject: "Hi", summary: "Note", body: "Line one\n\nLine two" };
    expect(parseFollowUp(full, NOW)).toEqual(full);
  });
  it("refuses bad input with the param's name", () => {
    const cases: [Partial<FollowUpInput>, RegExp][] = [
      [{ channel: "sms" }, /'channel' must be one of: email, linkedin/],
      [{ channel: "Email" }, /'channel'/],
      [{ recipient: "  " }, /'recipient' cannot be empty/],
      [{ summary: " " }, /'summary' cannot be empty/],
      [{ followUpNumber: 0 }, /'followUpNumber' must be a whole number/],
      [{ followUpNumber: 1.5 }, /'followUpNumber'/],
      [{ followUpNumber: NaN }, /'followUpNumber'/],
      [{ totalFollowUps: -1 }, /'totalFollowUps' must be a whole number/],
      [{ followUpNumber: 3, totalFollowUps: 2 }, /'totalFollowUps' \(2\) cannot be lower/],
    ];
    for (const [extra, message] of cases) {
      expect(() => parse(extra), JSON.stringify(extra)).toThrow(message);
      expect(() => parse(extra)).toThrow(FollowUpInputError);
    }
  });
  it("holds each text to its limit and never repeats the text in the error", () => {
    for (const [name, max] of Object.entries(FOLLOW_UP_LIMITS)) {
      expect(() => parse({ [name]: "x".repeat(max) })).not.toThrow();
      let message = "";
      try { parse({ [name]: "x".repeat(max + 1) }); } catch (e) { message = (e as Error).message; }
      expect(message).toBe(`'${name}' is too long: ${max + 1} characters, the limit is ${max}`);
    }
  });
});

describe("order and labels", () => {
  it("lists oldest first, then by number, then by when it was logged", () => {
    const rows = [
      { id: "d", sentAt: 2, followUpNumber: 2, createdAt: 9 },
      { id: "b", sentAt: 1, followUpNumber: 2, createdAt: 1 },
      { id: "c", sentAt: 2, followUpNumber: 2, createdAt: 5 },
      { id: "a", sentAt: 1, followUpNumber: 1, createdAt: 2 },
    ];
    expect(sortFollowUps(rows).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });
  it("says 1 of 2, or #1 with no total", () => {
    expect(followUpCount({ followUpNumber: 1, totalFollowUps: 2 })).toBe("1 of 2");
    expect(followUpCount({ followUpNumber: 1 })).toBe("#1");
  });
});

describe("status history", () => {
  it("records Follow Up like any other status", () => {
    const history = [{ status: "Applied", at: 1 }];
    expect(nextStatusHistory(history, "Applied", "Follow Up", 2)).toEqual([...history, { status: "Follow Up", at: 2 }]);
    expect(nextStatusHistory(history, "Follow Up", "Follow Up", 3)).toBeNull();
  });
});
