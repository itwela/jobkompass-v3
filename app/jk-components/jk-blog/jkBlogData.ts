import { BLOG, type BlogArticle } from "@/lib/seo/site";

/** Words on the blog chrome. Article copy itself lives in content/blog.json. */
export const BLOG_LABELS = {
  title: "The JobKompass blog",
  intro: "Guides on tailoring resumes, writing cover letters, applying online, and keeping track of your applications.",
  featured: "Start here",
  answer: "Short answer",
  toc: "In this guide",
  read: "Read guide",
  all: "All guides",
  before: "Before",
  after: "After",
  faq: "Questions people ask",
  more: "Keep reading",
  tryIt: "Try it free",
  indexCta: "Try JobKompass on a real job posting to tailor your resume and cover letter with 2 free AI documents a month.",
  articleCta: "JobKompass rewrites your real resume and cover letter for each posting, using only experience you actually have.",
} as const;

export type BlogTone = "bar-1" | "bar-2" | "bar-3" | "bar-4";

/** The guide shown large at the top of the index. Its colour is the lightest of the four. */
export const FEATURED_SLUG = "how-to-tailor-your-resume-to-a-job-description";
export const FEATURED_TONE: BlogTone = "bar-4";

/** Shelves on the index, in order. Colours run light to dark down the page. */
export const BLOG_SHELVES: { id: string; label: string; tone: BlogTone; slugs: string[] }[] = [
  {
    id: "your-situation",
    label: "Guides for your situation",
    tone: "bar-3",
    slugs: ["resume-tips-for-recent-college-graduates", "how-to-write-a-resume-after-a-layoff", "how-to-update-a-resume-after-20-years-at-one-company"],
  },
  {
    id: "writing-your-resume",
    label: "Writing your resume",
    tone: "bar-2",
    slugs: ["do-you-need-a-different-resume-for-every-job", "how-to-write-resume-bullet-points"],
  },
  {
    id: "applying-and-tracking",
    label: "Applying and keeping track",
    tone: "bar-1",
    slugs: ["what-happens-after-you-apply-for-a-job-online", "how-to-track-job-applications", "how-to-write-a-cover-letter-for-a-specific-job"],
  },
];

/** Small label over a card's photo. */
export const BLOG_CHIPS: Record<string, string> = {
  "how-to-write-a-resume-after-a-layoff": "After a layoff",
  "resume-tips-for-recent-college-graduates": "Recent graduates",
  "how-to-update-a-resume-after-20-years-at-one-company": "Long tenure",
};

/**
 * One photo per guide (public/images/blog, from Unsplash's free set).
 * `cover` is where the wide article cover crops; `card` is where the narrow index card crops.
 */
const PHOTOS: Record<string, { file: string; cover?: string; card?: string }> = {
  "how-to-tailor-your-resume-to-a-job-description": { file: "tailor", cover: "50% 62%" },
  "do-you-need-a-different-resume-for-every-job": { file: "versions" },
  "what-happens-after-you-apply-for-a-job-online": { file: "after-apply", cover: "50% 30%", card: "50% 30%" },
  "how-to-write-a-resume-after-a-layoff": { file: "layoff", cover: "50% 25%" },
  "how-to-update-a-resume-after-20-years-at-one-company": { file: "tenure", cover: "50% 25%" },
  "how-to-track-job-applications": { file: "track", card: "88% 50%" },
  "how-to-write-resume-bullet-points": { file: "bullets" },
  "resume-tips-for-recent-college-graduates": { file: "grads", cover: "50% 35%" },
  "how-to-write-a-cover-letter-for-a-specific-job": { file: "cover-letter", card: "80% 50%" },
};

export function blogPhoto(slug: string) {
  const p = PHOTOS[slug];
  return { src: `/images/blog/${p?.file ?? "tailor"}.jpg`, cover: p?.cover ?? "50% 50%", card: p?.card ?? "50% 50%" };
}

export function blogShelfOf(slug: string) {
  return BLOG_SHELVES.find((s) => s.slugs.includes(slug));
}
export function blogTone(slug: string): BlogTone {
  return blogShelfOf(slug)?.tone ?? FEATURED_TONE;
}
export function blogShelfLabel(slug: string): string {
  return blogShelfOf(slug)?.label ?? BLOG_LABELS.featured;
}

/** Sets a block's colour. The ink is the readable version for text and icons (cyan needs its darker ink by day). */
export function toneStyle(tone: BlogTone): React.CSSProperties {
  const ink = tone === "bar-4" ? "var(--bar-4-ink)" : `color-mix(in srgb, var(--${tone}) 70%, var(--foreground))`;
  return { "--tone": `var(--${tone})`, "--tone-ink": ink } as React.CSSProperties;
}

const bySlug = Object.fromEntries(BLOG.articles.map((a) => [a.slug, a]));
export const blogArticles = (slugs: string[]): BlogArticle[] => slugs.map((s) => bySlug[s]).filter(Boolean);

export function readMinutes(a: BlogArticle): number {
  const text = [a.answer, ...a.sections.flatMap((s) => [s.h2, ...s.paragraphs, ...(s.list ?? [])]), ...a.faq.flatMap((f) => [f.q, f.a])].join(" ");
  return Math.max(1, Math.round(text.split(/\s+/).length / 220));
}

export const guideCount = (n: number) => `${n} ${n === 1 ? "guide" : "guides"}`;

/** "December 2026", from the most recently updated guide. */
export function blogMonth(): string {
  const dates = BLOG.articles.map((a) => a.updated).sort();
  const latest = dates[dates.length - 1] ?? "2026-12-01";
  return new Date(`${latest}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export const sectionId = (h2: string) => h2.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The section that pitches the product is drawn as its own card, not as body text. */
export const FITS_H2 = "Where JobKompass fits";

/** "… Before: X After: Y" inside a paragraph becomes lead-in text plus a before/after card. */
export function splitBeforeAfter(p: string): { lead: string; before: string; after: string } | null {
  const m = p.match(/^(.*?)\s*Before:\s*(.*?)\s*After:\s*(.*)$/);
  return m ? { lead: m[1], before: m[2], after: m[3] } : null;
}

/** A list written as "Example before (Team): …" / "Example after (Team): …" pairs becomes before/after cards. */
export function examplePairs(items: string[]): { tag: string; before: string; after: string }[] | null {
  const ex = items.map((t) => t.match(/^Example (before|after) \((.+?)\):\s*(.*)$/));
  if (!ex.every(Boolean) || ex.length % 2 !== 0) return null;
  const out: { tag: string; before: string; after: string }[] = [];
  for (let i = 0; i < ex.length; i += 2) out.push({ tag: ex[i]![2], before: ex[i]![3], after: ex[i + 1]![3] });
  return out;
}
