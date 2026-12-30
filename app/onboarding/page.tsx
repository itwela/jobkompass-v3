'use client'

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useConvex, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/providers/jkAuthProvider";
import JkOnboardingShell from "@/app/jk-components/jk-onboarding/jkOnboardingShell";
import {
  JkOnbExampleAside, JkOnbExampleStep, JkOnbJobAside, JkOnbJobStep, JkOnbReadyAside, JkOnbReadyStep, JkOnbResumeAside, JkOnbResumeStep,
  type OnbBase, type OnbJob, type OnbResult,
} from "@/app/jk-components/jk-onboarding/jkOnboardingSteps";
import { logStep } from "@/lib/account/logStep";
import { SETUP_STEPS } from "@/convex/accountEventsModel";
import { toDownloadFileName } from "@/lib/downloadFileName";
import type { ResumeContent } from "@/lib/resume/types";
import JkResumeQuestionsCard, { JkResumeScorecardLine } from "@/app/jk-components/jk-resume-questions/jkResumeQuestionsCard";
import { usableQuestions, usableScorecard, type BulletQuestion, type ResumeScorecard } from "@/app/jk-components/jk-resume-questions/types";

const ART = { 1: "papers", 2: "chart", 3: "signal" } as const;
const FOOTNOTE = { 1: "PDF or plain text · you can edit everything later", 2: "Works with any job board or company careers page", 3: undefined } as const;

/** First run after sign-up: base resume, one saved job, one tailored resume. */
export default function OnboardingPage() {
  const router = useRouter();
  const convex = useConvex();
  const { isAuthenticated, isLoading } = useAuth();
  const resumes = useQuery(api.documents.listResumes, isAuthenticated ? {} : "skip");

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [example, setExample] = useState(false);
  const [base, setBase] = useState<OnbBase | null>(null);
  const [job, setJob] = useState<OnbJob | null>(null);
  // The tailor route also returns questions about bullets missing a number, and a scorecard.
  const [result, setResult] = useState<(OnbResult & { questions?: BulletQuestion[]; scorecard?: ResumeScorecard | null }) | null>(null);
  const [tailorError, setTailorError] = useState<{ text: string; code?: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const tailoring = useRef<string | null>(null);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace("/auth?mode=signup");
  }, [isLoading, isAuthenticated, router]);

  // The "try an example" reminder email lands straight on it.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("example") === "1") setExample(true);
  }, []);

  // Someone who already has a base resume starts with it filled in.
  useEffect(() => {
    if (base || !resumes) return;
    const existing = resumes.find((r) => r.isActive && r.content) ?? null;
    if (existing) setBase({ content: existing.content as ResumeContent, fileName: null, label: existing.name });
  }, [resumes, base]);

  const tailor = useCallback(async (forJob: OnbJob) => {
    if (tailoring.current === forJob.jobId) return;
    tailoring.current = forJob.jobId;
    setTailorError(null);
    setResult(null);
    try {
      const res = await fetch("/api/onboarding/tailor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: forJob.jobId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || "The resume could not be written this time."), { code: data.code });
      setResult({ ...(data as OnbResult), questions: usableQuestions(data.questions), scorecard: usableScorecard(data.scorecard) });
    } catch (e) {
      const err = e as Error & { code?: string };
      setTailorError({ text: err.message || "Could not reach JobKompass.", code: err.code });
      tailoring.current = null;
    }
  }, []);

  useEffect(() => {
    if (step === 3 && job && !result) void tailor(job);
  }, [step, job, result, tailor]);

  // Which step they are on, so it is clear where people stop (convex/accountEventsModel.ts).
  useEffect(() => {
    if (isAuthenticated) logStep("setup_step", SETUP_STEPS[step - 1]);
  }, [isAuthenticated, step]);

  const download = async () => {
    if (!result) return;
    setDownloading(true);
    try {
      // Answering questions rewrites the resume: take the document's current file.
      const live = resumes?.find((r) => String(r._id) === String(result.resumeId)) as { fileId?: string } | undefined;
      const url = await convex.query(api.documents.getFileUrl, { fileId: (live?.fileId ?? result.storageId) as Id<"_storage"> });
      if (!url) throw new Error("missing");
      const blob = await (await fetch(url)).blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = toDownloadFileName(result.fileName.replace(/\.pdf$/i, ""));
      document.body.appendChild(a);
      a.click();
      a.remove();
      logStep("resume_downloaded");
      // Revoking straight away can cancel the download on mobile Safari.
      setTimeout(() => URL.revokeObjectURL(href), 60_000);
    } catch {
      setTailorError({ text: "The PDF could not be downloaded. It is saved in My Documents." });
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading || !isAuthenticated) return <div className="min-h-dvh bg-background" />;

  const skip = () => { logStep("setup_skipped", SETUP_STEPS[step - 1]); router.push("/app"); };
  const aside = example ? <JkOnbExampleAside /> : step === 1 ? <JkOnbResumeAside base={base} /> : step === 2 ? <JkOnbJobAside job={job} /> : <JkOnbReadyAside base={base} result={result} job={job} />;

  return (
    <JkOnboardingShell
      step={step}
      art={ART[step]}
      example={example}
      onBack={example ? () => setExample(false) : step > 1 ? () => setStep((s) => (s - 1) as 1 | 2) : undefined}
      onSkip={step === 3 ? skip : undefined}
      aside={aside}
      footnote={example ? undefined : FOOTNOTE[step]}
    >
      {example && <JkOnbExampleStep onStart={() => setExample(false)} />}
      {step === 1 && !example && <JkOnbResumeStep base={base} onBase={setBase} onContinue={() => setStep(2)} onSkip={skip} onExample={() => { logStep("sample_opened"); setExample(true); window.scrollTo(0, 0); }} />}
      {step === 2 && (
        <JkOnbJobStep
          job={job}
          onJob={(j) => { setJob(j); setResult(null); tailoring.current = null; }}
          onBack={() => setStep(1)}
          onWrite={() => setStep(3)}
          onSkip={skip}
        />
      )}
      {step === 3 && (
        <JkOnbReadyStep
          job={job}
          result={result}
          error={tailorError}
          onRetry={() => job && void tailor(job)}
          onDownload={download}
          downloading={downloading}
          onOpenJobs={() => router.push("/app?mode=my-jobs")}
        />
      )}
      {step === 3 && result && (
        <div className="mt-6 space-y-3">
          <JkResumeScorecardLine
            scorecard={result.scorecard}
            resumeId={result.resumeId}
            onUpdated={(r) => setResult((prev) => prev ? {
              ...prev,
              ...(r.content && typeof r.content === "object" ? { content: r.content as ResumeContent } : {}),
              scorecard: usableScorecard(r.scorecard) ?? prev.scorecard,
            } : prev)}
          />
          {result.resumeId && (result.questions?.length ?? 0) > 0 && (
            <JkResumeQuestionsCard
              key="onboarding-questions"
              resumeId={result.resumeId}
              questions={result.questions!}
              onUpdated={(r) => setResult((prev) => prev ? {
                ...prev,
                resumeId: r.resumeId || prev.resumeId,
                ...(r.content && typeof r.content === "object" ? { content: r.content as ResumeContent } : {}),
                ...(r.changes ? { changes: r.changes } : {}),
                ...(r.marks ? { marks: r.marks } : {}),
                scorecard: usableScorecard(r.scorecard) ?? prev.scorecard,
              } : prev)}
            />
          )}
        </div>
      )}
    </JkOnboardingShell>
  );
}
