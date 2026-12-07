/**
 * Staged progress for the long waits (saving a job, reading a resume, writing one).
 *
 * Each of these waits is one POST with no progress events, so the steps advance on a
 * timer that follows what the server does in order. The last step never finishes on
 * its own: only the response ends the wait. Past the estimate the screen says it is
 * still working instead of pretending to be done.
 */

export interface WaitStep {
  label: string;
  /** Roughly how long this step takes. The last step's value only counts toward the total. */
  ms: number;
}

export interface WaitPlan {
  /** Shown under the steps, e.g. "This can take up to a minute." */
  estimate: string;
  /** After this long, the calm "still working" line shows. */
  estimateMs: number;
  /** Shown once the wait runs past estimateMs. */
  slowNote: string;
  steps: WaitStep[];
}

export interface WaitProgress {
  /** Index of the step in progress. Never past the last step. */
  active: number;
  /** True once the wait has run past the plan's estimate. */
  overdue: boolean;
}

/** Which step is in progress after `elapsedMs`, and whether the estimate has passed. */
export function waitProgress(plan: WaitPlan, elapsedMs: number): WaitProgress {
  const last = plan.steps.length - 1;
  let active = 0;
  let end = 0;
  for (let i = 0; i < last; i++) {
    end += Math.max(0, plan.steps[i].ms);
    if (elapsedMs >= end) active = i + 1;
    else break;
  }
  return { active: Math.max(0, Math.min(active, last)), overdue: elapsedMs >= plan.estimateMs };
}

const JOB_SLOW = "Still working. Long postings take a little more time.";
const PULL = { label: "Pulling out the title, pay and skills", ms: 30_000 };
const SAVE_JOB = { label: "Saving it to My Jobs", ms: 4_000 };

/** A job from a link: the server fetches the page, the model reads it, then it is saved. */
export const JOB_FROM_LINK: WaitPlan = {
  estimate: "This can take up to a minute.",
  estimateMs: 60_000,
  slowNote: JOB_SLOW,
  steps: [{ label: "Opening the posting", ms: 5_000 }, PULL, SAVE_JOB],
};

/** A pasted job description: the model reads it, then it is saved. */
export const JOB_FROM_TEXT: WaitPlan = {
  estimate: "This can take up to a minute.",
  estimateMs: 60_000,
  slowNote: JOB_SLOW,
  steps: [{ label: "Reading the description", ms: 3_000 }, PULL, SAVE_JOB],
};

const RESUME_SORT = { label: "Sorting your experience, education and skills", ms: 22_000 };
const RESUME_SAVE = { label: "Saving it as your base resume", ms: 3_000 };
const RESUME_SLOW = "Still working. Longer resumes take a little more time.";

/** Onboarding step 1, PDF upload. */
export const RESUME_FROM_PDF: WaitPlan = {
  estimate: "This takes about 30 seconds.",
  estimateMs: 35_000,
  slowNote: RESUME_SLOW,
  steps: [{ label: "Reading the text in your PDF", ms: 3_000 }, RESUME_SORT, RESUME_SAVE],
};

/** Onboarding step 1, pasted text. */
export const RESUME_FROM_TEXT: WaitPlan = {
  estimate: "This takes about 30 seconds.",
  estimateMs: 35_000,
  slowNote: RESUME_SLOW,
  steps: [{ label: "Reading your text", ms: 2_000 }, RESUME_SORT, RESUME_SAVE],
};

/** Onboarding step 3: tailor the base resume, render the PDF, save it to Documents. */
export const TAILOR_RESUME: WaitPlan = {
  estimate: "This takes about a minute.",
  estimateMs: 75_000,
  slowNote: "Still working. Some postings take a little longer.",
  steps: [
    { label: "Reading the job against your resume", ms: 8_000 },
    { label: "Rewriting your resume for this job", ms: 37_000 },
    { label: "Building the PDF", ms: 10_000 },
    { label: "Saving it to Documents", ms: 5_000 },
  ],
};

/** Documents editor: "Rewrite with JobKompass" on one line. */
export const REWRITE_LINE: WaitPlan = {
  estimate: "This can take up to 30 seconds.",
  estimateMs: 30_000,
  slowNote: "Still working. This one is taking a little longer.",
  steps: [
    { label: "Reading your resume", ms: 4_000 },
    { label: "Writing a version that leads with the result", ms: 16_000 },
  ],
};
