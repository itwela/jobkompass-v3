import { describe, expect, it } from "vitest";
import {
  documentsUsedSince,
  effectiveDocumentsUsed,
  hasFreeAnswersUpdate,
  isDocumentLimitError,
  isTailoredResume,
  ledgerCounts,
  monthStartOf,
  qualifiesForFreeAnswersUpdate,
} from "./documentCount";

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

describe("usage ledger counting", () => {
  const now = month + 10_000;

  it("counts confirmed rows this month and live holds, never free claims", () => {
    const rows = [
      { at: month + 1 },
      { at: month - 1 }, // last month
      { at: month + 2, pendingUntil: now + 1 }, // held
      { at: month + 3, pendingUntil: now - 1 }, // expired hold
      { at: month + 4, free: true, pendingUntil: now + 1 }, // free answers update claim
    ];
    expect(ledgerCounts(rows, month, now)).toEqual({ confirmed: 1, pending: 1 });
  });

  it("takes the larger of ledger and live rows, plus holds", () => {
    // Switch-over month: documents made before the ledger still count.
    expect(effectiveDocumentsUsed({ live: 2, confirmed: 0, pending: 0 })).toBe(2);
    // A deleted document leaves the ledger as it was.
    expect(effectiveDocumentsUsed({ live: 0, confirmed: 2, pending: 0 })).toBe(2);
    expect(effectiveDocumentsUsed({ live: 1, confirmed: 1, pending: 1 })).toBe(2);
  });

  it("computes the month start the way every quota check always has", () => {
    const d = new Date(2026, 11, 20, 15, 30);
    expect(monthStartOf(d.getTime())).toBe(new Date(2026, 11, 1, 0, 0, 0, 0).getTime());
  });
});

describe("qualifiesForFreeAnswersUpdate", () => {
  const tailored = { tailoredFrom: { baseResumeId: "b" } };

  it("only a tailored resume the AI wrote gets the free update", () => {
    expect(qualifiesForFreeAnswersUpdate(tailored)).toBe(true);
    expect(qualifiesForFreeAnswersUpdate({ tailoring: { baseResumeId: "b" } })).toBe(true);
    expect(qualifiesForFreeAnswersUpdate({})).toBe(false);
    expect(qualifiesForFreeAnswersUpdate({ ...tailored, uploaded: true })).toBe(false);
    expect(qualifiesForFreeAnswersUpdate({ ...tailored, freeUpdateUsedAt: month })).toBe(false);
    expect(qualifiesForFreeAnswersUpdate(null)).toBe(false);
  });

  it("isTailoredResume reads either marker", () => {
    expect(isTailoredResume({ tailoredFrom: { baseResumeId: "b" } })).toBe(true);
    expect(isTailoredResume({ tailoring: {} })).toBe(false);
  });
});

describe("isDocumentLimitError", () => {
  it("recognises the save's limit error by its data code", () => {
    expect(isDocumentLimitError({ data: { code: "document_limit", used: 2, limit: 2 } })).toBe(true);
    expect(isDocumentLimitError(new Error("Document limit reached"))).toBe(false);
    expect(isDocumentLimitError(null)).toBe(false);
  });
});
