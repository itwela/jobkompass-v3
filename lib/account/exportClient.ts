/**
 * "Download your data": reads every table through the person's own session, downloads
 * their PDFs, and builds one .zip in the browser. Nothing is assembled or kept on a server.
 */
import type { ConvexReactClient } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EXPORT_NAMES, EXPORT_TABLES } from "@/convex/accountTables";
import { documentPath, exportEntries, exportFileName, type ExportData, type ExportedFile } from "./exportFile";
import { zipChunks } from "./zip";

export interface ExportProgress {
  /** 0 to 1. */
  ratio: number;
  stage: "data" | "files" | "packing";
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  /** PDFs that could not be downloaded (listed in the archive's README too). */
  missing: string[];
}

const FILE_FOLDERS: Record<string, string> = { resumes: "resumes", coverLetters: "cover-letters" };

/** Stops a loop that is being handed the same page forever. */
const MAX_PAGES = 2000;

export async function buildExport(convex: ConvexReactClient, onProgress?: (p: ExportProgress) => void): Promise<ExportResult> {
  const now = new Date();
  const data: ExportData = { profile: await convex.query(api.account.exportProfile, {}), tables: {} };
  if (!data.profile) throw new Error("Sign in to download your data.");

  const tableNames = [...new Set(EXPORT_TABLES.map((t) => t.table))];
  for (let i = 0; i < tableNames.length; i++) {
    const table = tableNames[i];
    const rows: Record<string, unknown>[] = [];
    let next: { step: number; cursor: string | null } | null = { step: 0, cursor: null };
    for (let pages = 0; next && pages < MAX_PAGES; pages++) {
      const page: { rows: Record<string, unknown>[]; next: { step: number; cursor: string | null } | null } =
        await convex.query(api.account.exportPage, { table, step: next.step, cursor: next.cursor });
      rows.push(...page.rows);
      next = page.next;
    }
    if (table === "threads") {
      for (const thread of rows) {
        const messages: unknown[] = [];
        let cursor: string | null = null;
        for (let pages = 0; pages < MAX_PAGES; pages++) {
          const page: { rows: unknown[]; next: string | null } =
            await convex.query(api.account.exportMessages, { threadId: thread._id as any, cursor });
          messages.push(...page.rows);
          if (!page.next) break;
          cursor = page.next;
        }
        thread.messages = messages;
      }
    }
    data.tables[EXPORT_NAMES[table] ?? table] = rows;
    onProgress?.({ stage: "data", ratio: 0.5 * ((i + 1) / tableNames.length) });
  }

  // Records stored under the email address, only when the address is verified.
  const emailRecords = await convex.query(api.account.exportEmailRecords, {});
  data.emailVerified = !!emailRecords?.verified;
  if (emailRecords?.verified) for (const [name, rows] of Object.entries(emailRecords.records)) data.tables[name] = rows;

  // The PDFs. A file that will not download is named in the README instead of failing the export.
  const wanted: { row: Record<string, unknown>; folder: string }[] = [];
  for (const [table, folder] of Object.entries(FILE_FOLDERS)) {
    for (const row of data.tables[EXPORT_NAMES[table] ?? table] ?? []) if (typeof row.fileUrl === "string") wanted.push({ row, folder });
  }
  const files: ExportedFile[] = [];
  const missing: string[] = [];
  const taken = new Set<string>();
  for (let i = 0; i < wanted.length; i++) {
    const { row, folder } = wanted[i];
    const path = documentPath(folder, row.name ?? row.fileName, taken);
    try {
      const res = await fetch(row.fileUrl as string);
      if (!res.ok) throw new Error(String(res.status));
      files.push({ path, data: new Uint8Array(await res.arrayBuffer()) });
      row.file = path;
    } catch {
      missing.push(String(row.name ?? row.fileName ?? row._id));
    }
    onProgress?.({ stage: "files", ratio: 0.5 + 0.45 * ((i + 1) / wanted.length) });
  }
  // The links are temporary handles to the files now inside the archive: leave them out.
  for (const table of Object.keys(FILE_FOLDERS)) {
    for (const row of data.tables[EXPORT_NAMES[table] ?? table] ?? []) delete row.fileUrl;
  }

  onProgress?.({ stage: "packing", ratio: 0.97 });
  const chunks = zipChunks(exportEntries({ now, data, files, missing }));
  return { blob: new Blob(chunks as BlobPart[], { type: "application/zip" }), fileName: exportFileName(now), missing };
}

/** Hands a finished archive to the browser as a download. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Not right away: revoking at once can cancel the download, worst on mobile Safari.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
