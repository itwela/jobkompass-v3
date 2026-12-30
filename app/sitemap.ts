import type { MetadataRoute } from "next";
import { BLOG, PUBLIC_PAGES, SITE_URL } from "@/lib/seo/site";
import { PRIVACY } from "@/lib/legal/privacy";
import { LEGAL_EFFECTIVE } from "@/lib/legal/types";

export default function sitemap(): MetadataRoute.Sitemap {
  const newest = BLOG.articles.map((a) => a.updated).sort().at(-1);
  return [
    ...PUBLIC_PAGES.map((p) => ({
      url: `${SITE_URL}${p.path === "/" ? "" : p.path}`,
      lastModified: p.path === "/blog" ? newest : undefined,
      changeFrequency: "weekly" as const,
      priority: p.path === "/" ? 1 : 0.7,
    })),
    ...["/privacy", "/terms", "/cookies", "/accessibility"].map((path) => ({ url: `${SITE_URL}${path}`, lastModified: path === "/privacy" ? PRIVACY.effective?.day ?? LEGAL_EFFECTIVE : LEGAL_EFFECTIVE, changeFrequency: "yearly" as const, priority: 0.2 })),
    ...BLOG.articles.map((a) => ({ url: `${SITE_URL}/blog/${a.slug}`, lastModified: a.updated, changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
