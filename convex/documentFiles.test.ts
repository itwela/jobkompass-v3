import { describe, expect, it } from "vitest";
import { attachableFileProblem, MAX_DOCUMENT_FILE_BYTES } from "./documentFiles";

describe("attachableFileProblem", () => {
  it("accepts a PDF up to 10 MB", () => {
    expect(attachableFileProblem({ size: 1234, contentType: "application/pdf" })).toBeNull();
    expect(attachableFileProblem({ size: MAX_DOCUMENT_FILE_BYTES, contentType: "application/pdf; charset=binary" })).toBeNull();
    // A browser that reports no type for the picked .pdf.
    expect(attachableFileProblem({ size: 10, contentType: "application/octet-stream" })).toBeNull();
    expect(attachableFileProblem({ size: 10 })).toBeNull();
  });

  it("refuses a missing, empty, oversized or non-PDF file", () => {
    expect(attachableFileProblem(null)).toBe("File not found");
    expect(attachableFileProblem({ size: 0, contentType: "application/pdf" })).toBe("File is empty");
    expect(attachableFileProblem({ size: MAX_DOCUMENT_FILE_BYTES + 1, contentType: "application/pdf" })).toMatch(/too large/);
    expect(attachableFileProblem({ size: 10, contentType: "text/html" })).toMatch(/PDF/);
    expect(attachableFileProblem({ size: 10, contentType: "image/svg+xml" })).toMatch(/PDF/);
  });
});
