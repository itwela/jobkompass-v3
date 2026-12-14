import type { Metadata } from "next";
import blog from "@/content/blog.json";

/** The one public address of the site. Every canonical link, sitemap entry and JSON-LD id uses it. */
export const SITE_URL = "https://www.myjobkompass.com";
export const SITE_NAME = "JobKompass";

export interface BlogSection { h2: string; paragraphs: string[]; list?: string[] }
export interface BlogArticle {
  slug: string; title: string; description: string; answer: string;
  sections: BlogSection[]; faq: { q: string; a: string }[];
  published: string; updated: string;
}
export const BLOG = blog as {
  site: { homeTitle: string; homeDescription: string; blogTitle: string; blogIntro: string; homeFaq: { q: string; a: string }[] };
  articles: BlogArticle[];
};
export const getArticle = (slug: string) => BLOG.articles.find((a) => a.slug === slug);

/** Open Graph fields every page shares. There is no url here on purpose: each indexable page
 *  states its own, otherwise every share and crawl would point og:url at the homepage. */
export const BASE_OPEN_GRAPH = {
  type: "website",
  locale: "en_US",
  siteName: SITE_NAME,
  title: BLOG.site.homeTitle,
  description: BLOG.site.homeDescription,
  images: [{ url: "/images/jobkompass_logo.png", width: 1200, height: 630, alt: SITE_NAME }],
} satisfies NonNullable<Metadata["openGraph"]>;

/** Signed-in, sign-in and checkout screens: kept out of search even if a crawler reaches them.
 *  robots.txt also blocks these paths; this tag covers links Google finds anyway. */
export const NOINDEX = { index: false, follow: false, googleBot: { index: false, follow: false } } satisfies Metadata["robots"];

/** Public pages worth indexing, besides the blog. */
export const PUBLIC_PAGES = [
  { path: "/", title: "JobKompass", note: "What it does: a tailored resume and cover letter for every job posting, plus an application tracker." },
  { path: "/pricing", title: "Pricing", note: "Free, Premium and Lifetime plans." },
  { path: "/free-resume-generator", title: "Free resume generator", note: "Paste your resume text and get a formatted PDF." },
  { path: "/roadmap", title: "Roadmap", note: "What has shipped and what comes next." },
  { path: "/blog", title: "Blog", note: "Practical guides on resumes, cover letters and tracking applications." },
  { path: "/contact", title: "Contact", note: "Questions, bugs and ideas." },
] as const;

/** Plain facts about the product, used by llms.txt and JSON-LD. Prices come from jkPlanData. */
export const PRODUCT_FACTS = [
  "JobKompass rewrites your real resume and cover letter to match each job posting, using only experience you actually have.",
  "It tracks your job applications in one place.",
  "It runs in the browser at myjobkompass.com. There is also a Chrome extension for saving jobs and an optional command-line tool (jk) for AI agents.",
];
