import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("convex/react", () => ({ useQuery: () => undefined }));

import JkFreeQueuePanel, { clockRows, type FreeQueuePanelProps } from "./jkFreeQueuePanel";

const noop = () => {};
const NOW = 1_000_000;

function render(view: FreeQueuePanelProps["view"], extra: Partial<FreeQueuePanelProps> = {}) {
  const html = renderToStaticMarkup(
    <JkFreeQueuePanel view={view} now={NOW} templateName="Jake" canRetry onLeave={noop} onBack={noop} onRetry={noop} {...extra} />,
  );
  // Text only, so assertions read like the page.
  return html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\u00a0|&nbsp;/g, " ").replace(/\s+/g, " ");
}

describe("clockRows", () => {
  it("draws 07:42 as 7 rows: four 5-wide digits, a 1-wide colon, one gap column between", () => {
    const rows = clockRows("07:42");
    expect(rows).toHaveLength(7);
    expect(rows.every((r) => r.length === 5 * 4 + 1 + 4)).toBe(true);
    // The colon is the middle column, lit on rows 3 and 5.
    expect(rows.map((r) => r[12]).join("")).toBe("0010100");
    // Gap columns stay unlit.
    for (const c of [5, 11, 13, 19]) expect(rows.every((r) => r[c] === "0")).toBe(true);
  });
});

describe("JkFreeQueuePanel", () => {
  it("shows the place in line with a live wait and a way out", () => {
    const text = render({ phase: "inLine", deadline: NOW + 7 * 60_000 + 42_000, joinedAt: NOW - 60_000 });
    expect(text).toContain("You're in line");
    expect(text).toContain("starts on its own in about 8 min");
    expect(text).toContain("Your resume stays in this browser");
    expect(text).toContain("Leave the line");
    expect(text).not.toMatch(/too many/i);
  });

  it("says it is starting once the timer runs out", () => {
    const text = render({ phase: "inLine", deadline: NOW - 1, joinedAt: NOW - 60_000 });
    expect(text).toContain("It's your turn");
    expect(text).toContain("Starting your resume in the Jake template");
  });

  it("explains a second place in line is not possible", () => {
    const text = render({ phase: "alreadyInLine", deadline: NOW + 5 * 60_000 });
    expect(text).toContain("You already have a resume in line");
    expect(text).toContain("It starts in about 5 min in the tab where you joined");
    expect(text).toContain("Back to your template");
  });

  it("covers a used ticket and an expired spot", () => {
    expect(render({ phase: "ticketUsed" })).toContain("Another tab already used this place in line");
    expect(render({ phase: "expired" })).toContain("Try again");
    expect(render({ phase: "expired" }, { canRetry: false })).toContain("Start over");
  });
});
