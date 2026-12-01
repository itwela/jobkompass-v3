'use client'

import { cn } from "@/lib/utils";
import JkPublicHeader from "../jkPublicHeader";
import JkArt from "../jkArt";
import JkFooter from "../jkFooter";
import JkEnter from "../jkEnter";
import JkPlanCards from "../jkPlanCards";
import JkScaleToFit from "../jkScaleToFit";
import JkGetStartedButton from "../jkGetStartedButton";
import { JkTick, jkToneText } from "../jkBars";
import { useJkPlanActions } from "../jkPricing";
import { useOnScreen } from "../jk-landing/jkLandingShell";
import { SaveMock, TrackMock } from "../jk-landing/jkLandingSteps";
import { CliMock, FormatterMock } from "./jkRoadmapPreviews";
import {
  AHEAD, DOT_GLYPHS, ERAS, GLANCE, HERO, HISTORY_HEADING, LIVE_TODAY, MONTHS, PLANS_HEADING, ROADMAP_UPDATED,
  STAGES, SURFACES, YOU_ARE_HERE, type Milestone, type RoadmapTone, type SurfacePreview,
} from "./jkRoadmapData";

// Built from the FigCraft frame "Roadmap (Dec 1 2026)" (1440 wide, 120px margins = the
// landing's 1248px container). Phone layouts are this page's own, not the desktop shrunk.

const BG_TONE = ["bg-bar-1", "bg-bar-2", "bg-bar-3", "bg-bar-4"] as const;
const tone = (t: RoadmapTone) => ({ "--tone": `var(--bar-${t})` }) as React.CSSProperties;
const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1248px] px-5 sm:px-6", className)}>{children}</div>;
}

/** Big section heading with an optional mono label on the right (desktop). */
function Heading({ id, title, eyebrow, size = "lg" }: { id: string; title: string; eyebrow?: string; size?: "lg" | "md" }) {
  return (
    <div className="jk-enter flex items-end justify-between gap-6" style={at(0)}>
      <h2
        id={id}
        className={cn(
          "font-medium text-foreground",
          size === "lg"
            ? "text-[34px] leading-10 tracking-[-0.8px] md:text-[44px] md:leading-[50px] lg:text-[52px] lg:leading-[62px] lg:tracking-[-1px]"
            : "text-[30px] leading-9 tracking-[-0.6px] lg:text-[34px] lg:leading-10",
        )}
      >
        {title}
      </h2>
      {eyebrow && <p className="jk-eyebrow mb-2 hidden shrink-0 text-subtle-foreground sm:block">{eyebrow}</p>}
    </div>
  );
}

// ─── Hero ────────────────────────────────────────────────────────────────────

function Hero() {
  return (
    <section data-enter className="relative isolate" aria-labelledby="roadmap-heading">
      {/* The captain's desk: a band behind the header on phones, the right half on desktop. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[250px] overflow-hidden sm:h-[340px] lg:left-auto lg:h-auto lg:w-[57%] lg:max-w-[1100px] lg:aspect-[1672/941]">
        <JkArt name="papers" fade="none" position="center 40%" />
        <div className="absolute inset-0 bg-background/40 lg:bg-background/30" />
        <div className="absolute inset-x-0 bottom-0 h-[72%] bg-gradient-to-b from-transparent to-background lg:h-[55%]" />
        <div className="absolute inset-y-0 left-0 hidden w-[56%] bg-gradient-to-r from-background to-transparent lg:block" />
      </div>
      <Container className="pt-[196px] sm:pt-[250px] lg:pt-[196px]">
        <p className="jk-enter jk-eyebrow flex items-center gap-2.5 text-subtle-foreground" style={at(0)}>
          <JkTick tone={3} className="h-3.5" />
          {HERO.eyebrow}
        </p>
        <h1
          id="roadmap-heading"
          style={at(1)}
          className="jk-enter mt-5 text-[40px] font-medium leading-[46px] tracking-[-1px] text-foreground max-[359px]:text-[34px] max-[359px]:leading-10 sm:text-[56px] sm:leading-[62px] sm:tracking-[-1.4px] lg:mt-[22px] lg:text-[68px] lg:leading-[78px] lg:tracking-[-1.8px]"
        >
          {HERO.title[0]} <br />{HERO.title[1]}
        </h1>
        <p style={at(2)} className="jk-enter mt-5 max-w-[660px] text-pretty text-base leading-[25px] text-muted-foreground lg:mt-[44px] lg:text-[19px] lg:leading-[29.5px]">
          {HERO.lead}
        </p>
        {/* One fact per line on phones (a wrapped row would start a line with a dot); one row from 640. */}
        <ul style={at(3)} className="jk-enter mt-8 flex flex-col items-start gap-y-2 font-mono text-[11px] font-medium uppercase tracking-[1.6px] text-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 lg:mt-[62px] lg:text-xs">
          {HERO.facts.map((f, i) => (
            <li key={f} className="flex items-center gap-3">
              {i > 0 && <span aria-hidden className="hidden size-[4.4px] rounded-full bg-border-strong sm:block" />}
              {f}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ─── At a glance ─────────────────────────────────────────────────────────────

/** A dotted rule: 2px dots on an 11px pitch, the frame's "2 9" dash. */
const DOTTED_X = "bg-[repeating-linear-gradient(90deg,var(--border-strong)_0_2px,transparent_2px_11px)]";
const DOTTED_Y = "bg-[repeating-linear-gradient(180deg,var(--border-strong)_0_2px,transparent_2px_11px)]";

function GlanceNode({ t, here }: { t: RoadmapTone; here?: boolean }) {
  return (
    <span className="relative flex size-[26px] items-center justify-center rounded-full bg-card">
      {here && <span aria-hidden className="absolute -inset-2 rounded-full border-[1.2px] border-foreground bg-card" />}
      <span className={cn("relative size-[18px] rounded-full", BG_TONE[t - 1])} />
    </span>
  );
}

function Glance() {
  return (
    <section data-enter aria-label="The route at a glance">
      <Container className="mt-14 lg:mt-[105px]">
        <div style={{ ...tone(2), ...at(0) }} className="jk-enter jk-step-glow jk-glow-soft rounded-[28px] border px-6 py-8 min-[900px]:px-14 min-[900px]:pb-11 min-[900px]:pt-[50px]">
          {/* Wide: four columns on one line. */}
          <ol className="hidden grid-cols-4 min-[900px]:grid">
            {GLANCE.map((g, i) => (
              <li key={g.title} className="relative pr-8">
                <p className={cn("jk-eyebrow h-[15px] text-[11px] font-semibold text-foreground", !g.here && "invisible")}>You are here</p>
                <div className="relative mt-[21px] flex h-[26px] items-center">
                  {/* The line to the next node: walked so far, dotted from here on. */}
                  <span aria-hidden className={cn("absolute left-[13px] top-1/2 h-[2px] -translate-y-1/2", i === 3 ? "-right-8" : "-right-[45px]", i === 0 ? "bg-border-strong" : DOTTED_X)} />
                  <GlanceNode t={g.tone} here={g.here} />
                </div>
                <p className={cn("jk-eyebrow mt-[30px] text-[11px] font-semibold", jkToneText(g.tone))}>{g.when}</p>
                <h3 className="mt-[13px] text-[22px] font-medium leading-7 text-foreground">{g.title}</h3>
                <p className="mt-[9px] text-[15.5px] leading-[23px] text-muted-foreground">{g.body}</p>
              </li>
            ))}
          </ol>
          {/* Narrow: the same route, top to bottom. */}
          <ol className="min-[900px]:hidden">
            {GLANCE.map((g, i) => (
              <li key={g.title} className="relative flex gap-5 pb-8 last:pb-0">
                {i < GLANCE.length - 1 && (
                  <span aria-hidden className={cn("absolute bottom-0 left-[12px] top-[26px] w-[2px]", i === 0 ? "bg-border-strong" : DOTTED_Y)} />
                )}
                <div className="shrink-0 pt-0.5"><GlanceNode t={g.tone} here={g.here} /></div>
                <div className="min-w-0 pt-1">
                  {g.here && <p className="jk-eyebrow mb-1.5 text-[10.5px] font-semibold text-foreground">You are here</p>}
                  <p className={cn("jk-eyebrow text-[10.5px] font-semibold", jkToneText(g.tone))}>{g.when}</p>
                  <h3 className="mt-2 text-xl font-medium leading-6 text-foreground">{g.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-[22px] text-muted-foreground">{g.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  );
}

// ─── Live today ──────────────────────────────────────────────────────────────

const PREVIEW: Record<SurfacePreview, React.ReactNode> = {
  jobs: <TrackMock />,
  save: <SaveMock />,
  cli: <CliMock />,
  formatter: <FormatterMock />,
};

function SurfaceCard({ s, i }: { s: (typeof SURFACES)[number]; i: number }) {
  const ref = useOnScreen<HTMLLIElement>();
  return (
    <li ref={ref} style={{ ...tone(s.tone), ...at(i + 2) }} className="jk-enter jk-step jk-step-glow jk-glow-soft flex flex-col rounded-[24px] border p-2">
      {/* The 262px mocks scale with the card, like the landing's step cards. */}
      <div aria-hidden className="aspect-square w-full overflow-hidden rounded-[20px] border border-border bg-background">
        <JkScaleToFit base={262}>{PREVIEW[s.preview]}</JkScaleToFit>
      </div>
      <div className="px-4 pb-6 pt-[30px]">
        <h3 className="flex items-center gap-[11px] text-[19px] font-medium leading-6 text-foreground">
          <JkTick tone={s.tone} className="h-4" />
          {s.title}
        </h3>
        <p className="mt-[11px] text-[14.5px] leading-[22px] text-muted-foreground">{s.body}</p>
      </div>
    </li>
  );
}

function LiveToday() {
  return (
    <section data-enter aria-labelledby="live-heading">
      <Container className="mt-20 lg:mt-[110px]">
        <Heading id="live-heading" title={LIVE_TODAY.title} />
        <p style={at(1)} className="jk-enter mt-4 max-w-[780px] text-pretty text-base leading-[25px] text-muted-foreground lg:mt-5 lg:text-[19px] lg:leading-[29.5px]">
          {LIVE_TODAY.lead}
        </p>
        <ul className="mt-9 grid gap-4 min-[560px]:grid-cols-2 lg:mt-11 lg:grid-cols-4">
          {SURFACES.map((s, i) => <SurfaceCard key={s.title} s={s} i={i} />)}
        </ul>
      </Container>
    </section>
  );
}

// ─── Plans ───────────────────────────────────────────────────────────────────

function Plans() {
  const actions = useJkPlanActions("pricing");
  return (
    <section data-enter aria-labelledby="plans-heading">
      <Container className="mt-20 lg:mt-[96px]">
        <Heading id="plans-heading" title={PLANS_HEADING.title} eyebrow={PLANS_HEADING.eyebrow} size="md" />
        <JkPlanCards actions={actions} align="start" enterFrom={1} className="mt-7 lg:mt-[34px]" />
      </Container>
    </section>
  );
}

// ─── How we got here ─────────────────────────────────────────────────────────

const MAX_COMMITS = Math.max(...MONTHS.map((m) => m.commits));

function CommitChart() {
  return (
    <figure style={at(1)} className="jk-enter mt-10 lg:mt-[52px]" aria-label="Commits per month, March 2025 to November 2026">
      <div className="flex h-[124px] items-end border-b border-border lg:h-[160px]">
        {MONTHS.map((m) => (
          <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end">
            {m.commits > 0 && (
              <span className="mb-1.5 font-mono text-[9px] font-medium leading-none text-muted-foreground min-[480px]:text-[10px] lg:mb-[9px] lg:text-xs">{m.commits}</span>
            )}
            <span
              className={cn("w-[62%] rounded-[3px] lg:rounded-[4px]", m.commits > 0 ? BG_TONE[m.era] : "h-[2px] bg-input")}
              style={m.commits > 0 ? { height: `max(4px, ${(m.commits / MAX_COMMITS) * 100}% - 24px)` } : undefined}
            />
          </div>
        ))}
      </div>
      <div className="flex pb-6 lg:pb-7">
        {MONTHS.map((m) => (
          <div key={m.month} className="relative flex-1 text-center">
            <p className="mt-2 font-mono text-[9px] text-subtle-foreground min-[480px]:text-[11px] lg:mt-[13px]">{"JFMAMJJASOND"[Number(m.month.slice(5)) - 1]}</p>
            {(m.month === "2025-03" || m.month === "2026-01") && (
              <p className="absolute left-[19%] top-full -mt-1 whitespace-nowrap font-mono text-[9px] text-muted-foreground min-[480px]:text-[11px] lg:mt-0">{m.month.slice(0, 4)}</p>
            )}
          </div>
        ))}
      </div>
    </figure>
  );
}

function MilestoneRow({ m, t }: { m: Milestone; t: RoadmapTone }) {
  const rule = m.kind === "rule";
  return (
    <li className={cn("relative grid grid-cols-[1fr] lg:grid-cols-[86px_1fr] lg:gap-x-[78px]", rule ? "pb-[70px]" : "pb-10 last:pb-0")}>
      {/* Date, right-aligned against the rail (desktop); above the title on phones. */}
      <p className="hidden pt-[5px] text-right font-mono text-xs font-medium tracking-[1px] text-muted-foreground lg:block">{m.date.toUpperCase()}</p>
      {/* The dot sits on the rail: 120px into this column on desktop, at the left edge on phones. */}
      <span aria-hidden className={cn("absolute left-px flex size-[18px] -translate-x-1/2 items-center justify-center rounded-full bg-background lg:left-[120px] lg:top-1", rule ? "top-[17px]" : "top-[-1px]")}>
        <span className={cn("size-3 rounded-full", m.kind === "paid" ? "bg-plan" : BG_TONE[t - 1])} />
      </span>
      <div
        style={rule ? tone(4) : undefined}
        className={cn("min-w-0 pl-5 lg:pl-0", rule && "jk-step-glow jk-glow-soft relative ml-5 rounded-[18px] border py-[18px] pr-5 lg:-ml-[22px] lg:-mt-[18px] lg:pb-[30px] lg:pl-[22px] lg:pr-14")}
      >
        <p className="font-mono text-[11px] font-medium tracking-[1px] text-muted-foreground lg:hidden">{m.date.toUpperCase()}</p>
        <h4 className={cn("mt-1 text-lg font-medium leading-6 text-foreground lg:mt-0 lg:text-xl lg:leading-[26px]", rule && "pr-20 lg:pr-24")}>{m.title}</h4>
        <p className="mt-1.5 max-w-[610px] text-[15px] leading-[23px] text-muted-foreground lg:mt-[7px] lg:text-[16.5px] lg:leading-[25.6px]">{m.body}</p>
        {rule && <span className="jk-eyebrow absolute right-4 top-4 rounded-full bg-bar-4/15 px-2 py-[3px] text-[9px] font-bold text-bar-4-ink lg:right-6">Our rule</span>}
      </div>
    </li>
  );
}

function History() {
  return (
    <section data-enter aria-labelledby="history-heading">
      <Container className="mt-24 lg:mt-[120px]">
        <Heading id="history-heading" title={HISTORY_HEADING.title} eyebrow={HISTORY_HEADING.eyebrow} />
        <CommitChart />

        <div className="relative mt-16 lg:mt-[86px]">
          {/* One rail through every era: 520px in on desktop, beside the era header on tablets, at the left on phones. */}
          <span aria-hidden className="absolute bottom-[112px] left-0 top-[10px] w-[2px] bg-input md:left-[264px] lg:left-[520px] lg:-translate-x-1/2" />
          {ERAS.map((era, ei) => {
            const t = (ei + 1) as RoadmapTone;
            return (
              <div key={era.title} data-enter className="relative pb-[70px] md:grid md:grid-cols-[240px_1fr] md:gap-x-6 lg:grid-cols-[400px_1fr] lg:gap-x-0">
                <div className="pl-5 md:pl-0">
                  <p className="jk-enter jk-eyebrow flex items-center gap-2.5 text-subtle-foreground" style={at(0)}>
                    <JkTick tone={t} className="h-3.5" />
                    {era.when}
                  </p>
                  <h3 style={at(1)} className="jk-enter mt-4 max-w-[330px] text-balance text-[28px] font-medium leading-[33px] tracking-[-0.5px] text-foreground lg:mt-[22px] lg:max-w-[280px] lg:text-[32px] lg:leading-[38px]">{era.title}</h3>
                  <p style={at(2)} className="jk-enter mt-3 max-w-[330px] text-[15px] leading-[23px] text-muted-foreground lg:mt-[14px] lg:text-[16.5px] lg:leading-[25.6px]">{era.blurb}</p>
                  <div style={at(3)} className={cn("jk-enter -ml-2.5 mt-4 w-[200px] lg:mt-6", era.milestones.length > 2 && "sm:w-[240px] lg:w-[min(330px,100%)]")}>
                    <JkArt name={era.art} variant="spot" />
                  </div>
                </div>
                <ol style={at(2)} className="jk-enter mt-6 md:mt-0">
                  {era.milestones.map((m, mi) => <MilestoneRow key={`${m.date}-${mi}`} m={m} t={t} />)}
                </ol>
              </div>
            );
          })}
          {/* Where the rail ends: today. */}
          <div className="relative h-[112px]">
            <span aria-hidden className={cn("absolute left-0 top-0 h-[70px] w-[2px] md:left-[264px] lg:left-[520px] lg:-translate-x-1/2", DOTTED_Y)} />
            <div className="absolute left-0 top-[78px] flex -translate-x-[14px] items-center gap-4 md:left-[264px] lg:left-[520px] lg:-translate-x-[15px]">
              <span aria-hidden className="flex size-[30px] items-center justify-center rounded-full border-[1.2px] border-foreground">
                <span className="size-3.5 rounded-full bg-foreground" />
              </span>
              <p className="jk-eyebrow text-xs font-semibold text-foreground">{YOU_ARE_HERE}</p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

// ─── What comes next ─────────────────────────────────────────────────────────

function DotWord({ word, t }: { word: string; t: RoadmapTone }) {
  const glyphs = word.split("").map((ch) => DOT_GLYPHS[ch]);
  // One blank column between letters, as in the frame (5 + 1 + 5 ...).
  const cols = glyphs.length * 6 - 1;
  return (
    <div role="img" aria-label={word} className="grid w-fit gap-[3px] lg:gap-[4.2px]" style={{ gridTemplateColumns: `repeat(${cols}, auto)` }}>
      {Array.from({ length: 7 }, (_, r) =>
        Array.from({ length: cols }, (_, c) => {
          const g = glyphs[Math.floor(c / 6)];
          const on = c % 6 < 5 && g[r][c % 6] === "1";
          return <span key={`${r}-${c}`} className={cn("size-[7px] rounded-full lg:size-[9.8px]", on ? BG_TONE[t - 1] : "bg-border")} />;
        }),
      )}
    </div>
  );
}

function StageCard({ s, last }: { s: (typeof STAGES)[number]; last: boolean }) {
  return (
    <li className="relative">
      <div style={tone(s.tone)} className="jk-step-glow jk-glow-soft rounded-[28px] border p-6 sm:p-10 min-[1180px]:grid min-[1180px]:grid-cols-[280px_300px_1fr] min-[1180px]:p-14">
        <div>
          <DotWord word={s.word} t={s.tone} />
          <p className={cn("jk-eyebrow mt-5 text-[11px] font-semibold min-[1180px]:mt-[38px]", jkToneText(s.tone))}>{s.label}</p>
        </div>
        <div className="mt-7 min-[760px]:grid min-[760px]:grid-cols-[minmax(0,300px)_1fr] min-[760px]:gap-12 min-[1180px]:contents">
          <div className="min-[1180px]:pt-[4px]">
            <h3 className="text-balance text-2xl font-medium leading-[30px] tracking-[-0.5px] text-foreground lg:text-[28px] lg:leading-[34px] lg:tracking-[-0.6px] min-[1180px]:max-w-[270px]">{s.title}</h3>
            <p className="mt-3 text-[15px] leading-[23px] text-muted-foreground lg:mt-[18px] lg:text-[15.5px] lg:leading-6">{s.body}</p>
          </div>
          <ul className="mt-7 min-[760px]:mt-0 min-[1180px]:ml-12">
            {s.items.map((it) => (
              <li key={it} className="flex gap-[17px] border-b border-border py-4 first:pt-0 last:border-0 last:pb-0">
                <span aria-hidden className={cn("mt-[4px] h-4 w-[3px] shrink-0 rounded-full", BG_TONE[s.tone - 1])} />
                <span className="text-[15px] leading-[23px] text-foreground lg:text-[15.5px]">{it}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {!last && <span aria-hidden className={cn("absolute left-[96px] top-full h-10 w-[2px]", DOTTED_Y)} />}
    </li>
  );
}

function Ahead() {
  return (
    <section data-enter className="relative isolate" aria-labelledby="ahead-heading">
      {/* The lighthouse, full bleed. It grows past 1440 but is cropped from the sky, so the water stays in view. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[min(56.3vw,810px)] overflow-hidden max-lg:h-[max(56.3vw,320px)]">
        <JkArt name="hero" fade="none" position="center bottom" />
        <div className="absolute inset-0 bg-background/20" />
        <div className="absolute inset-x-0 top-0 h-[32%] bg-gradient-to-b from-background to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-[45%] bg-gradient-to-b from-transparent to-background" />
        <div className="absolute inset-y-0 left-0 w-[50%] bg-gradient-to-r from-background/90 to-transparent" />
      </div>
      <Container className="pt-[max(30vw,170px)] lg:pt-[calc(min(56.3vw,810px)*0.3)]">
        <p className="jk-enter jk-eyebrow flex items-center gap-2.5 text-subtle-foreground" style={at(0)}>
          <JkTick tone={4} className="h-3.5" />
          {AHEAD.eyebrow}
        </p>
        <h2 id="ahead-heading" style={at(1)} className="jk-enter mt-4 text-[38px] font-medium leading-[44px] tracking-[-1px] text-foreground sm:text-5xl sm:leading-[56px] lg:mt-[26px] lg:text-[64px] lg:leading-[72px] lg:tracking-[-1.5px]">
          {AHEAD.title}
        </h2>
        <p style={at(2)} className="jk-enter mt-3 max-w-[540px] text-base leading-[25px] text-muted-foreground lg:mt-[22px] lg:text-[19px] lg:leading-[29.5px]">{AHEAD.lead}</p>
        <ol style={at(3)} className="jk-enter mt-10 space-y-10 lg:mt-[max(56px,calc(min(56.3vw,810px)*0.69_-_336px))]">
          {STAGES.map((s, i) => <StageCard key={s.word} s={s} last={i === STAGES.length - 1} />)}
        </ol>
      </Container>
    </section>
  );
}

// ─── Close ───────────────────────────────────────────────────────────────────

function Close() {
  return (
    <section data-enter aria-label="Try JobKompass">
      <Container className="mt-20 lg:mt-20">
        <div className="jk-enter flex flex-col gap-6 border-t border-border pt-10 sm:flex-row sm:items-center sm:justify-between lg:pt-12" style={at(0)}>
          <p className="max-w-[520px] text-sm leading-[21px] text-subtle-foreground">{ROADMAP_UPDATED}</p>
          <JkGetStartedButton size="default" surface="hero" label="Try it free" className="jk-fx jk-fx-cream h-10 px-[26px] text-[15px]" />
        </div>
      </Container>
    </section>
  );
}

export default function JkRoadmapView() {
  return (
    <div className="jk-landing flex min-h-screen flex-col bg-background">
      <JkEnter />
      <JkPublicHeader showPricing showNav overlay />
      <main className="flex-1">
        <Hero />
        <Glance />
        <LiveToday />
        <Plans />
        <History />
        <Ahead />
        <Close />
        <div className="mx-auto mt-10 max-w-[1248px] px-5 sm:px-6 lg:mt-16">
          <div aria-hidden className="h-px bg-gradient-to-r from-transparent via-border-strong/60 to-transparent" />
        </div>
        <div className="[&>footer]:border-t-0"><JkFooter /></div>
      </main>
    </div>
  );
}

