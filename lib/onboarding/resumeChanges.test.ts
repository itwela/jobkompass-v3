import { describe, expect, it } from "vitest";
import { describeResumeChanges } from "./resumeChanges";

const base: any = {
  experience: [{ company: "Acme", details: ["Built search", "Fixed billing"] }],
  projects: [{ name: "CLI", description: "A CLI", details: ["Wrote parser", "Shipped v1"] }],
};

describe("describeResumeChanges bullets", () => {
  it("says reordered when the same bullets moved", () => {
    const tailored: any = {
      experience: [{ company: "Acme", details: ["Fixed billing", "Built search"] }],
      projects: [{ name: "CLI", description: "A CLI", details: ["Shipped v1", "Wrote parser"] }],
    };
    const { changes, marks } = describeResumeChanges(base, tailored, { role: "SWE" });
    expect(changes.map((c) => c.note)).toEqual(["The most relevant Acme work on top", "The most relevant work on top"]);
    expect(marks.experience).toEqual([0]);
    expect(marks.projects).toEqual([0]);
  });

  it("says rewritten when bullet text changed", () => {
    const tailored: any = {
      experience: [{ company: "Acme", details: ["Built search used by 2k people", "Fixed billing"] }],
      projects: [{ name: "CLI", description: "A CLI", details: ["Wrote a parser in Rust", "Shipped v1"] }],
    };
    const { changes } = describeResumeChanges(base, tailored, { role: "SWE" });
    expect(changes.map((c) => c.note)).toEqual(["Acme bullets rewritten for SWE", "Described for this role"]);
  });

  it("says nothing when nothing changed", () => {
    expect(describeResumeChanges(base, base, { role: "SWE" }).changes).toEqual([]);
  });
});

describe("describeResumeChanges with a length budget", () => {
  const long: any = {
    experience: [
      { company: "Acme", title: "Engineer", details: ["Built search", "Fixed billing", "Ran standups", "Wrote docs"] },
      { company: "Shop", title: "Cashier", details: ["Handled the register"] },
      { company: "Initech", title: "Engineer", details: ["Shipped the API", "Cut latency"] },
    ],
  };

  it("matches items by identity after a job is left out, and a trim alone is not a rewrite", () => {
    const tailored: any = {
      experience: [
        { company: "Acme", title: "Engineer", details: ["Built search", "Fixed billing"] },
        { company: "Initech", title: "Engineer", details: ["Shipped the API", "Cut latency"] },
      ],
    };
    const { changes, marks } = describeResumeChanges(long, tailored, {
      role: "SWE",
      length: { pages: 2, trimmed: { items: [{ section: "experience", name: "Shop" }], bullets: 3 } },
    });
    // Initech (index 1 now, 2 in the base) is unchanged, so only Acme is marked.
    expect(marks.experience).toEqual([0]);
    expect(changes).toEqual([
      { section: "experience", title: "Experience", note: "The most relevant Acme work on top" },
      { section: "length", title: "Trimmed for length", note: "Kept to 2 pages: left out Shop (1 role) and 3 lower-match bullets" },
    ]);
  });

  it("names a few trimmed jobs and projects, then counts the rest", () => {
    const { changes } = describeResumeChanges(long, long, {
      role: "SWE",
      length: {
        pages: 1,
        trimmed: {
          items: [
            ...["A", "B", "C", "D", "E"].map((name) => ({ section: "experience" as const, name })),
            { section: "projects" as const, name: "CLI" },
          ],
          bullets: 1,
        },
      },
    });
    expect(changes).toEqual([
      { section: "length", title: "Trimmed for length", note: "Kept to one page: left out A, B, C and 2 more (5 roles), 1 project (CLI) and 1 lower-match bullet" },
    ]);
  });

  it("reports content nobody chose to cut on its own line, never as a length trim", () => {
    const { changes } = describeResumeChanges(long, long, {
      role: "SWE",
      length: {
        pages: 2,
        trimmed: { items: [], bullets: 0 },
        lost: { items: [{ section: "experience", name: "Initech" }], bullets: [{ section: "experience", name: "Acme", count: 2 }] },
      },
    });
    expect(changes).toEqual([
      { section: "missing", title: "Missing from this copy", note: "Not trimmed for length, check before sending: Initech and 2 bullets from Acme" },
    ]);
  });

  it("says nothing about length when nothing was trimmed", () => {
    expect(describeResumeChanges(long, long, { role: "SWE", length: { pages: 2, trimmed: { items: [], bullets: 0 } } }).changes).toEqual([]);
  });
});
