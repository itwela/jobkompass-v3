/**
 * Which tables hold a person's data, for "Download your data" and "Delete account"
 * (convex/account.ts). Every table in convex/schema.ts must appear in exactly one of the
 * lists below; convex/accountTables.test.ts fails when a new table is added and not placed,
 * so a new feature can never be left out of export and deletion by accident.
 */

export interface OwnedTable {
  /** Table name in convex/schema.ts. */
  table: string;
  /** An index whose first field is the owner id. */
  index: string;
  /** The owner field that index starts with. */
  field: string;
  /** Rows per export page: small for tables with long text. */
  page: number;
  /** Fields never written to an export file (secrets and their hashes). */
  secret?: string[];
  /** Stored files (PDFs) referenced by a row: deleted with it, and added to the export. */
  file?: string;
  /** Left out of the export file (still deleted). */
  noExport?: boolean;
  /** Keep the row on delete but cut its link to the person: money totals with no one in them. */
  anonymise?: boolean;
}

/** Rows keyed by the owner's user id. */
export const OWNED_TABLES: OwnedTable[] = [
  { table: "resumes", index: "by_user", field: "userId", page: 15, file: "fileId" },
  { table: "resumeIRs", index: "by_user", field: "userId", page: 15 },
  { table: "coverLetters", index: "by_user", field: "userId", page: 25, file: "fileId" },
  { table: "documentUsage", index: "by_user_at", field: "userId", page: 200 },
  { table: "documentFolders", index: "by_user", field: "userId", page: 100 },
  { table: "emailTemplates", index: "by_user_and_type", field: "userId", page: 50 },
  { table: "resources", index: "by_user", field: "userId", page: 100 },
  { table: "jobs", index: "by_user", field: "userId", page: 40 },
  { table: "jobFollowUps", index: "by_user", field: "userId", page: 40 },
  { table: "interviewPreps", index: "by_user", field: "userId", page: 10 },
  { table: "performanceInsights", index: "by_user", field: "userId", page: 20 },
  { table: "threads", index: "by_user", field: "userId", page: 100 },
  { table: "subscriptions", index: "by_user", field: "userId", page: 20 },
  { table: "referrals", index: "by_referrer", field: "referrerUserId", page: 100 },
  { table: "referrals", index: "by_referred", field: "referredUserId", page: 100, noExport: true },
  { table: "extensionApiKeys", index: "by_user", field: "userId", page: 50, secret: ["key"] },
  { table: "agentApiKeys", index: "by_user", field: "userId", page: 50, secret: ["keyHash"] },
  { table: "agentActivityLog", index: "by_user_time", field: "userId", page: 150, secret: ["bodyHash"] },
  { table: "aiUsage", index: "by_user_at", field: "userId", page: 200, secret: ["keyFp"] },
  { table: "accountEvents", index: "by_user_at", field: "userId", page: 200, secret: ["runId"] },
  { table: "reminders", index: "by_user", field: "userId", page: 5, secret: ["token"] },
  { table: "emailLog", index: "by_user_at", field: "userId", page: 100, secret: ["providerId", "aboutId"] },
  { table: "emailLog", index: "by_about", field: "aboutId", page: 100, noExport: true },
  { table: "aiUsageDaily", index: "by_user_day", field: "userId", page: 200, noExport: true, anonymise: true },
  { table: "emailAccounts", index: "by_user", field: "userId", page: 20, secret: ["accessToken", "refreshToken", "historyId"] },
  { table: "jobLeads", index: "by_user", field: "userId", page: 40 },
  { table: "emailChanges", index: "by_user", field: "userId", page: 20, secret: ["codeHash"], noExport: true },
];

/** Chat messages hang off a thread, not a user: exported and deleted thread by thread. */
export const MESSAGES_PAGE = 40;

/** Sign-in records (Convex Auth) and the account row itself: deleted, never exported raw. */
export const AUTH_TABLES = [
  "users",
  "authSessions",
  "authAccounts",
  "authRefreshTokens",
  "authVerificationCodes",
  "authVerifiers",
  "authRateLimits",
] as const;

/**
 * Tables keyed by an email address someone typed, not by an account. Typing an address does
 * not prove it is yours, so export and delete touch these rows only when the account's email
 * is verified (Google sign-in, or a code we emailed: convex/emailChange.ts). Until then a
 * person can verify in Settings, or ask by email.
 */
export interface EmailTable {
  table: string;
  /** Index on the email field. */
  index: string;
  /** What the export file calls it. */
  exportName: string;
  /** "delete" removes the row; "clear" keeps the row (anonymous usage count) and removes the email. */
  onDelete: "delete" | "clear";
  /** Fields never written to an export file. */
  secret?: string[];
}

export const EMAIL_TABLES: EmailTable[] = [
  { table: "waitlist", index: "by_email", exportName: "waitlist", onDelete: "delete" },
  { table: "emailList", index: "by_email", exportName: "emailList", onDelete: "delete" },
  { table: "contacts", index: "by_email", exportName: "contactMessages", onDelete: "delete", secret: ["ipAddress", "userAgent"] },
  { table: "freeResumeGenerations", index: "by_email", exportName: "freeGeneratorUse", onDelete: "clear" },
];

/** Tables with nothing tied to a person. */
export const NOT_ACCOUNT_TABLES: Record<string, string> = {
  freeResumeQueue: "hashed IP and a random ticket, deleted after a day",
  aiKeySnapshots: "what our own OpenRouter keys spent per day",
  adminKeyNames: "names for our own OpenRouter keys",
  adminCosts: "the business's running costs",
  signupProblems: "how often the sign-up form failed each day, with no one attached",
  mailGuards: "how many alert and welcome emails went out",
};

/** The spellings an address may be stored under: as typed, and lower case. */
export function emailSpellings(email: unknown): string[] {
  if (typeof email !== "string" || !email.trim()) return [];
  return [...new Set([email.trim(), email.trim().toLowerCase()])];
}

/** What the export file calls each table. */
export const EXPORT_NAMES: Record<string, string> = {
  resumes: "resumes",
  resumeIRs: "resumeDrafts",
  coverLetters: "coverLetters",
  documentUsage: "aiDocumentUsage",
  documentFolders: "folders",
  emailTemplates: "emailTemplates",
  resources: "resources",
  jobs: "jobs",
  jobFollowUps: "jobFollowUps",
  interviewPreps: "interviewPreps",
  performanceInsights: "performanceInsights",
  threads: "chats",
  subscriptions: "plan",
  referrals: "referrals",
  extensionApiKeys: "extensionKeys",
  agentApiKeys: "cliKeys",
  agentActivityLog: "agentActivity",
  aiUsage: "aiRequests",
  accountEvents: "accountActivity",
  reminders: "reminderEmails",
  emailLog: "emailsWeSentYou",
  emailAccounts: "connectedInboxes",
  jobLeads: "jobLeads",
};

export const EXPORT_TABLES = OWNED_TABLES.filter((t) => !t.noExport);

/** The word a person types to confirm deleting their account. */
export const DELETE_CONFIRM_WORD = "delete";

export function isDeleteConfirmed(typed: string): boolean {
  return typed.trim().toLowerCase() === DELETE_CONFIRM_WORD;
}

/** The ids a person's rows may be stored under: their user id and the copy kept on the user row. */
export function ownerKeys(userId: string, convexUserId: unknown): string[] {
  const keys = [userId];
  if (typeof convexUserId === "string" && convexUserId && convexUserId !== userId) keys.push(convexUserId);
  return keys;
}

/** A row as it goes into the export file: secrets removed. */
export function exportRow(row: Record<string, unknown>, secret: string[] = []): Record<string, unknown> {
  if (!secret.length) return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!secret.includes(k)) out[k] = v;
  return out;
}
