/**
 * Puts together the "Download your data" archive from rows the browser has already fetched.
 * Pure: no network, no Convex. lib/account/exportClient.ts does the fetching.
 */
import { toDownloadFileName } from "../downloadFileName";
import { safeZipPath, type ZipEntry } from "./zip";

export const EXPORT_FORMAT_VERSION = 1;

export interface ExportData {
  profile: Record<string, unknown> | null;
  /** Export name (see EXPORT_NAMES) to rows. */
  tables: Record<string, Record<string, unknown>[]>;
  /** Whether records stored under the email address (not the account) are included. */
  emailVerified?: boolean;
}

export interface ExportedFile {
  /** Path inside the archive. */
  path: string;
  data: Uint8Array;
}

/** "jobkompass-data-2026-12-09.zip" */
export function exportFileName(now: Date): string {
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `jobkompass-data-${day}.zip`;
}

/**
 * Where a document's PDF goes in the archive. Names can repeat ("Resume" twice), so a taken
 * path gets a number: "documents/resumes/Resume (2).pdf".
 */
export function documentPath(folder: string, name: unknown, taken: Set<string>): string {
  const file = toDownloadFileName(typeof name === "string" ? name : undefined);
  const stem = file.replace(/\.pdf$/i, "");
  let path = safeZipPath(`documents/${folder}/${stem}.pdf`);
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = safeZipPath(`documents/${folder}/${stem} (${n}).pdf`);
  taken.add(path.toLowerCase());
  return path;
}

export function exportReadme(input: { now: Date; counts: Record<string, number>; files: number; missing: string[]; emailVerified?: boolean }): string {
  const lines = [
    "JobKompass data export",
    `Created ${input.now.toISOString()}`,
    "",
    "What is in this archive",
    "  data.json    Everything stored on your account, as structured data.",
    "  documents/   The PDF of each resume and cover letter.",
    "",
    "data.json",
    "  profile              Your name, email, username and settings.",
    ...Object.entries(input.counts).map(([name, n]) => `  ${name.padEnd(20)} ${n} ${n === 1 ? "record" : "records"}`),
    "",
    "Each resume and cover letter in data.json has a \"file\" field with the path of its PDF",
    "in this archive. Times are milliseconds since January 1, 1970 (UTC).",
    "",
    "Not included: keys and sign-in secrets (the key values themselves are left out).",
    "Payment card details are held by Stripe and never by JobKompass.",
    ...(input.emailVerified
      ? [
          "",
          "waitlist, emailList, contactMessages and freeGeneratorUse are records stored under",
          "your email address rather than your account. They are included because your email",
          "is verified.",
        ]
      : [
          "",
          "Also not included: records stored under your email address rather than your account",
          "(a waitlist entry, contact form messages, free generator use), because your email is",
          "not verified. Verify it in Settings, Account, then download again to include them.",
        ]),
    "",
    "Questions: https://www.myjobkompass.com/privacy",
  ];
  if (input.missing.length) {
    lines.push("", `${input.missing.length} PDF ${input.missing.length === 1 ? "file" : "files"} could not be downloaded and ${input.missing.length === 1 ? "is" : "are"} missing from documents/:`);
    for (const name of input.missing) lines.push(`  ${name}`);
  }
  return lines.join("\n") + "\n";
}

/** The archive's files: README.txt, data.json, then the PDFs. */
export function exportEntries(input: { now: Date; data: ExportData; files: ExportedFile[]; missing: string[] }): ZipEntry[] {
  const encoder = new TextEncoder();
  const counts: Record<string, number> = {};
  for (const [name, rows] of Object.entries(input.data.tables)) counts[name] = rows.length;
  const json = JSON.stringify(
    { format: "jobkompass-export", version: EXPORT_FORMAT_VERSION, exportedAt: input.now.toISOString(), emailVerified: !!input.data.emailVerified, profile: input.data.profile, ...input.data.tables },
    null,
    2,
  );
  return [
    { path: "README.txt", data: encoder.encode(exportReadme({ now: input.now, counts, files: input.files.length, missing: input.missing, emailVerified: input.data.emailVerified })), modified: input.now },
    { path: "data.json", data: encoder.encode(json), modified: input.now },
    ...input.files.map((f) => ({ path: f.path, data: f.data, modified: input.now })),
  ];
}
