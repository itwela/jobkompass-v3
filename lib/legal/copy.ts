/**
 * Short interface lines about consent, sign-up and billing. Written by Neon (Dec 8 2026).
 * {terms}, {privacy} and {date} are filled in where the line is shown.
 * These lines carry legal weight: change them together with the terms and privacy pages.
 */
export const CONSENT_COPY = {
  bannerTitle: "Analytics and cookies",
  bannerBody: "If you accept, we collect page visits, clicks, and masked recordings of public pages with all text and typing hidden. The site works the same either way.",
  bannerAccept: "Accept",
  bannerDecline: "Decline",
  bannerMore: "Manage choices",
  choicesTitle: "Privacy choices",
  choicesIntro: "Choose whether JobKompass can run analytics on your visits. You can change this setting at any time, and the site works the same either way.",
  choiceNeededTitle: "Required for the site",
  choiceNeededBody: "Used for sign-in, your theme preference, and site security. These stay on because JobKompass needs them to work.",
  choiceAnalyticsTitle: "Site analytics",
  choiceAnalyticsBody: "Turns on PostHog, which sets a cookie for page visits, click heatmaps, and masked recordings of public pages with all text and typing hidden, plus cookie-free page counts from Vercel Analytics. When off, none of this runs.",
  choiceSignalOn: "Your browser sent a Global Privacy Control or Do Not Track signal, so analytics is off automatically.",
  choiceSaved: "Choices saved",
  footerChoices: "Your privacy choices",
} as const;

export const AGREEMENT_COPY = {
  signup: "By creating an account, you confirm you are 18 or older and agree to the {terms} and {privacy}.",
  google: "By continuing with Google, you confirm you are 18 or older and agree to the {terms} and {privacy}.",
  gate: "By continuing, you agree to the {terms} and {privacy}, and your resume will be sent to AI model providers through OpenRouter to build the document.",
  gateTips: "Email me occasional job search tips. Unsubscribe anytime.",
  contact: "We use these details only to reply to your message, as described in our {privacy}.",
} as const;

export const BILLING_COPY = {
  trial: "$0 today, then $19.99 a month from {date}. Your plan renews every month until you cancel in Settings under Manage billing.",
  monthly: "$19.99 today, then every month until you cancel. Cancel in Settings under Manage billing.",
  quarterly: "$39 today, then every 3 months until you cancel. Cancel in Settings under Manage billing.",
  lifetime: "$99 once. Never renews.",
  manage: "Cancel your plan, update your card, or see receipts here, and cancellations take effect at the end of your paid period.",
  checkoutSubscription: "Your plan renews automatically at the price shown until you cancel. You can cancel in Settings under Manage billing, and your access continues until the end of the paid period. By paying, you agree to the {terms}.",
  checkoutLifetime: "This is a one-time payment that does not renew. By paying, you agree to the {terms}.",
} as const;

/** Settings, Your data: download a copy, delete the account. (Neon) */
export const ACCOUNT_COPY = {
  sectionTitle: "Your data",
  sectionSub: "Download your data or permanently delete your account.",
  exportTitle: "Download your data",
  exportBody: "Builds a .zip in your browser with your account data in data.json and a PDF of every resume and cover letter.",
  exportButton: "Download data",
  exportWorking: "Preparing download…",
  exportDoneTitle: "Data downloaded",
  exportDoneBody: "Your .zip file with data.json and PDFs is ready.",
  exportMissing: "{count} PDFs could not be added. The README in the .zip lists them.",
  exportErrorTitle: "Download failed",
  exportErrorBody: "Could not build your .zip file. Try again.",
  deleteTitle: "Delete account",
  deleteBody: "Permanently deletes your account, resumes, cover letters, jobs, chats, interview prep, and saved keys.",
  deleteButton: "Delete account",
  dialogTitle: "Delete your account",
  dialogIntro: "Deleting your account starts immediately, is permanent, and cannot be undone.",
  dialogRemoves: "Removes your account, resumes, cover letters, jobs, chats, interview prep, and saved keys, and signs you out on every device.",
  dialogPremium: "Your Premium subscription is cancelled right away and you will not be charged again. Unused time is not refunded under our terms.",
  dialogLifetime: "Your Lifetime access ends with your account. It cannot be moved, restored, or refunded.",
  dialogKept: "Payment records stay with Stripe as required by law. Contact form messages are not part of your account, and you can email us to have them removed.",
  dialogExportHint: "Download a copy of your data first if you want to keep it.",
  dialogExportLink: "Download your data",
  confirmLabel: "Type \"delete\" to confirm",
  confirmButton: "Delete my account",
  cancelButton: "Keep my account",
  deleting: "Deleting…",
  deleteError: "We could not delete your account. Nothing was deleted. Try again or email us.",
  emailLocked: "This is your sign-in email. Email us to change it.",
  emailLockedError: "You can't change your sign-in email here. Email support to update it.",
  goodbyeTitle: "Account deleted",
  goodbyeBody: "You are signed out. Signing up again later starts a new account.",
} as const;
