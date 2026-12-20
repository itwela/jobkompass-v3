import { describe, expect, it } from "vitest";
import { checkedLink, checkedOptionalLink, linkOrEmpty } from "./linkSafety";

describe("checkedLink", () => {
  it("keeps http(s) links and empty", () => {
    expect(checkedLink("https://jobs.example.com/1?a=b")).toBe("https://jobs.example.com/1?a=b");
    expect(checkedLink("http://example.com")).toBe("http://example.com");
    expect(checkedLink("  HTTPS://Example.com/x  ")).toBe("HTTPS://Example.com/x");
    expect(checkedLink("")).toBe("");
    expect(checkedLink("   ")).toBe("");
  });

  it("adds https:// to a link typed without a scheme", () => {
    expect(checkedLink("linkedin.com/jobs/view/1")).toBe("https://linkedin.com/jobs/view/1");
    expect(checkedLink("www.example.com:8080/x")).toBe("https://www.example.com:8080/x");
  });

  it("refuses script and other non-web schemes in every spelling a browser runs", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "  javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "\u0001javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "mailto:a@b.c",
      "/relative/path",
      "//evil.example.com",
      "https://",
    ]) {
      expect(() => checkedLink(bad), bad).toThrow(/http/);
    }
  });

  it("stores no link for placeholder text instead of failing the save", () => {
    expect(checkedLink("N/A")).toBe("");
    expect(checkedLink("none")).toBe("");
  });

  it("leaves an update without a link alone", () => {
    expect(checkedOptionalLink(undefined)).toBeUndefined();
    expect(() => checkedOptionalLink("javascript:void(0)")).toThrow();
  });
});

describe("linkOrEmpty", () => {
  it("drops an unsafe server-derived link instead of failing", () => {
    expect(linkOrEmpty("chrome://extensions")).toBe("");
    expect(linkOrEmpty("https://x.com/job\nmore snippet")).toBe("");
    expect(linkOrEmpty("https://x.com/job")).toBe("https://x.com/job");
  });
});
