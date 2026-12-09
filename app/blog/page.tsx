import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import JsonLd from "@/lib/seo/jsonLd";
import { BLOG, getArticle, SITE_URL } from "@/lib/seo/site";
import JkGetStartedButton from "@/app/jk-components/jkGetStartedButton";
import { at, BlogArt, BlogCard, BlogShell, ReadMeta } from "@/app/jk-components/jk-blog/jkBlogShell";
import { BlogProgress } from "@/app/jk-components/jk-blog/jkBlogReading";
import { BLOG_LABELS, BLOG_SHELVES, blogArticles, blogMonth, FEATURED_SLUG, FEATURED_TONE, guideCount, toneStyle } from "@/app/jk-components/jk-blog/jkBlogData";

const SEO_TITLE = "Resume Writing and Job Search Guides | JobKompass Blog";
const SEO_DESCRIPTION = "Read 9 guides for US job seekers. Learn how to tailor a resume to a job description, write bullet points that show results, and track job applications.";
const OG_IMAGE = `${SITE_URL}/images/blog/tailor.jpg`;

export const metadata: Metadata = {
  title: { absolute: SEO_TITLE },
  description: SEO_DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/blog` },
  openGraph: { title: SEO_TITLE, description: SEO_DESCRIPTION, url: `${SITE_URL}/blog`, siteName: "JobKompass", type: "website", images: [{ url: OG_IMAGE }] },
  twitter: { card: "summary_large_image", title: SEO_TITLE, description: SEO_DESCRIPTION, images: [OG_IMAGE] },
};

export default function BlogIndexPage() {
  const featured = getArticle(FEATURED_SLUG) ?? BLOG.articles[0];
  const [situation, resume, apply] = BLOG_SHELVES.map((s) => ({ ...s, articles: blogArticles(s.slugs) }));

  return (
    <BlogShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Blog",
          name: "JobKompass blog",
          description: SEO_DESCRIPTION,
          url: `${SITE_URL}/blog`,
          inLanguage: "en-US",
          publisher: { "@type": "Organization", name: "JobKompass", url: SITE_URL },
          blogPost: BLOG.articles.map((a) => ({ "@type": "BlogPosting", headline: a.title, description: a.description, url: `${SITE_URL}/blog/${a.slug}`, datePublished: a.published, dateModified: a.updated })),
        }}
      />
      <BlogProgress />
      <section className="hero" data-enter aria-labelledby="blog-heading">
        <div className="wrap hero-in">
          <div className="hero-top">
            <span className="mono hero-note jk-enter">{guideCount(BLOG.articles.length)}, {blogMonth()}</span>
            <h1 id="blog-heading" className="jk-enter" style={at(1)}>{BLOG_LABELS.title}</h1>
          </div>
          <p className="jk-enter" style={at(2)}>{BLOG_LABELS.intro}</p>
          <nav className="hero-toc jk-enter" style={at(3)} aria-label="Guide topics">
            {[situation, resume, apply].map((s) => (
              <a key={s.id} href={`#${s.id}`} className="toc-row" style={toneStyle(s.tone)}>
                <i className="tdot" aria-hidden />
                <span className="toc-t">{s.label}</span>
                <span className="meta">{guideCount(s.articles.length)}</span>
                <ArrowRight aria-hidden />
              </a>
            ))}
          </nav>
        </div>
      </section>

      <main className="wrap">
        <div data-enter>
          <Link href={`/blog/${featured.slug}`} className="feat jk-enter" style={{ ...toneStyle(FEATURED_TONE), ...at(4) }}>
            <BlogArt slug={featured.slug} position="50% 50%" sizes="(max-width: 760px) 100vw, 640px" priority />
            <div className="feat-t">
              <span className="mono">{BLOG_LABELS.featured}</span>
              <h2>{featured.title}</h2>
              <p>{featured.description}</p>
              <div className="feat-steps">
                {featured.sections.slice(0, 4).map((s) => (
                  <div key={s.h2}><Check aria-hidden /><span>{s.h2}</span></div>
                ))}
              </div>
              <div className="feat-b">
                <span className="btn">{BLOG_LABELS.read} <ArrowRight aria-hidden /></span>
                <ReadMeta a={featured} />
              </div>
            </div>
          </Link>
        </div>

        <section id={situation.id} className="shelf" style={toneStyle(situation.tone)} data-enter aria-labelledby={`${situation.id}-h`}>
          <div className="shelf-h"><h2 id={`${situation.id}-h`}><i className="tdot" aria-hidden />{situation.label}</h2><span className="meta">{guideCount(situation.articles.length)}</span></div>
          <div className="fleet">{situation.articles.map((a, i) => <BlogCard key={a.slug} a={a} shape="fleet" i={i} />)}</div>
        </section>

        <section id={resume.id} className="shelf" style={toneStyle(resume.tone)} data-enter aria-labelledby={`${resume.id}-h`}>
          <div className="shelf-h"><h2 id={`${resume.id}-h`}><i className="tdot" aria-hidden />{resume.label}</h2><span className="meta">{guideCount(resume.articles.length)}</span></div>
          <div className="pair">{resume.articles.map((a, i) => <BlogCard key={a.slug} a={a} shape="wide" i={i} />)}</div>
        </section>

        <section id={apply.id} className="shelf" style={toneStyle(apply.tone)} data-enter aria-labelledby={`${apply.id}-h`}>
          <div className="shelf-h"><h2 id={`${apply.id}-h`}><i className="tdot" aria-hidden />{apply.label}</h2><span className="meta">{guideCount(apply.articles.length)}</span></div>
          <div className="trio">{apply.articles.map((a, i) => <BlogCard key={a.slug} a={a} shape={i === 0 ? "big" : "row"} i={i} />)}</div>
        </section>

        <section className="cta" data-enter>
          <div className="cta-t">
            <h2 className="jk-enter">{BLOG_LABELS.indexCta}</h2>
            <div className="cta-b jk-enter" style={at(1)}>
              <JkGetStartedButton size="default" surface="hero" label={BLOG_LABELS.tryIt} className="h-11 px-[26px] text-[15.5px]" />
            </div>
          </div>
          <div className="cta-docs" aria-hidden>
            <div className="doc a"><Image src="/images/jobkompass_preview_cover_letter_jake.png" alt="" width={464} height={600} /></div>
            <div className="doc b"><Image src="/images/jobkompass_preview_resume_jake.png" alt="" width={464} height={600} /></div>
          </div>
        </section>
      </main>
    </BlogShell>
  );
}
