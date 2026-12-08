import type { Metadata } from "next";
import JsonLd from "@/lib/seo/jsonLd";
import { BLOG, SITE_URL } from "@/lib/seo/site";
import { BlogList, BlogShell } from "@/app/jk-components/jk-blog/jkBlogShell";

const { blogTitle, blogIntro } = BLOG.site;

export const metadata: Metadata = {
  title: { absolute: "Blog · JobKompass" },
  description: blogIntro,
  alternates: { canonical: `${SITE_URL}/blog` },
  openGraph: { title: "Blog · JobKompass", description: blogIntro, url: `${SITE_URL}/blog`, siteName: "JobKompass", type: "website" },
};

export default function BlogIndexPage() {
  return (
    <BlogShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Blog",
          name: "JobKompass blog",
          url: `${SITE_URL}/blog`,
          blogPost: BLOG.articles.map((a) => ({ "@type": "BlogPosting", headline: a.title, url: `${SITE_URL}/blog/${a.slug}`, datePublished: a.published, dateModified: a.updated })),
        }}
      />
      <section data-enter aria-labelledby="blog-heading">
        <h1 id="blog-heading" className="jk-enter max-w-3xl text-[34px] font-medium leading-10 tracking-[-0.8px] md:text-[44px] md:leading-[50px] lg:text-[52px] lg:leading-[62px] lg:tracking-[-1px]">
          {blogTitle}
        </h1>
        <p className="jk-enter mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground lg:text-lg" style={{ "--i": 1 } as React.CSSProperties}>{blogIntro}</p>
        <BlogList articles={BLOG.articles} className="mt-10 lg:mt-14" />
      </section>
    </BlogShell>
  );
}
