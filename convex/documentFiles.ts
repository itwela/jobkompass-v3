/**
 * Who may read, attach and delete a stored document file (resume and cover letter PDFs).
 *
 * A storage id alone proves nothing: the URL getters only answer for a file one of the
 * caller's own rows references, an attach refuses a file another account's row already
 * references (or anything that is not a PDF of a sane size), and a delete only removes the
 * stored file when no other row still points at it.
 */
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

/** Largest file a resume or cover letter row may point at. */
export const MAX_DOCUMENT_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Content types the app uploads: generated PDFs (application/pdf) and the user's own PDF
 * (the picker accepts .pdf only; a browser that reports no type sends octet-stream).
 */
const ATTACHABLE_TYPES = new Set(["application/pdf", "application/x-pdf", "application/octet-stream"]);

/** Why a stored file may not be attached, or null when it may. Plain function so it is testable. */
export function attachableFileProblem(meta: { size?: number; contentType?: string | null } | null | undefined): string | null {
  if (!meta) return "File not found";
  if (typeof meta.size !== "number" || meta.size <= 0) return "File is empty";
  if (meta.size > MAX_DOCUMENT_FILE_BYTES) return "File is too large (10 MB max)";
  const type = (meta.contentType ?? "").split(";")[0].trim().toLowerCase();
  if (type && !ATTACHABLE_TYPES.has(type)) return "Only PDF files can be attached";
  return null;
}

type Ctx = QueryCtx | MutationCtx;

/** Rows (resumes and cover letters) that reference a stored file. */
async function rowsReferencing(ctx: Ctx, fileId: Id<"_storage">, take = 20) {
  const resumes = await ctx.db.query("resumes").withIndex("by_fileId", (q) => q.eq("fileId", fileId)).take(take);
  const letters = await ctx.db.query("coverLetters").withIndex("by_fileId", (q) => q.eq("fileId", fileId)).take(take);
  return [...resumes, ...letters] as Array<{ _id: string; userId: string }>;
}

/** True when one of the caller's own rows (any of their owner keys) references the file. */
export async function ownsFile(ctx: Ctx, fileId: Id<"_storage">, ownerKeys: string[]): Promise<boolean> {
  const rows = await rowsReferencing(ctx, fileId);
  return rows.some((r) => ownerKeys.includes(r.userId));
}

/**
 * Throws unless the file exists, is a PDF of at most 10 MB, and no other account's row
 * already references it. Called before any row is pointed at a client-supplied storage id.
 */
export async function assertAttachableFile(ctx: MutationCtx, fileId: Id<"_storage">, ownerKeys: string[]): Promise<void> {
  const meta = await ctx.db.system.get(fileId);
  const problem = attachableFileProblem(meta as { size?: number; contentType?: string } | null);
  if (problem) throw new Error(problem);
  const rows = await rowsReferencing(ctx, fileId);
  // Same message as a missing file: never confirm that someone else's file exists.
  if (rows.some((r) => !ownerKeys.includes(r.userId))) throw new Error("File not found");
}

/**
 * Removes a stored file unless another row (other than `exceptRowId`) still references it.
 * Rows written before attach checks existed may share a file; deleting one must not break
 * the other, least of all someone else's.
 */
export async function deleteFileIfUnreferenced(ctx: MutationCtx, fileId: Id<"_storage">, exceptRowId?: string): Promise<void> {
  const rows = await rowsReferencing(ctx, fileId, 5);
  if (rows.some((r) => r._id !== exceptRowId)) return;
  try {
    await ctx.storage.delete(fileId);
  } catch {
    // Already gone: nothing to clean up.
  }
}
