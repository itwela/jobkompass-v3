import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import JkPublicHeader from "../jkPublicHeader";
import JkFooter from "../jkFooter";
import JkEnter from "../jkEnter";
import type { BlogArticle } from "@/lib/seo/site";
import { BLOG_CHIPS, BLOG_LABELS, blogPhoto, blogTone, readMinutes, toneStyle } from "./jkBlogData";
import "./jkBlog.css";

/** Page frame shared by the blog index and every article: public header, the blog's own styles, footer. */
export function BlogShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <JkEnter />
      <JkPublicHeader showPricing showNav />
      <div className="jk-blog">{children}</div>
      <JkFooter />
    </div>
  );
}

export const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** A guide's photo, cropped to its box. `position` moves the crop so the subject stays in frame. */
export function BlogArt({ slug, position, sizes, className = "", priority }: { slug: string; position?: string; sizes: string; className?: string; priority?: boolean }) {
  const photo = blogPhoto(slug);
  return (
    <div className={`art ${className}`}>
      <Image src={photo.src} alt="" fill sizes={sizes} priority={priority} style={{ objectPosition: position ?? photo.card }} />
    </div>
  );
}

export const ReadMeta = ({ a }: { a: BlogArticle }) => <span className="meta">{readMinutes(a)} min read</span>;

type CardShape = "fleet" | "wide" | "big" | "row" | "tall";
const CARD_SIZES: Record<CardShape, string> = {
  fleet: "(max-width: 760px) 100vw, (max-width: 960px) 50vw, 400px",
  wide: "(max-width: 960px) 100vw, 240px",
  big: "(max-width: 960px) 100vw, 700px",
  row: "(max-width: 960px) 100vw, 200px",
  tall: "(max-width: 760px) 100vw, (max-width: 960px) 50vw, 400px",
};

/** One guide as a card. The shape decides the layout; the colour comes from the guide's shelf. */
export function BlogCard({ a, shape, i = 0 }: { a: BlogArticle; shape: CardShape; i?: number }) {
  const chip = BLOG_CHIPS[a.slug];
  return (
    <Link href={`/blog/${a.slug}`} className={`card jk-enter ${shape === "fleet" ? "" : shape}`} style={{ ...toneStyle(blogTone(a.slug)), ...at(i) }}>
      <i className="edge" aria-hidden />
      {chip && <span className="chip">{chip}</span>}
      <BlogArt slug={a.slug} sizes={CARD_SIZES[shape]} />
      <div className="body">
        <h3>{a.title}</h3>
        <p>{a.description}</p>
        <div className="foot">
          <span className="read">{BLOG_LABELS.read} <ArrowRight aria-hidden /></span>
          <ReadMeta a={a} />
        </div>
      </div>
    </Link>
  );
}
