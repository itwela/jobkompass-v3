import Link from "next/link";
import { cn } from "@/lib/utils";
import JkPublicHeader from "../jkPublicHeader";
import JkFooter from "../jkFooter";
import JkEnter from "../jkEnter";
import JkGetStartedButton from "../jkGetStartedButton";
import type { BlogArticle } from "@/lib/seo/site";

/** Page frame shared by the blog index and every article: public header, reading column, footer. */
export function BlogShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <JkEnter />
      <JkPublicHeader showPricing showNav />
      <main className="mx-auto w-full max-w-[1248px] px-5 pb-20 pt-10 sm:px-6 lg:pb-28 lg:pt-16">{children}</main>
      <JkFooter />
    </div>
  );
}

const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** Rows of article links: used on the index and as "keep reading" under an article. */
export function BlogList({ articles, className }: { articles: BlogArticle[]; className?: string }) {
  return (
    <ul className={cn("divide-y divide-border border-y border-border", className)}>
      {articles.map((a, i) => (
        <li key={a.slug} className="jk-enter" style={at(i + 1)}>
          <Link href={`/blog/${a.slug}`} className="group grid gap-1.5 py-5 lg:grid-cols-[5fr_6fr] lg:gap-10 lg:py-7">
            <span className="text-[19px] font-medium leading-7 tracking-[-0.2px] text-foreground underline-offset-4 group-hover:underline lg:text-[22px] lg:leading-8">{a.title}</span>
            <span className="text-sm leading-relaxed text-muted-foreground lg:text-base">{a.description}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The closing band under every article. */
export function BlogCta({ line }: { line: string }) {
  return (
    <section data-enter className="mt-14 rounded-2xl border border-border bg-card p-6 sm:p-8 lg:mt-20 lg:flex lg:items-center lg:justify-between lg:gap-10 lg:p-10">
      <p className="jk-enter max-w-2xl text-[19px] font-medium leading-7 text-foreground lg:text-[22px] lg:leading-8" style={at(0)}>{line}</p>
      <div className="jk-enter mt-5 shrink-0 lg:mt-0" style={at(1)}>
        <JkGetStartedButton size="default" surface="hero" label="Try it free" className="h-10 px-[26px] text-[15px]" />
      </div>
    </section>
  );
}
