/**
 * Short interface lines about consent, sign-up and billing. Written by Neon (Dec 8 2026).
 * {terms}, {privacy} and {date} are filled in where the line is shown.
 * These lines carry legal weight: change them together with the terms and privacy pages.
 */
export const CONSENT_COPY = {
  bannerTitle: "Analytics and cookies",
  bannerBody: "Before you answer, we count visits and key actions without cookies. If you accept, we add a cookie for click heatmaps, masked recordings of public pages with all text and typing hidden, and error reports. If you decline, all analytics stops. The site works the same either way.",
  bannerAccept: "Accept",
  bannerDecline: "Decline",
  bannerMore: "Manage choices",
  choicesTitle: "Privacy choices",
  choicesIntro: "Choose whether JobKompass can run analytics on your visits. You can change this setting at any time, and the site works the same either way.",
  choiceNeededTitle: "Required for the site",
  choiceNeededBody: "Used for sign-in, your theme preference, and site security. These stay on because JobKompass needs them to work.",
  choiceAnalyticsTitle: "Site analytics",
  choiceAnalyticsBody: "Turns on PostHog with a cookie for page visits, click heatmaps, masked recordings of public pages with all text and typing hidden, and error reports, plus cookie-free page counts from Vercel Analytics. This switch shows off until you accept: before you answer, PostHog and Vercel still run cookie-free counts, and neither runs if you decline or your browser sends a privacy signal.",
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

/** Reminder emails: the switch in Settings and the page the email links to. */
export const REMINDER_COPY = {
  settingTitle: "Reminder emails",
  settingBody: "A short email if you stop partway or have been away for a while. We send one, then nothing more until you come back.",
  settingError: "That didn't save. Try again.",
  pageTitle: "Stop reminder emails",
  pageIntro: "You will still get emails about your account, such as password reset codes.",
  pageButton: "Stop reminder emails",
  pageBusy: "Stopping…",
  pageDone: "Done. We won't send you reminders. You can turn them back on in Settings.",
  pageFailed: "That didn't work. Try again, or reply to the email and we will turn them off.",
  pageNoToken: "Open the link from the bottom of a reminder email, or sign in and turn reminders off in Settings.",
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
  keptVerified: "Any waitlist entry, contact form messages, and free resume generator records under {email} are deleted too. Payment records stay with Stripe as required by law.",
  keptUnverified: "Payment records stay with Stripe as required by law. Any waitlist entry, contact form messages, and free resume generator records under your email are only removed if you verify it first.",
  keptVerifyLink: "Verify email now",
  deleteConfirmEmailLine: "We will send one last email confirming your account was deleted.",
  exportEmailRecordsNote: "Verify your email to include records stored under it, such as contact form messages.",
  dialogExportHint: "Download a copy of your data first if you want to keep it.",
  dialogExportLink: "Download your data",
  confirmLabel: "Type \"delete\" to confirm",
  confirmButton: "Delete my account",
  cancelButton: "Keep my account",
  deleting: "Deleting…",
  deleteError: "We could not delete your account. Nothing was deleted. Try again or email us.",
  goodbyeTitle: "Account deleted",
  goodbyeBody: "You are signed out. Signing up again later starts a new account.",
} as const;

/** Settings, Account: change or verify the email with a code. (Neon) */
export const EMAIL_CHANGE_COPY = {
  changeButton: "Change",
  emailNote: "This is your sign-in email and where account emails go.",
  verifiedBadge: "Verified",
  unverifiedNote: "This email is not verified yet.",
  verifyButton: "Verify email",
  dialogTitle: "Change your email",
  dialogIntro: "We will send an 8-digit code to your new address to confirm it is yours.",
  verifyTitle: "Verify your email",
  verifyIntro: "We will email an 8-digit code to {email} to confirm it is yours.",
  newEmailLabel: "New email address",
  sendButton: "Send code",
  sending: "Sending…",
  codeSentTo: "We sent an 8-digit code to {email} that works for 20 minutes.",
  codeLabel: "8-digit code",
  confirmButton: "Confirm email",
  confirming: "Confirming…",
  resend: "Resend code",
  resendWait: "Resend code in {seconds}s",
  differentEmail: "Use a different email",
  doneTitle: "Email updated",
  doneBody: "Your account email is now {email}.",
  verifyDoneTitle: "Email verified",
  verifyDoneBody: "Your account email is now verified.",
  errSame: "That is already your email address.",
  errInvalid: "Enter a valid email address.",
  errTaken: "Another account already uses that email.",
  errWrongCode: "That code is incorrect. Tries left: {left}.",
  errTooManyTries: "Too many wrong codes. This request was canceled. You can start again.",
  errExpired: "This code has expired. Request a new code.",
  errCooldown: "Wait a minute before asking for another code.",
  errHourly: "Too many codes requested this hour. Try again later.",
  errSend: "We could not send the email. Check the address and try again.",
  errAlreadyVerified: "Your email is already verified.",
} as const;

/** The emails themselves (sent from convex/emailChange.ts and convex/account.ts). (Neon) */
export const EMAIL_CHANGE_MAIL = {
  codeSubject: "{code} is your JobKompass email change code",
  codeText: "Enter {code} in JobKompass Settings to confirm your new email address.\nThis code works for 20 minutes.\nIf you did not ask for this, ignore this email and nothing will change.",
  noticeSubject: "Your JobKompass email was changed",
  noticeText: "Your JobKompass sign-in email was changed to {newEmail}.\nAccount emails will now go to that address.\nIf this was not you, contact {support} right away.",
  deletedSubject: "Your JobKompass account was deleted",
  deletedText: "Your JobKompass account and its data were deleted.\nAny subscription was cancelled and you will not be charged again.\nIf you did not do this, contact {support}.",
} as const;
