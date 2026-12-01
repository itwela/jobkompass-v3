/**
 * Copy and data for the public roadmap (/roadmap), verbatim from the FigCraft frame
 * "Roadmap (Dec 1 2026)" (figcraft-work/jobkompass/roadmap/roadmap_public.py).
 *
 * History rule: every date here was checked against the jobkompass-v3 git log, except the
 * Chrome Web Store month (Aug 2026). Re-check git before adding a milestone. Plans and prices
 * are not in this file: the page reads them from jkPlanData / convex/plans.
 */

export type RoadmapTone = 1 | 2 | 3 | 4;

export const ROADMAP_UPDATED = "Updated December 1, 2026. The history comes from the product's commit log.";

export const HERO = {
  eyebrow: "Roadmap · December 2026",
  title: ["The road to", "10,000 job seekers."],
  lead: "JobKompass writes a tailored resume and cover letter for every job post from your real experience, and tracks every application in one place.",
  facts: ["Since March 2025", "Web, Chrome and CLI", "myjobkompass.com"],
};

/** The at-a-glance route. `here` marks where we are now. */
export const GLANCE: { when: string; title: string; body: string; tone: RoadmapTone; here?: boolean }[] = [
  { when: "Mar 2025 – Nov 2026", title: "Built", body: "Web app, Chrome extension, jk CLI and paid plans. 357 commits in 21 months.", tone: 1 },
  { when: "Now · Dec 2026", title: "Launch", body: "Getting JobKompass in front of people looking for work.", tone: 2, here: true },
  { when: "At 1,000 users", title: "Resume gallery", body: "Real resumes that worked, ready to fork into your own.", tone: 3 },
  { when: "At 10,000 users", title: "Marketplace and mobile", body: "Publish a resume that worked and earn from it. JobKompass on your phone.", tone: 4 },
];

export const LIVE_TODAY = {
  title: "Live today",
  lead: "Every resume and cover letter comes from your real background. When a job post asks for something you don't have, JobKompass asks you instead of guessing.",
};

export type SurfacePreview = "jobs" | "save" | "cli" | "formatter";
export const SURFACES: { title: string; body: string; tone: RoadmapTone; preview: SurfacePreview }[] = [
  { title: "Web app", body: "Tailored resumes and cover letters from a chat, every application tracked, and Interview Prep.", tone: 1, preview: "jobs" },
  { title: "Chrome extension", body: "Save a job from the posting. Live in the Chrome Web Store.", tone: 2, preview: "save" },
  { title: "jk CLI", body: "Claude, ChatGPT or Cursor save jobs and write resumes for you.", tone: 3, preview: "cli" },
  { title: "Free resume formatter", body: "Paste or upload a resume. Get a clean PDF, no account needed.", tone: 4, preview: "formatter" },
];

export const PLANS_HEADING = { title: "Plans", eyebrow: "How it makes money" };

export const HISTORY_HEADING = { title: "How we got here", eyebrow: "Commits per month" };

/** Commits per month from git, Mar 2025 to Nov 2026. `era` colours the bar (0..3). */
export const MONTHS: { month: string; commits: number; era: number }[] = [
  { month: "2025-03", commits: 2, era: 0 }, { month: "2025-04", commits: 0, era: 0 }, { month: "2025-05", commits: 0, era: 0 },
  { month: "2025-06", commits: 0, era: 0 }, { month: "2025-07", commits: 0, era: 0 }, { month: "2025-08", commits: 2, era: 0 },
  { month: "2025-09", commits: 0, era: 0 }, { month: "2025-10", commits: 0, era: 0 }, { month: "2025-11", commits: 1, era: 0 },
  { month: "2025-12", commits: 5, era: 0 }, { month: "2026-01", commits: 45, era: 1 }, { month: "2026-02", commits: 16, era: 1 },
  { month: "2026-03", commits: 0, era: 1 }, { month: "2026-04", commits: 5, era: 1 }, { month: "2026-05", commits: 0, era: 2 },
  { month: "2026-06", commits: 0, era: 2 }, { month: "2026-07", commits: 77, era: 2 }, { month: "2026-08", commits: 52, era: 2 },
  { month: "2026-09", commits: 0, era: 2 }, { month: "2026-10", commits: 51, era: 2 }, { month: "2026-11", commits: 101, era: 3 },
];

export type Milestone = { date: string; title: string; body: string; kind?: "paid" | "rule" };
export type Era = { when: string; title: string; blurb: string; art: "ship1" | "ship2" | "ship3" | "ship4"; milestones: Milestone[] };

export const ERAS: Era[] = [
  {
    when: "Mar – Dec 2025", title: "The foundation", art: "ship1",
    blurb: "The app, the database and sign-in. Ten commits in the first year.",
    milestones: [
      { date: "Mar 22", title: "First commit", body: "A fresh Next.js app." },
      { date: "Aug 1", title: "Accounts", body: "Sign-up and sign-in on Convex." },
    ],
  },
  {
    when: "Jan – Apr 2026", title: "The first paid product", art: "ship2",
    blurb: "Templates, payments, the PDF service, the free formatter and the Chrome extension. Most of it in one January.",
    milestones: [
      { date: "Jan 19", title: "Resume templates", body: "The template system at the core of the product." },
      { date: "Jan 23", title: "Stripe", body: "Checkout and the first paywall.", kind: "paid" },
      { date: "Jan 27", title: "The PDF service", body: "A LaTeX service renders every PDF." },
      { date: "Jan 30", title: "Free resume formatter", body: "Paste a resume, get a clean PDF back." },
      { date: "Feb 6", title: "Chrome extension beta", body: "Save a job straight from the posting." },
      { date: "Apr 17", title: "PDF upload", body: "Upload an existing resume and it reads the text." },
    ],
  },
  {
    when: "Jul – Oct 2026", title: "Agents and paid plans", art: "ship3",
    blurb: "Claude, ChatGPT and Cursor get their own way in, and every plan limit becomes real.",
    milestones: [
      { date: "Jul 4", title: "Agent API and the jk CLI", body: "Any agent can save jobs and write resumes and cover letters from the terminal." },
      { date: "Aug 2", title: "Only your real experience", body: "Nothing goes on a resume unless it's in your background. Skills from the job post that you don't have stay off.", kind: "rule" },
      { date: "Aug 5", title: "Plan tiers", body: "Free, Starter, Plus and Pro, checked everywhere paid work happens.", kind: "paid" },
      { date: "Aug", title: "Chrome Web Store", body: "The extension goes public." },
      { date: "Oct 3", title: "Guardrails", body: "Limits on AI calls, and cover letters held to real facts." },
    ],
  },
  {
    when: "Nov 2026", title: "v4", art: "ship4",
    blurb: "A full redesign and Interview Prep. 101 commits, the busiest month yet.",
    milestones: [
      { date: "Nov 6", title: "Interview Prep", body: "Flashcards, STAR stories and a map of the posting's requirements." },
      { date: "Nov 17", title: "Asks instead of inventing", body: "When a posting wants a skill it can't find in your background, it asks you." },
      { date: "Nov 18", title: "v4 goes live", body: "The redesign: landing page, chat, documents, jobs and settings." },
      { date: "Nov 18", title: "Must-have scorer", body: "Uses the posting's exact wording for the skills you have." },
      { date: "Nov 20", title: "Agent activity log", body: "See which agent and which model did what." },
    ],
  },
];

export const YOU_ARE_HERE = "You are here · Dec 2026";

export const AHEAD = {
  eyebrow: "Ahead",
  title: "What comes next",
  lead: "Each stage starts at a user count, not a date.",
};

/** `word` is drawn on the dot board (5x7 glyphs in jkRoadmapView). */
export const STAGES: { word: "NOW" | "1K" | "10K"; label: string; tone: RoadmapTone; title: string; body: string; items: string[] }[] = [
  {
    word: "NOW", label: "Launch · Dec 2026", tone: 2, title: "Launch",
    body: "Getting JobKompass in front of people looking for work.",
    items: [
      "Short videos on TikTok, Reels and YouTube Shorts",
      "LinkedIn, Show HN and the AI tool directories",
      "The free formatter as the front door, no account needed",
      "Goal: the first 1,000 users",
    ],
  },
  {
    word: "1K", label: "At 1,000 users", tone: 3, title: "A gallery of resumes that worked",
    body: "Real, anonymized resumes tagged by role, level and outcome. Fork any of them into your own editor in one click.",
    items: [
      "The Million Dollar Resume competition opens it. The best entries become the first pages.",
      "Every gallery page is a search landing page for its role.",
      "Anonymized for real: no names, and no details that could identify someone.",
      "Outcomes are self-reported and labelled that way.",
    ],
  },
  {
    word: "10K", label: "At 10,000 users", tone: 4, title: "A marketplace, and JobKompass on your phone",
    body: "People who got results publish their resumes, so the gallery stocks itself.",
    items: [
      "Publish your own resume to the gallery",
      "The best resumes earn money or credits when forked",
      "A JobKompass mobile app",
    ],
  },
];

/** 5x7 dot glyphs, the same grid as the landing's free-generator board (DOT_DIGITS). */
export const DOT_GLYPHS: Record<string, string[]> = {
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
};
