import type { Metadata } from "next";
import { describe, expect, it } from "vitest";
import { metadata as contact } from "@/app/contact/layout";
import { metadata as waitlist } from "@/app/waitlist/layout";
import { metadata as workspace } from "@/app/app/layout";
import { metadata as auth } from "@/app/auth/layout";
import { metadata as onboarding } from "@/app/onboarding/layout";
import { metadata as profile } from "@/app/profile/layout";
import { metadata as stripe } from "@/app/stripe/layout";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { BASE_OPEN_GRAPH, BLOG, SITE_URL } from "@/lib/seo/site";

const og = (m: Metadata) => m.openGraph as { url?: string; title?: string } | undefined;
const titleOf = (m: Metadata) => (m.title as { absolute: string }).absolute;

describe("public client pages carry their own metadata", () => {
  it.each([
    ["/contact", contact],
    ["/waitlist", waitlist],
  ])("%s has its own title, description, canonical and og:url", (path, m) => {
    const url = `${SITE_URL}${path}`;
    expect(m.alternates?.canonical).toBe(url);
    expect(og(m)?.url).toBe(url);
    expect(titleOf(m)).not.toBe(BLOG.site.homeTitle);
    expect(m.description).not.toBe(BLOG.site.homeDescription);
    expect(og(m)?.title).toBe(titleOf(m));
  });
});

describe("shared Open Graph defaults", () => {
  it("never set og:url, so no page inherits the homepage address", () => {
    expect("url" in BASE_OPEN_GRAPH).toBe(false);
  });
});

describe("private screens are noindex", () => {
  it.each([
    ["/app", workspace],
    ["/auth", auth],
    ["/onboarding", onboarding],
    ["/profile", profile],
    ["/stripe", stripe],
  ])("%s layout sets noindex, nofollow for all robots and Googlebot", (_path, m) => {
    expect(m.robots).toMatchObject({ index: false, follow: false, googleBot: { index: false, follow: false } });
  });
});

describe("sitemap and robots agree", () => {
  const urls = sitemap().map((e) => e.url);
  const rules = robots().rules;
  const disallowed = (Array.isArray(rules) ? rules : [rules]).flatMap((r) => [r.disallow ?? []].flat());

  it("lists each URL once, all on the canonical host", () => {
    expect(new Set(urls).size).toBe(urls.length);
    for (const u of urls) expect(u.startsWith(SITE_URL)).toBe(true);
  });

  it("lists no page that robots.txt blocks", () => {
    for (const u of urls) {
      const path = u.slice(SITE_URL.length) || "/";
      expect(disallowed.some((d) => path.startsWith(d))).toBe(false);
    }
  });
});
