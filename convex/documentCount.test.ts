import { describe, expect, it } from "vitest";
import { documentsUsedSince, hasFreeAnswersUpdate } from "./documentCount";

const month = 1_000_000;

describe("documentsUsedSince", () => {
  it("counts generated resumes and cover letters created this month", () => {
    const resumes = [
      { fileId: "a", createdAt: month + 1 },
      { fileId: "b", createdAt: month - 1 },
      { createdAt: month + 5 },
    ];
    const letters = [{ fileId: "c", createdAt: month + 2 }];
    expect(documentsUsedSince(resumes, letters, month)).toBe(2);
  });

  it("counts each in-place rewrite this month as a document, even on an older resume", () => {
    const resumes = [
      { fileId: "a", createdAt: month - 10, rerunsAt: [month - 5, month + 3, month + 9] },
      { fileId: "b", createdAt: month + 1, rerunsAt: [month + 4] },
    ];
    expect(documentsUsedSince(resumes, [], month)).toBe(1 + 2 + 1);
  });

  it("does not count the free first answers update, and counts the second", () => {
    const generated = { fileId: "a", createdAt: month + 1 };
    // First update: recordResumeRerun sets freeUpdateUsedAt and adds no stamp.
    const afterFirst = { ...generated, freeUpdateUsedAt: month + 2 };
    expect(documentsUsedSince([afterFirst], [], month)).toBe(1);
    // Second update on the same resume adds a stamp, which counts.
    const afterSecond = { ...afterFirst, rerunsAt: [month + 3] };
    expect(documentsUsedSince([afterSecond], [], month)).toBe(2);
  });

  it("never counts a resume the user uploaded, even with a PDF made this month", () => {
    const resumes = [
      { fileId: "upload", createdAt: month + 1, uploaded: true },
      { fileId: "paste-with-file", createdAt: month + 2, uploaded: true },
      { fileId: "ai", createdAt: month + 3 },
    ];
    expect(documentsUsedSince(resumes, [], month)).toBe(1);
  });

  it("leaves old rows (no new fields) counted exactly as before", () => {
    const resumes = [
      { fileId: "a", createdAt: month + 1, rerunsAt: [month + 2] },
      { fileId: "b", createdAt: month + 4 },
    ];
    const letters = [{ fileId: "c", createdAt: month + 5 }];
    expect(documentsUsedSince(resumes, letters, month)).toBe(1 + 1 + 1 + 1);
  });
});

describe("hasFreeAnswersUpdate", () => {
  it("is free until the first update runs", () => {
    expect(hasFreeAnswersUpdate({})).toBe(true);
    expect(hasFreeAnswersUpdate({ freeUpdateUsedAt: month })).toBe(false);
  });

  it("gives an old row that was already updated (and charged) its free update next", () => {
    expect(hasFreeAnswersUpdate({ rerunsAt: [month] } as { freeUpdateUsedAt?: number })).toBe(true);
  });

  it("is not free while the resume is unknown", () => {
    expect(hasFreeAnswersUpdate(undefined)).toBe(false);
    expect(hasFreeAnswersUpdate(null)).toBe(false);
  });
});
