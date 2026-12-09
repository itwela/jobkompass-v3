import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Compass, Minus, Plus } from "lucide-react";
import JsonLd from "@/lib/seo/jsonLd";
import { BLOG, getArticle, SITE_URL } from "@/lib/seo/site";
import JkGetStartedButton from "@/app/jk-components/jkGetStartedButton";
import { at, BlogArt, BlogCard, BlogShell } from "@/app/jk-components/jk-blog/jkBlogShell";
import { BlogProgress, BlogTocLinks } from "@/app/jk-components/jk-blog/jkBlogReading";
import { BLOG_LABELS, blogPhoto, blogShelfLabel, blogTone, examplePairs, FITS_H2, readMinutes, sectionId, splitBeforeAfter, toneStyle } from "@/app/jk-components/jk-blog/jkBlogData";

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
    openGraph: { title: a.title, description: a.description, url, siteName: "JobKompass", type: "article", publishedTime: a.published, modifiedTime: a.updated, images: [{ url: `${SITE_URL}${blogPhoto(a.slug).src}` }] },
    twitter: { card: "summary_large_image", title: a.title, description: a.description, images: [`${SITE_URL}${blogPhoto(a.slug).src}`] },
  };
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A weak line and the stronger rewrite under it. */
function BeforeAfter({ before, after, tag }: { before: string; after: string; tag?: string }) {
  return (
    <div className="ba">
      {tag && <div className="ba-tag mono">{tag}</div>}
      <div className="ba-row"><span className="mono">{BLOG_LABELS.before}</span><p>{before}</p></div>
      <div className="ba-row after"><span className="mono">{BLOG_LABELS.after}</span><p>{after}</p></div>
    </div>
  );
}

function Paragraph({ text }: { text: string }) {
  const ba = splitBeforeAfter(text);
  if (!ba) return <p>{text}</p>;
  return (
    <>
      {ba.lead && <p>{ba.lead}</p>}
      <BeforeAfter before={ba.before} after={ba.after} />
    </>
  );
}

function SectionList({ items }: { items: string[] }) {
  const pairs = examplePairs(items);
  if (pairs) return <>{pairs.map((p) => <BeforeAfter key={p.tag + p.before} {...p} />)}</>;
  return (
    <div className="checks">
      {items.map((t) => <div key={t}><Check aria-hidden /><span>{t}</span></div>)}
    </div>
  );
}

export default async function BlogArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = getArticle((await params).slug);
  if (!a) notFound();
  const url = `${SITE_URL}/blog/${a.slug}`;
  const org = { "@type": "Organization", name: "JobKompass", url: SITE_URL, logo: { "@type": "ImageObject", url: `${SITE_URL}/images/jobkompass_logo.png` } };
  const others = BLOG.articles.filter((o) => o.slug !== a.slug).slice(0, 3);
  const body = a.sections.filter((s) => s.h2 !== FITS_H2);
  const fits = a.sections.find((s) => s.h2 === FITS_H2);
  const toc = [...body.map((s) => ({ id: sectionId(s.h2), label: s.h2 })), { id: "questions", label: BLOG_LABELS.faq }];
  const tone = toneStyle(blogTone(a.slug));
  const photo = blogPhoto(a.slug);
  const minutes = readMinutes(a);
  const words = [a.answer, ...a.sections.flatMap((x) => [...x.paragraphs, ...(x.list ?? [])]), ...a.faq.map((f) => f.a)].join(" ").split(/\s+/).length;

  return (
    <BlogShell>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "BlogPosting", headline: a.title, description: a.description, url, mainEntityOfPage: url, image: `${SITE_URL}${photo.src}`, datePublished: a.published, dateModified: a.updated, author: org, publisher: org, inLanguage: "en-US", articleSection: blogShelfLabel(a.slug), abstract: a.answer, wordCount: words, timeRequired: `PT${minutes}M`, isPartOf: { "@type": "Blog", name: "JobKompass blog", url: `${SITE_URL}/blog` }, speakable: { "@type": "SpeakableSpecification", cssSelector: [".answer p"] } }} />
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
      <BlogProgress />

      <div style={tone}>
        <header className="mast" data-enter>
          <div className="wrap">
            <div className="crumb mono jk-enter">
              <Link href="/blog"><ArrowLeft aria-hidden /> {BLOG_LABELS.all}</Link>
              <time dateTime={a.updated}>Updated {day(a.updated)}</time>
              <span>{minutes} min read</span>
            </div>
            <div className="jk-enter" style={at(1)}><span className="kicker"><i className="tdot" aria-hidden />{blogShelfLabel(a.slug)}</span></div>
            <h1 className="jk-enter" style={at(2)}>{a.title}</h1>
            <p className="sub jk-enter" style={at(3)}>{a.description}</p>
            <BlogArt slug={a.slug} position={photo.cover} sizes="(max-width: 1248px) 100vw, 1200px" className="cover jk-enter" priority />
          </div>
        </header>

        <main className="wrap">
          <div className="cols">
            <aside className="toc" aria-label={BLOG_LABELS.toc}>
              <span className="mono">{BLOG_LABELS.toc}</span>
              <BlogTocLinks items={toc} />
              <Link className="all" href="/blog"><ArrowLeft aria-hidden /> {BLOG_LABELS.all}</Link>
            </aside>

            <article>
              <div className="answer">
                <span className="mono"><Compass aria-hidden /> {BLOG_LABELS.answer}</span>
                <p>{a.answer}</p>
              </div>
              <details className="toc-m" open>
                <summary className="mono">{BLOG_LABELS.toc} <ChevronDown aria-hidden /></summary>
                <ol>{toc.map((t) => <li key={t.id}><a href={`#${t.id}`}>{t.label}</a></li>)}</ol>
              </details>

              {body.map((s) => (
                <section key={s.h2} id={sectionId(s.h2)} className="sec">
                  <i className="bar" aria-hidden />
                  <h2>{s.h2}</h2>
                  {s.paragraphs.map((p) => <Paragraph key={p} text={p} />)}
                  {s.list && s.list.length > 0 && <SectionList items={s.list} />}
                </section>
              ))}

              {fits && (
                <section className="fits">
                  <div className="fits-t">
                    <h2>{fits.h2}</h2>
                    {fits.paragraphs.map((p) => <p key={p}>{p}</p>)}
                    <div className="fits-b"><JkGetStartedButton size="default" surface="hero" label={BLOG_LABELS.tryIt} className="h-11 px-[26px] text-[15.5px]" /></div>
                  </div>
                  <div className="fits-docs" aria-hidden>
                    <div className="doc a"><Image src="/images/jobkompass_preview_cover_letter_jake.png" alt="" width={336} height={432} /></div>
                    <div className="doc b"><Image src="/images/jobkompass_preview_resume_jake.png" alt="" width={336} height={434} /></div>
                  </div>
                </section>
              )}

              <section id="questions" className="faq" aria-labelledby="article-faq">
                <i className="bar" aria-hidden />
                <h2 id="article-faq">{BLOG_LABELS.faq}</h2>
                <div className="faq-list">
                  {a.faq.map((f, i) => (
                    <details key={f.q} className="faq-i" open={i === 0}>
                      <summary className="faq-q"><span>{f.q}</span><Plus className="plus" aria-hidden /><Minus className="minus" aria-hidden /></summary>
                      <p>{f.a}</p>
                    </details>
                  ))}
                </div>
              </section>
            </article>

            <aside className="rail">
              <div className="docwrap" aria-hidden><Image src="/images/jobkompass_preview_resume_jake.png" alt="" width={384} height={496} /></div>
              <p>{BLOG_LABELS.articleCta}</p>
              <div className="rail-b"><JkGetStartedButton size="default" surface="hero" label={BLOG_LABELS.tryIt} className="h-10 w-full text-[15px]" /></div>
            </aside>
          </div>

          <section className="more" data-enter aria-labelledby="keep-reading">
            <div className="shelf-h">
              <h2 id="keep-reading">{BLOG_LABELS.more}</h2>
              <Link className="read" href="/blog">{BLOG_LABELS.all} <ArrowRight aria-hidden /></Link>
            </div>
            <div className="more-grid">{others.map((o, i) => <BlogCard key={o.slug} a={o} shape="tall" i={i} />)}</div>
          </section>
        </main>
      </div>
    </BlogShell>
  );
}
