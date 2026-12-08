import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo/site";

// Signed-in and machine-only areas stay out of search. Everything public is open to
// search engines and to AI crawlers, which are named so the intent is explicit.
const PRIVATE = ["/app", "/api/", "/auth", "/dev/", "/profile", "/onboarding", "/stripe", "/r/"];
const AI_CRAWLERS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "Bingbot", "CCBot", "Amazonbot", "meta-externalagent",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      { userAgent: AI_CRAWLERS, allow: "/", disallow: PRIVATE },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
