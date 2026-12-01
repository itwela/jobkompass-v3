'use client'

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

// Both previews are drawn for the landing's 262px-square step panel and scaled to fit
// (JkScaleToFit), like the landing's own step mocks.

const SESSION: { pre: "$" | "✓" | ""; text: string; tone?: "out" }[] = [
  { pre: "$", text: 'jk jobs add --company "Anthropic"' },
  { pre: "", text: '  --title "Engineer"' },
  { pre: "✓", text: "job added · k97f05pq" },
  { pre: "$", text: "jk resumes add --job-id k97f05pq" },
  { pre: "✓", text: "resume generated · Anthropic.pdf" },
  { pre: "$", text: "jk jobs list --status Interested" },
  { pre: "", text: "[ 1 job ] Anthropic · Engineer", tone: "out" },
];

/** The landing's terminal block, at step-card size (roadmap "jk CLI" card). */
export function CliMock() {
  return (
    <div className="h-full">
      <div className="flex h-[46px] items-center gap-[5px] border-b border-border px-[18px]">
        <span className="size-2 rounded-full bg-destructive" />
        <span className="size-2 rounded-full bg-warn" />
        <span className="size-2 rounded-full bg-ok" />
        <span className="ml-[19px] font-mono text-[9.5px] font-medium text-subtle-foreground">~/job-search</span>
      </div>
      <ul className="px-[18px] pt-[19px] font-mono text-[10px] leading-[23px]">
        {SESSION.map((l, i) => (
          <li key={i} className="flex whitespace-pre">
            <span className={cn("w-3.5 shrink-0 font-medium", l.pre === "✓" ? "text-ok" : "text-subtle-foreground")}>{l.pre}</span>
            <span className={cn("truncate", l.pre === "✓" ? "text-ok" : l.tone === "out" ? "text-bar-3" : "text-foreground")}>{l.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SAMPLE_SECTIONS: { title: string; lines: (string | [string, string])[] }[] = [
  {
    title: "Experience",
    lines: [
      ["Data Analyst, Lakeshore Health Partners", "Jun 2022 - Present"],
      "•  Built 14 Tableau dashboards on clinic wait times and staffing",
      "•  Wrote SQL pipelines over 40M patient-visit records in Snowflake",
      "•  Designed and analyzed 8 A/B tests on appointment reminders",
      ["Junior Data Analyst, Brightfield Supply Co.", "Jul 2020 - May 2022"],
      "•  Forecasting and inventory reporting for regional operations",
      ["Operations Intern, Maple Street Market", "Jun 2019 - Aug 2019"],
    ],
  },
  { title: "Education", lines: [["B.S. Economics, University of Illinois Chicago", "2016 - 2020"]] },
  { title: "Skills", lines: ["SQL, Python (pandas), R, Tableau, Snowflake, Excel, A/B testing"] },
];

/**
 * Taylor Brooks, the fictional sample candidate from the promo ads, as a small page. Laid
 * out at 400px wide in print sizes and scaled down, so the text is real text.
 */
function SamplePage({ width }: { width: number }) {
  const k = width / 400;
  return (
    <div className="overflow-hidden rounded-[3px] bg-paper-warm" style={{ width, height: width * 11 / 8.5 }}>
      <div className="origin-top-left font-serif text-paper-foreground" style={{ width: 400, transform: `scale(${k})` }}>
        <p className="pt-[22px] text-center text-[21px] font-bold leading-[24px]">Taylor Brooks</p>
        <p className="mt-[3px] text-center text-[8.4px]">Chicago, IL | taylor.brooks@example.com | (555) 014-2290</p>
        <div className="mt-[14px] px-[28px]">
          {SAMPLE_SECTIONS.map((s) => (
            <div key={s.title} className="mb-[12px]">
              <p className="border-b-[0.6px] border-current pb-[1px] text-[9px] font-bold uppercase leading-[11px]">{s.title}</p>
              <div className="mt-[6px] space-y-[2.5px] text-[8.8px] leading-[11px]">
                {s.lines.map((l, i) =>
                  Array.isArray(l) ? (
                    <p key={i} className="flex justify-between gap-2 text-[9px] font-bold"><span>{l[0]}</span><span className="shrink-0 font-normal">{l[1]}</span></p>
                  ) : (
                    <p key={i}>{l}</p>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The free formatter: the sample resume, the template picker and the PDF button. */
export function FormatterMock() {
  return (
    <div className="h-full px-[18px] pt-[26px]">
      <p className="font-mono text-[9px] uppercase tracking-[1.6px] text-subtle-foreground">Free formatter</p>
      <div className="mt-[16px] flex gap-[14px]">
        <SamplePage width={128} />
        <div className="min-w-0 flex-1 pt-[4px]">
          <p className="font-mono text-[8.5px] uppercase tracking-[1.4px] text-subtle-foreground">Template</p>
          <ul className="mt-[8px] space-y-2">
            {["Jake", "Joseph", "Mar"].map((name, i) => (
              <li
                key={name}
                className={cn(
                  "flex h-[26px] items-center justify-between rounded-full px-3 text-[11px] font-medium",
                  i === 0 ? "border-[1.4px] border-bar-4 bg-muted text-foreground" : "border border-input bg-card text-muted-foreground",
                )}
              >
                {name}
                {i === 0 && <Check className="size-3 text-bar-4-ink" strokeWidth={2.2} />}
              </li>
            ))}
          </ul>
          <p className="mt-[20px] flex h-[30px] items-center justify-center rounded-full bg-primary text-[11px] font-medium text-primary-foreground">Download PDF</p>
        </div>
      </div>
    </div>
  );
}
