import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Compass } from "lucide-react";
import JkPublicHeader from "../jkPublicHeader";
import JkFooter from "../jkFooter";
import JkEnter from "../jkEnter";
import { BlogProgress, BlogTocLinks } from "../jk-blog/jkBlogReading";
import { toneStyle } from "../jk-blog/jkBlogData";
import { SITE_URL } from "@/lib/seo/site";
import { LEGAL_EFFECTIVE, LEGAL_EFFECTIVE_LABEL, type LegalBlock, type LegalDoc } from "@/lib/legal/types";
import { CONSENT_COPY } from "@/lib/legal/copy";
import "../jk-blog/jkBlog.css";
import "./jkLegal.css";

const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** Every legal page, in the order the side list shows them. */
export const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
  { href: "/cookies", label: "Cookies" },
  { href: "/accessibility", label: "Accessibility" },
  { href: "/privacy-choices", label: CONSENT_COPY.footerChoices },
] as const;

export function legalMetadata(doc: Pick<LegalDoc, "title" | "description">, path: string): Metadata {
  const url = `${SITE_URL}${path}`;
  return {
    title: { absolute: `${doc.title} · JobKompass` },
    description: doc.description,
    alternates: { canonical: url },
    openGraph: { title: `${doc.title} · JobKompass`, description: doc.description, url, siteName: "JobKompass", type: "website" },
  };
}

/** Turns [label](href) and **bold** inside a line of legal text into real links and emphasis. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) => {
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (link) {
          const [, label, href] = link;
          return href.startsWith("/") ? <Link key={i} href={href}>{label}</Link> : <a key={i} href={href}>{label}</a>;
        }
        const bold = part.match(/^\*\*([^*]+)\*\*$/);
        if (bold) return <strong key={i}>{bold[1]}</strong>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

function Block({ block }: { block: LegalBlock }) {
  if ("p" in block) return <p><Rich text={block.p} /></p>;
  if ("h3" in block) return <h3>{block.h3}</h3>;
  if ("note" in block) return <div className="notice"><Rich text={block.note} /></div>;
  if ("list" in block) return <ul className="dots">{block.list.map((item) => <li key={item}><Rich text={item} /></li>)}</ul>;
  return (
    <div className="tbl">
      <table>
        <thead><tr>{block.table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {block.table.rows.map((row) => (
            <tr key={row[0]}>{row.map((cell, i) => <td key={i} data-label={block.table.head[i]}><Rich text={cell} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Frame for a legal page: header, title block, side list of the other legal pages, footer. */
export function LegalFrame({ kicker, title, description, path, children, toc, effective = { day: LEGAL_EFFECTIVE, label: LEGAL_EFFECTIVE_LABEL } }: { effective?: LegalDoc["effective"] | null; kicker: string; title: string; description: string; path: string; children: React.ReactNode; toc?: { id: string; label: string }[] }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <JkEnter />
      <JkPublicHeader showPricing showNav />
      <div className="jk-blog jk-legal" style={toneStyle("bar-3")}>
        <BlogProgress />
        <header className="mast" data-enter>
          <div className="wrap">
            {effective && <div className="crumb mono jk-enter"><time dateTime={effective.day}>Effective {effective.label}</time></div>}
            <div className="jk-enter" style={at(1)}><span className="kicker"><i className="tdot" aria-hidden />{kicker}</span></div>
            <h1 className="jk-enter" style={at(2)}>{title}</h1>
            <p className="sub jk-enter" style={at(3)}>{description}</p>
          </div>
        </header>
        <main className="wrap">
          <div className={toc && toc.length > 0 ? "cols" : "cols no-toc"}>
            {toc && toc.length > 0 && (
              <aside className="toc" aria-label="On this page">
                <span className="mono">On this page</span>
                <BlogTocLinks items={toc} />
              </aside>
            )}
            <article>{children}</article>
            <aside className="rail" aria-label="Legal pages">
              <h2>Legal pages</h2>
              <ul>
                {LEGAL_LINKS.map((l) => (
                  <li key={l.href}><Link href={l.href} aria-current={l.href === path ? "page" : undefined}>{l.label} <ArrowRight aria-hidden /></Link></li>
                ))}
              </ul>
            </aside>
          </div>
        </main>
      </div>
      <JkFooter />
    </div>
  );
}

/** A whole legal document: the short version in a card, then every section. */
export default function JkLegalPage({ doc }: { doc: LegalDoc }) {
  const toc = doc.sections.map((s) => ({ id: s.id, label: s.title }));
  return (
    <LegalFrame kicker={doc.kicker} title={doc.title} description={doc.description} path={`/${doc.slug}`} toc={toc} effective={doc.effective}>
      <div className="answer">
        <span className="mono"><Compass aria-hidden /> The short version</span>
        <ul>{doc.summary.map((line) => <li key={line}><Check aria-hidden /><span>{line}</span></li>)}</ul>
      </div>
      <details className="toc-m">
        <summary className="mono">On this page <ChevronDown aria-hidden /></summary>
        <ol>{toc.map((t) => <li key={t.id}><a href={`#${t.id}`}>{t.label}</a></li>)}</ol>
      </details>
      {doc.sections.map((s) => (
        <section key={s.id} id={s.id} className="sec">
          <i className="bar" aria-hidden />
          <h2>{s.title}</h2>
          {s.blocks.map((b, i) => <Block key={i} block={b} />)}
        </section>
      ))}
    </LegalFrame>
  );
}
