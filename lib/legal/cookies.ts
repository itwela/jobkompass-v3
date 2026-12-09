import { OPERATOR, type LegalDoc } from "./types";

/** Cookie notice. The tables list what the code sets today; update them when storage keys change. */
export const COOKIES: LegalDoc = {
  slug: "cookies",
  kicker: "Cookies",
  title: "Cookies and stored data",
  description: "Every cookie and stored item JobKompass places in your browser, what it is for, and which ones are your choice.",
  summary: [
    "Three cookies keep you signed in. They are required and cannot be turned off.",
    "One analytics cookie from PostHog is set only if you accept analytics.",
    "We use no advertising cookies and no social media trackers.",
    "Change your answer at any time on the privacy choices page.",
  ],
  sections: [
    {
      id: "your-choice",
      title: "Your choice",
      blocks: [
        { p: "On your first visit a card asks whether analytics may run. Nothing optional is stored until you accept. You can change your answer at any time on the [privacy choices](/privacy-choices) page, and declining removes the analytics cookie from your browser." },
        { p: "If your browser sends a Global Privacy Control or Do Not Track signal, analytics stays off and the card is not shown." },
      ],
    },
    {
      id: "required",
      title: "Required",
      blocks: [
        { p: "These make sign-in and the app work. They hold no advertising or tracking data." },
        {
          table: {
            head: ["Name", "Type", "What it does", "How long"],
            rows: [
              ["__Host-__convexAuthJWT", "Cookie", "Keeps you signed in", "Your session"],
              ["__Host-__convexAuthRefreshToken", "Cookie", "Renews your sign-in without asking for your password again", "Until you sign out or it expires"],
              ["__Host-__convexAuthOAuthVerifier", "Cookie", "Completes sign-in with Google securely", "A few minutes"],
              ["__convexAuth… items", "Browser storage", "Sign-in state for the app", "Until you sign out"],
              ["jk_consent_v1", "Browser storage", "Remembers your answer about analytics", "Until you clear it"],
              ["theme", "Browser storage", "Remembers light or dark mode", "Until you clear it"],
              ["jk_ai_identity", "Browser storage", "Links the assistant to your signed-in account", "Until you sign out"],
              ["jk:lastTemplateId…, jk:jobs:view, jk:lastChatGreeting", "Browser storage", "Remember your last template, your job list view and the last greeting shown", "Until you clear them"],
              ["jobkompass-free-resume", "Browser database", "Holds your resume while you wait in the free generator queue, so a refresh does not lose it", "Until your resume is made"],
            ],
          },
        },
      ],
    },
    {
      id: "analytics",
      title: "Analytics, only if you accept",
      blocks: [
        {
          table: {
            head: ["Name", "Type", "What it does", "How long"],
            rows: [
              ["ph_…_posthog", "Cookie and browser storage, set by PostHog", "A random id that links your page visits and clicks into one visit, and powers masked recordings of public pages", "Up to 1 year, removed when you decline"],
              ["jk_first_touch_v1", "Browser storage", "The site that first sent you here and any campaign tags in that link", "Until you decline or clear it"],
              ["jk_signup_tracked, jk_paid_conversion…, jk_first_resume_tracked…", "Browser storage", "Stop the same event from being counted twice", "Your session or until you clear them"],
            ],
          },
        },
        { p: "Before you answer, PostHog counts visits and key actions without cookies or browser storage. Vercel, which hosts the site, also counts page visits without cookies or browser storage. Both stop if you decline analytics or your browser sends a privacy signal." },
      ],
    },
    {
      id: "other-sites",
      title: "Other companies' pages",
      blocks: [
        { p: "When you pay or manage billing you leave our site for Stripe's pages, and when you sign in with Google you pass through Google's. Those companies set their own cookies under their own policies." },
      ],
    },
    {
      id: "browser",
      title: "Clearing cookies in your browser",
      blocks: [
        { p: `You can also delete or block cookies in your browser settings. Blocking the required ones will sign you out and the app will not work. Questions: [${OPERATOR.email}](mailto:${OPERATOR.email}).` },
      ],
    },
  ],
};
