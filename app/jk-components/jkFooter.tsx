import Link from "next/link"
import Image from "next/image"
import { Instagram, Youtube } from "lucide-react"
import { CHROME_EXTENSION_URL, SOCIAL_LINKS, mainAssets } from "../lib/constants"
import JkThemeSwitch from "./jkThemeSwitch"
import { CONSENT_COPY } from "@/lib/legal/copy"

const COLUMNS: { heading: string; links: { label: string; href: string }[] }[] = [
  {
    heading: "Product",
    links: [
      { label: "My Jobs", href: "/app?mode=my-jobs" },
      { label: "My Documents", href: "/app?mode=documents" },
      { label: "Interview Prep", href: "/app?mode=interview-prep" },
      { label: "CLI", href: "/#cli" },
      { label: "Pricing", href: "/pricing" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { label: "Free resume generator", href: "/free-resume-generator" },
      { label: "Roadmap", href: "/roadmap" },
      { label: "Blog", href: "/blog" },
      { label: "FAQ", href: "/#faq" },
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "Contact", href: "/contact" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Cookies", href: "/cookies" },
      { label: "Accessibility", href: "/accessibility" },
      { label: CONSENT_COPY.footerChoices, href: "/privacy-choices" },
    ],
  },
]

// Phone and tablet columns from the M00 frame.
const PHONE_COLUMNS: typeof COLUMNS = [
  {
    heading: "Product",
    links: [
      { label: "My Jobs", href: "/app?mode=my-jobs" },
      { label: "My Documents", href: "/app?mode=documents" },
      { label: "Interview Prep", href: "/app?mode=interview-prep" },
      { label: "Chrome extension", href: CHROME_EXTENSION_URL },
      { label: "CLI", href: "/#cli" },
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "Pricing", href: "/pricing" },
      { label: "Free resume generator", href: "/free-resume-generator" },
      { label: "Roadmap", href: "/roadmap" },
      { label: "Blog", href: "/blog" },
      { label: "Contact", href: "/contact" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Cookies", href: "/cookies" },
      { label: "Accessibility", href: "/accessibility" },
      { label: CONSENT_COPY.footerChoices, href: "/privacy-choices" },
    ],
  },
]

/** In-site links use next/link; another site (the Chrome Web Store) opens in a new tab. */
function FooterLink({ label, href }: { label: string; href: string }) {
  const className = "text-muted-foreground transition-colors hover:text-foreground"
  if (href.startsWith("http")) {
    return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{label}</a>
  }
  return <Link href={href} className={className}>{label}</Link>
}

/** TikTok has no lucide icon, so its mark is drawn here in the text colour like the other two. */
function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  )
}

const SOCIALS = [
  { label: "TikTok", href: SOCIAL_LINKS.tiktok, Icon: TikTokIcon, box: "size-[17px]" },
  { label: "Instagram", href: SOCIAL_LINKS.instagram, Icon: Instagram, box: "size-[19px]" },
  { label: "YouTube", href: SOCIAL_LINKS.youtube, Icon: Youtube, box: "size-[21px]" },
]

export default function JkFooter() {
  return (
    <footer data-enter className="bg-background px-5 pb-[30px] pt-5 sm:px-8 lg:border-t lg:border-border lg:py-14" role="contentinfo">
      <div className="mx-auto max-w-[1232px]">
        <div className="grid gap-[22px] lg:grid-cols-[1.4fr_2fr] lg:gap-10">
          <div>
            <div className="flex items-center gap-1.5 lg:gap-3">
              <Image src={mainAssets.logo} alt="JobKompass logo" width={32} height={32} className="size-7 shrink-0 object-contain lg:size-8" />
              <span className="text-[17px] font-bold tracking-[-0.2px] text-foreground lg:text-xl lg:font-medium lg:tracking-tight">JobKompass</span>
            </div>
            <p className="mt-2.5 max-w-[260px] text-[13px] leading-[19px] text-muted-foreground lg:mt-4 lg:max-w-xs lg:text-sm lg:leading-relaxed">Job tracking, tailored resumes, and interview prep in one account.</p>
            <ul className="-ml-[9px] mt-3 flex items-center gap-0.5 lg:mt-4" aria-label="JobKompass on social media">
              {SOCIALS.map(({ label, href, Icon, box }) => (
                <li key={label}>
                  <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`JobKompass on ${label}`} title={label} className="flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground">
                    <Icon className={box} strokeWidth={1.75} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-2 gap-5 lg:hidden">
            {PHONE_COLUMNS.map((c, i) => (
              <nav key={c.heading} aria-label={c.heading} style={{ "--i": i + 1 } as React.CSSProperties} className="jk-enter">
                <p className="font-mono text-[9.5px] font-medium uppercase tracking-[1.4px] text-subtle-foreground">{c.heading}</p>
                <ul className="mt-2 space-y-[7px] text-[13.5px] leading-[19px]">
                  {c.links.map((l) => (
                    <li key={l.label}><FooterLink {...l} /></li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <div className="hidden grid-cols-3 gap-8 lg:grid">
            {COLUMNS.map((c, i) => (
              <nav key={c.heading} aria-label={c.heading} style={{ "--i": i + 1 } as React.CSSProperties} className="jk-enter">
                <p className="jk-eyebrow text-subtle-foreground">{c.heading}</p>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {c.links.map((l) => (
                    <li key={l.label}><FooterLink {...l} /></li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-[34px] flex items-center justify-between gap-4 border-t border-border pt-[13px] lg:mt-12 lg:pt-5">
          <p className="font-mono text-[9.5px] uppercase tracking-[1.2px] text-subtle-foreground lg:text-xs lg:normal-case lg:tracking-normal">© {new Date().getFullYear()} JobKompass</p>
          <JkThemeSwitch />
        </div>
      </div>
    </footer>
  )
}
