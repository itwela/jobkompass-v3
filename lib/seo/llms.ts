import { BLOG, PRODUCT_FACTS, PUBLIC_PAGES, SITE_URL } from "./site";
import { LIFETIME_PRICE, PREMIUM_MONTHLY, PREMIUM_QUARTERLY } from "@/app/jk-components/jkPlanData";
import { PLAN_SPECS } from "@/convex/plans";

const PRICING = [
  `Free: ${PLAN_SPECS.free.documentsPerMonth} AI documents a month.`,
  `Premium: ${PREMIUM_MONTHLY.price} a month, or ${PREMIUM_QUARTERLY.price} every 3 months.`,
  `Lifetime: ${LIFETIME_PRICE} once.`,
];

/** llms.txt: a short map of the site for AI assistants (llmstxt.org format). */
export function llmsTxt(full: boolean): string {
  const out: string[] = [
    "# JobKompass",
    "",
    `> ${BLOG.site.homeDescription}`,
    "",
    ...PRODUCT_FACTS.map((f) => `- ${f}`),
    "",
    "## Pricing",
    "",
    ...PRICING.map((p) => `- ${p}`),
    "",
    "## Pages",
    "",
    ...PUBLIC_PAGES.map((p) => `- [${p.title}](${SITE_URL}${p.path === "/" ? "" : p.path}): ${p.note}`),
    "",
    "## Guides",
    "",
    ...BLOG.articles.map((a) => `- [${a.title}](${SITE_URL}/blog/${a.slug}): ${a.description}`),
    "",
    "## Questions people ask",
    "",
    ...BLOG.site.homeFaq.flatMap((f) => [`### ${f.q}`, "", f.a, ""]),
  ];
  if (full) {
    for (const a of BLOG.articles) {
      out.push("---", "", `# ${a.title}`, "", `Source: ${SITE_URL}/blog/${a.slug}`, "", a.answer, "");
      for (const s of a.sections) {
        out.push(`## ${s.h2}`, "", ...s.paragraphs.flatMap((p) => [p, ""]));
        if (s.list?.length) out.push(...s.list.map((l) => `- ${l}`), "");
      }
      out.push(...a.faq.flatMap((f) => [`### ${f.q}`, "", f.a, ""]));
    }
  }
  return out.join("\n");
}
