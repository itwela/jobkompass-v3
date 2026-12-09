import { OPERATOR, type LegalDoc } from "./types";

/** Accessibility statement. Keep the "what we have checked" list honest: only list checks that were run. */
export const ACCESSIBILITY: LegalDoc = {
  slug: "accessibility",
  kicker: "Accessibility",
  title: "Accessibility",
  description: "JobKompass should work for everyone looking for a job, including people who use assistive technology.",
  summary: [
    "Our target is the Web Content Accessibility Guidelines (WCAG) 2.1, Level AA.",
    "We are not there on every screen yet, and this page says where.",
    `If something blocks you, email ${OPERATOR.email} and we will help you directly and fix it.`,
  ],
  sections: [
    {
      id: "commitment",
      title: "What we aim for",
      blocks: [
        { p: "We build JobKompass toward WCAG 2.1 Level AA. In practice that means: pages work with a keyboard alone, text has enough contrast in both light and dark mode, images that carry meaning have text alternatives, forms have labels, and the site respects your reduced motion setting." },
      ],
    },
    {
      id: "what-works",
      title: "What is in place",
      blocks: [
        {
          list: [
            "Light and dark themes, and layouts that work from small phones to large screens and when zoomed.",
            "Moving artwork pauses when your device asks for reduced motion.",
            "Decorative images are hidden from screen readers.",
            "Resumes and cover letters are produced as text-based PDFs, not images, so screen readers and applicant tracking systems can read them.",
          ],
        },
      ],
    },
    {
      id: "known-limits",
      title: "Known limits",
      blocks: [
        { p: "We have not yet had an independent accessibility audit, so we do not claim full conformance. Areas we know need work:" },
        {
          list: [
            "Some parts of the app, such as the job table and the document editor, have not been fully tested with screen readers.",
            "Generated PDFs are readable text but do not yet carry full accessibility tags such as heading structure.",
            "Pages run by other companies, such as Stripe's payment page and Google sign-in, are outside our control.",
          ],
        },
      ],
    },
    {
      id: "feedback",
      title: "Tell us what is not working",
      blocks: [
        { p: `Email [${OPERATOR.email}](mailto:${OPERATOR.email}) or use the [contact page](/contact). Tell us the page, what you were trying to do, and the device, browser and assistive technology you use. We aim to reply within 2 business days, and we can do the task for you, such as creating or exporting a document, while we fix the problem.` },
      ],
    },
  ],
};
