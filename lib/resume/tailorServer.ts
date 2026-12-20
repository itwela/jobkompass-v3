import type { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { compileResumePdf } from "@/lib/onboarding/server";
import type { BulletAnswer } from "./bulletQuestions";
import {
  tailorAndSaveWith,
  updateWithAnswersWith,
  type AnswerUpdateInput,
  type TailorAndSaveResult,
  type TailorBase,
  type TailorJob,
  type TailorStore,
} from "./tailorCore";

export {
  AnswersNotUsedError,
  isPremiumRank,
  mergeAnswers,
  tailorInstructions,
  TailorFailedError,
  type TailorAndSaveResult,
  type TailorBase,
  type TailorJob,
} from "./tailorCore";

export interface TailorAndSaveInput {
  convex: ConvexHttpClient;
  baseResume: TailorBase;
  job: TailorJob;
  templateId: string;
  premium: boolean;
  /** Answers given in this request. Saved onto the base resume and used together with the stored ones. */
  extraAnswers?: BulletAnswer[];
  /**
   * The signed-in owner's preferences and one-off instruction. Their affirmative statements
   * about their own work ground the fact guard (lib/resume/ownerFacts.ts); bans and wording
   * requests never do.
   */
  instructions?: string[];
  /** Re-run for an existing tailored resume: replace its content and PDF in place. */
  replaceResumeId?: Id<"resumes">;
  /** Display name of a resume being replaced, so a re-run keeps its name. */
  replaceFileName?: string;
  /**
   * The slot held for this generation (usage.reserveDocument for a new resume,
   * usage.reserveRerun for a rewrite in place). The save confirms it; without one the save
   * checks the monthly limit itself and refuses over it.
   */
  reservationId?: Id<"documentUsage">;
}

export interface StoreOptions {
  /** Confirmed by the save of a new resume (saveGeneratedResumeWithFile). */
  reservationId?: Id<"documentUsage">;
  /** Confirmed by the in-place rewrite (replaceResumeFile with `rerun`). */
  rerunReservationId?: Id<"documentUsage">;
}

/**
 * Saves through the signed-in caller's Convex client (Next.js routes). Every write goes
 * through a public mutation that checks ownership; none of them can mark a resume as
 * tailored (the server records that when it saves a counted generation).
 */
export function convexClientStore(convex: ConvexHttpClient, options: StoreOptions = {}): TailorStore {
  return {
    async saveAnswers(resumeId, answers) {
      await convex.mutation(api.documents.saveBulletAnswers, { resumeId, answers });
    },
    renderPdf: (content, templateId) => compileResumePdf(content, templateId),
    async storePdf(pdf) {
      const uploadUrl = await convex.mutation(api.documents.generateUploadUrl, {});
      const upload = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(pdf) });
      if (!upload.ok) throw new Error(`upload failed ${upload.status}`);
      const { storageId } = (await upload.json()) as { storageId: Id<"_storage"> };
      return storageId;
    },
    // The save records the AI document in the usage ledger (and derives `tailoredFrom`
    // from the tailoring record) in the same transaction.
    insertResume: (row) =>
      convex.mutation(api.documents.saveGeneratedResumeWithFile, {
        ...row,
        ...(options.reservationId ? { reservationId: options.reservationId } : {}),
      }),
    async replaceResume({ resumeId, fileId, fileName, fileSize, content }) {
      // A rewrite in place is a paid generation, except the first answers update on a
      // tailored resume, which is free. The swap and that record are one transaction, so a
      // rewrite over the monthly limit is refused before it is saved.
      await convex.mutation(api.documents.replaceResumeFile, {
        resumeId,
        newFileId: fileId,
        fileName,
        fileSize,
        content,
        rerun: options.rerunReservationId ? { reservationId: options.rerunReservationId } : {},
      });
    },
    async setTailorMeta(meta) {
      // Only the open questions: `tailoredFrom` was recorded by the save itself.
      await convex.mutation(api.documents.setResumePendingQuestions, {
        resumeId: meta.resumeId,
        pendingQuestions: meta.pendingQuestions,
      });
    },
    async setTailoring(resumeId, tailoring) {
      await convex.mutation(api.documents.refreshResumeTailoring, { resumeId, tailoring });
    },
    async saveJobMustHaves(id, mustHaves, mustHavesKey) {
      await convex.mutation(api.jobs.setMustHaves, { id, mustHaves, mustHavesKey });
    },
  };
}

/**
 * Tailors a base resume to one job with the shared writer, renders the PDF, saves it to
 * Documents (or replaces an existing tailored resume in place) and records where it came
 * from and which questions are still open. The agent API runs the same pipeline
 * (lib/resume/tailorCore.ts) with an internal-function store.
 */
export async function tailorAndSave(input: TailorAndSaveInput): Promise<TailorAndSaveResult> {
  const { convex, reservationId, ...rest } = input;
  const store = convexClientStore(convex, rest.replaceResumeId ? { rerunReservationId: reservationId } : { reservationId });
  return tailorAndSaveWith(store, rest);
}

/**
 * The answers update for a tailored resume: rewrites only the answered bullets on the
 * tailored version and replaces it in place (lib/resume/tailorCore.ts updateWithAnswersWith).
 */
export async function updateWithAnswers(
  input: AnswerUpdateInput & { convex: ConvexHttpClient; reservationId?: Id<"documentUsage"> },
): Promise<TailorAndSaveResult> {
  const { convex, reservationId, ...rest } = input;
  return updateWithAnswersWith(convexClientStore(convex, { rerunReservationId: reservationId }), rest);
}

/**
 * Runs `work` with a document slot held by `reserve` (usage.reserveDocument or
 * usage.reserveRerun), and gives the slot back if the work throws. The save inside `work`
 * confirms the slot, after which a release does nothing.
 */
export async function withReservation<R extends { allowed: boolean; reservationId?: Id<"documentUsage"> }, T>(
  convex: ConvexHttpClient,
  reservation: R,
  work: (reservationId: Id<"documentUsage"> | undefined) => Promise<T>,
): Promise<T> {
  try {
    return await work(reservation.reservationId);
  } catch (error) {
    if (reservation.reservationId) {
      await convex.mutation(api.usage.releaseDocument, { reservationId: reservation.reservationId }).catch(() => undefined);
    }
    throw error;
  }
}
