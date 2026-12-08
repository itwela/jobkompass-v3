import { CHROME_EXTENSION_URL } from "@/app/lib/constants";

/**
 * What the public menu offers, shared by the desktop dropdowns (jkNavMenu.tsx) and the
 * phone menu (jkMobileMenu.tsx). Top level stays short (Product, Resources, Pricing); the
 * dropdowns spell out what each part of JobKompass does.
 */

export interface NavItem {
  label: string;
  note: string;
  href: string;
  /** Small mono tag after the label. */
  tag?: "Free" | "New";
  /** Opens another site in a new tab (shown with an arrow). */
  external?: boolean;
}

export interface NavGroup {
  /** Column heading inside the dropdown. */
  title: string;
  items: NavItem[];
}

export interface NavMenu {
  id: "product" | "resources";
  label: string;
  /** One line under the label in the phone menu. */
  note: string;
  groups: NavGroup[];
  /** Link in the dropdown's top-right corner. */
  more?: { label: string; href: string };
}

export const NAV_MENUS: NavMenu[] = [
  {
    id: "product",
    label: "Product",
    note: "Save, write, track, prep",
    more: { label: "How it works", href: "/#product" },
    groups: [
      {
        title: "Your job search",
        items: [
          { label: "Save jobs", note: "Paste a link or use the Chrome extension", href: "/#save" },
          { label: "Tailored resumes", note: "A resume and cover letter for each posting", href: "/#write" },
          { label: "Job tracker", note: "Status, resume sent and notes for every job", href: "/#track" },
          { label: "Interview prep", note: "Your pitch, flashcards and questions to ask", href: "/#prep" },
        ],
      },
      {
        title: "Works where you do",
        items: [
          { label: "Chrome extension", note: "Save a job from any posting", href: CHROME_EXTENSION_URL, external: true },
          { label: "jk CLI and AI agents", note: "Claude Code, Cursor or your terminal", href: "/#cli" },
          { label: "Free resume generator", note: "No account needed", href: "/free-resume-generator", tag: "Free" },
        ],
      },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    note: "Roadmap, blog, FAQ, contact",
    groups: [
      {
        title: "Resources",
        items: [
          { label: "Roadmap", note: "What's live and what we build next", href: "/roadmap", tag: "New" },
          { label: "Blog", note: "Guides on resumes, cover letters and tracking", href: "/blog" },
          { label: "FAQ", note: "Answers before you sign up", href: "/#faq" },
          { label: "Contact", note: "Questions, bugs and ideas", href: "/contact" },
        ],
      },
    ],
  },
];

export const NAV_PRICING = { label: "Pricing", note: "Start free, upgrade when it gets busy", href: "/pricing" };
