import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/lib/seo/jsonLd";
import { BLOG, getArticle, SITE_URL } from "@/lib/seo/site";
import { BlogCta, BlogList, BlogShell } from "@/app/jk-components/jk-blog/jkBlogShell";

export const dynamicParams = false;
export const generateStaticParams = () => BLOG.articles.map((a) => ({ slug: a.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = getArticle((await params).slug);
  if (!a) return {};
  const url = `${SITE_URL}/blog/${a.slug}`;
  return {
    title: { absolute: `${a.title} · JobKompass` },
    description: a.description,
    alternates: { canonical: url },
    openGraph: { title: a.title, description: a.description, url, siteName: "JobKompass", type: "article", publishedTime: a.published, modifiedTime: a.updated },
  };
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function BlogArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = getArticle((await params).slug);
  if (!a) notFound();
  const url = `${SITE_URL}/blog/${a.slug}`;
  const org = { "@type": "Organization", name: "JobKompass", url: SITE_URL, logo: { "@type": "ImageObject", url: `${SITE_URL}/images/jobkompass_logo.png` } };
  const others = BLOG.articles.filter((o) => o.slug !== a.slug).slice(0, 4);

  return (
    <BlogShell>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "BlogPosting", headline: a.title, description: a.description, url, mainEntityOfPage: url, datePublished: a.published, dateModified: a.updated, author: org, publisher: org }} />
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: a.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "JobKompass", item: SITE_URL },
            { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_URL}/blog` },
            { "@type": "ListItem", position: 3, name: a.title, item: url },
          ],
        }}
      />
      <article className="mx-auto max-w-[720px]">
        <header data-enter>
          <p className="jk-enter jk-eyebrow text-subtle-foreground">
            <Link href="/blog" className="underline-offset-4 hover:underline">Blog</Link>
            <span aria-hidden> · </span>
            <time dateTime={a.updated}>Updated {day(a.updated)}</time>
          </p>
          <h1 className="jk-enter mt-4 text-[34px] font-medium leading-10 tracking-[-0.8px] md:text-[44px] md:leading-[50px] lg:text-[52px] lg:leading-[60px] lg:tracking-[-1px]" style={{ "--i": 1 } as React.CSSProperties}>
            {a.title}
          </h1>
          <p className="jk-enter mt-6 text-[19px] leading-8 text-foreground lg:text-[21px] lg:leading-9" style={{ "--i": 2 } as React.CSSProperties}>{a.answer}</p>
        </header>

        {a.sections.map((s) => (
          <section key={s.h2} className="mt-10 lg:mt-12">
            <h2 className="text-[24px] font-medium leading-8 tracking-[-0.3px] text-foreground lg:text-[28px] lg:leading-9">{s.h2}</h2>
            {s.paragraphs.map((p) => (
              <p key={p} className="mt-4 text-base leading-7 text-muted-foreground lg:text-[17px] lg:leading-8">{p}</p>
            ))}
            {s.list && s.list.length > 0 && (
              <ul className="mt-4 list-disc space-y-2 pl-5 text-base leading-7 text-muted-foreground marker:text-subtle-foreground lg:text-[17px] lg:leading-8">
                {s.list.map((l) => <li key={l}>{l}</li>)}
              </ul>
            )}
          </section>
        ))}

        <section className="mt-12 lg:mt-16" aria-labelledby="article-faq">
          <h2 id="article-faq" className="text-[24px] font-medium leading-8 tracking-[-0.3px] text-foreground lg:text-[28px] lg:leading-9">Questions people ask</h2>
          <dl className="mt-4 divide-y divide-border border-y border-border">
            {a.faq.map((f) => (
              <div key={f.q} className="py-5">
                <dt className="text-[17px] font-medium text-foreground lg:text-lg">{f.q}</dt>
                <dd className="mt-2 text-base leading-7 text-muted-foreground">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>
      </article>

      <BlogCta line="JobKompass rewrites your real resume and cover letter for each posting, using only experience you actually have." />

      <section data-enter className="mt-14 lg:mt-20" aria-labelledby="keep-reading">
        <h2 id="keep-reading" className="jk-enter text-[24px] font-medium leading-8 tracking-[-0.3px] text-foreground lg:text-[28px] lg:leading-9">Keep reading</h2>
        <BlogList articles={others} className="mt-6" />
      </section>
    </BlogShell>
  );
}
