'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { toast } from '@/lib/toast';
import { getFreeResumeTemplates, getLockedFreeResumeTemplates } from '@/lib/templates';
import { trackFirstResumeCreated, trackFreeGeneratorCompleted, trackFreeGeneratorStarted, trackResumeExported } from '@/lib/analytics/client';
import {
  clockSkew,
  isPendingStale,
  queueAction,
  readGenerateResponse,
  toLocalTime,
  type FreeResumePayload,
  type GenerateOutcome,
  type PendingQueue,
} from '@/lib/freeResumeQueue/client';
import { clearPending, loadPending, savePending } from '@/lib/freeResumeQueue/pendingStore';
import JkFreeEmailGate from '@/app/jk-components/jk-free/jkFreeEmailGate';
import JkFreeGeneratorView, { type FreeStep } from '@/app/jk-components/jk-free/jkFreeGeneratorView';
import type { FreeQueueView } from '@/app/jk-components/jk-free/jkFreeQueuePanel';

/** The line as this tab sees it. `inLine` also carries the ticket, which the view never gets. */
type QueueState =
  | (Extract<FreeQueueView, { phase: 'inLine' }> & { ticket: string; skewMs: number })
  | Exclude<FreeQueueView, { phase: 'inLine' }>;

const PDF_PREFIX = 'data:application/pdf;base64,';

export default function FreeResumeGeneratorPage() {
  const [step, setStep] = useState<FreeStep>(1);
  const [resumeText, setResumeText] = useState('');
  const [resumePdf, setResumePdf] = useState<string | null>(null);
  const [resumePdfName, setResumePdfName] = useState<string | null>(null);
  const [promptText, setPromptText] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(() => getFreeResumeTemplates()[0]?.id ?? null);
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showEmailGate, setShowEmailGate] = useState(false);
  const [gateMode, setGateMode] = useState<'signup' | 'verify' | 'limit'>('signup');
  const [gateEmail, setGateEmail] = useState('');
  const [gateName, setGateName] = useState('');
  const [verifyEmail, setVerifyEmail] = useState('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [storedEmail, setStoredEmail] = useState<string | null>(null);
  const [generatedDownloads, setGeneratedDownloads] = useState<
    { id: string; templateName: string; pdfBase64: string }[]
  >([]);

  const [queue, setQueue] = useState<QueueState | null>(null);
  // The resume waiting in line, as sent. Also saved in IndexedDB so a refresh can resume.
  const pendingRef = useRef<PendingQueue | null>(null);
  // The ticket this tab has already sent back to claim, so it is sent once.
  const claimingRef = useRef<string | null>(null);

  const addToEmailList = useMutation(api.emailList.add);
  const cancelQueueTicket = useMutation(api.freeResumeQueue.cancel);
  const inLineTicket = queue?.phase === 'inLine' ? queue.ticket : null;
  const queueStatus = useQuery(api.freeResumeQueue.status, inLineTicket ? { ticket: inLineTicket } : 'skip');
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null);
  const hasHandledVerify = useRef(false);

  const checkResult = useQuery(
    api.emailList.checkEmail,
    pendingVerifyEmail && gateMode === 'verify'
      ? { email: pendingVerifyEmail, submissionType: 'free-resume' }
      : 'skip'
  );

  const hasInput = resumeText.trim() || resumePdf;

  const forgetPending = useCallback(() => {
    pendingRef.current = null;
    claimingRef.current = null;
    void clearPending();
  }, []);

  /** Sends one free resume request and moves the page to whatever came back. */
  const runGenerate = useCallback(async (
    payload: FreeResumePayload,
    opts: { ticket?: string; claim?: boolean; pdfName?: string | null } = {},
  ) => {
    setIsGenerating(true);
    setPdfBase64(null);
    setStep(3);
    if (opts.claim) {
      // The server spends the ticket as soon as it reads it, before the resume is made.
      // Forget it now so a refresh mid-run starts clean instead of finding a used ticket.
      pendingRef.current = null;
      void clearPending();
    }
    let outcome: GenerateOutcome;
    try {
      const res = await fetch('/api/free-resume/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, acceptsQueue: true, ...(opts.ticket ? { queueTicket: opts.ticket } : {}) }),
      });
      let data: Record<string, unknown> = {};
      try {
        data = await res.json();
      } catch {
        data = { error: `Server error (${res.status} ${res.statusText})` };
      }
      outcome = readGenerateResponse(res, data);
    } catch (err) {
      // No answer. A waiting place stays saved for "Try again"; a claim already forgot its ticket.
      claimingRef.current = null;
      setQueue(null);
      setIsGenerating(false);
      const msg = err instanceof Error ? err.message : String(err);
      toast.error('Something went wrong. Please try again.', { description: msg, duration: 10000 });
      console.error(err);
      return;
    }
    setIsGenerating(false);

    if (outcome.kind === 'queued') {
      const now = Date.now();
      const skewMs = clockSkew(outcome.readyAt, outcome.waitMs, now);
      const prev = pendingRef.current;
      const joinedAt = prev?.ticket === outcome.ticket ? prev.joinedAt : now;
      const pending: PendingQueue = {
        v: 1,
        ticket: outcome.ticket,
        readyAt: outcome.readyAt,
        expiresAt: outcome.expiresAt,
        skewMs,
        joinedAt,
        payload,
        ...(opts.pdfName ? { pdfName: opts.pdfName } : {}),
        savedAt: now,
      };
      pendingRef.current = pending;
      void savePending(pending);
      setQueue({ phase: 'inLine', ticket: outcome.ticket, skewMs, joinedAt, deadline: toLocalTime(outcome.readyAt, skewMs) });
      return;
    }

    // Any other answer means the server used, ignored or refused the ticket. Either way it is done.
    forgetPending();
    if (opts.ticket && outcome.kind !== 'pdf' && outcome.kind !== 'ticketUsed') {
      // Refused before it could claim (say the email hit its free limit meanwhile): give the
      // spot back so it doesn't hold this network's one place in line until it expires.
      cancelQueueTicket({ ticket: opts.ticket }).catch(() => {});
    }
    switch (outcome.kind) {
      case 'pdf': {
        setQueue(null);
        setPdfBase64(outcome.pdfBase64);
        trackFreeGeneratorCompleted(payload.templateId);
        trackFirstResumeCreated('free_generator', 'free_generator', payload.templateId);
        const templateName = getFreeResumeTemplates().find((t) => t.id === payload.templateId)?.name ?? payload.templateId;
        setGeneratedDownloads((prev) => [...prev, { id: crypto.randomUUID(), templateName, pdfBase64: outcome.pdfBase64 }]);
        toast.success('Resume formatted successfully!');
        return;
      }
      case 'alreadyQueued':
        setQueue({ phase: 'alreadyInLine', deadline: Date.now() + outcome.waitMs });
        return;
      case 'ticketUsed':
        setQueue({ phase: 'ticketUsed' });
        return;
      case 'rateLimited':
        setQueue(null);
        toast.error(outcome.message, { duration: 10000 });
        return;
      case 'limitReached':
        setQueue(null);
        toast.error(outcome.message, { description: outcome.details, duration: 10000 });
        setShowEmailGate(true);
        setGateMode('limit');
        return;
      case 'emailRejected':
        setQueue(null);
        toast.error(outcome.message, { description: outcome.details, duration: 10000 });
        setEmailVerified(false);
        setStoredEmail(null);
        setShowEmailGate(true);
        return;
      case 'error':
        setQueue(null);
        toast.error(outcome.message, { description: outcome.details, duration: 10000 });
        return;
    }
  }, [forgetPending, cancelQueueTicket]);

  const doGenerate = useCallback(async (emailOverride?: string) => {
    const emailToUse = emailOverride ?? storedEmail;
    if (!emailToUse || !hasInput || !selectedTemplateId) return;
    const payload: FreeResumePayload = {
      email: emailToUse,
      templateId: selectedTemplateId,
    };
    if (resumePdf) {
      payload.resumePdf = resumePdf.startsWith('data:') ? resumePdf : `${PDF_PREFIX}${resumePdf}`;
    } else {
      // Resume text stays the only source of facts. Instructions are sent separately.
      payload.resumeText = resumeText.trim();
      if (promptText.trim()) {
        payload.styleInstructions = promptText.trim();
      }
    }
    // Already in line here, or in another tab of this browser: send that ticket so the
    // server reattaches instead of answering "already in line".
    const ticket = queue?.phase === 'inLine' ? queue.ticket : (await loadPending())?.ticket;
    const claim = Boolean(ticket) && queue?.phase === 'inLine' && queueStatus?.status === 'ready';
    if (claim && ticket) claimingRef.current = ticket;
    await runGenerate(payload, { ticket, claim, pdfName: resumePdf ? resumePdfName : null });
  }, [storedEmail, resumeText, resumePdf, resumePdfName, promptText, hasInput, selectedTemplateId, queue, queueStatus, runGenerate]);

  // A refresh (or a second tab) picks up a resume that was waiting in line.
  useEffect(() => {
    let alive = true;
    void loadPending().then((pending) => {
      if (!alive || !pending) return;
      if (isPendingStale(pending, Date.now())) {
        void clearPending();
        return;
      }
      pendingRef.current = pending;
      const p = pending.payload;
      if (p.resumePdf) {
        setResumePdf(p.resumePdf.startsWith(PDF_PREFIX) ? p.resumePdf.slice(PDF_PREFIX.length) : p.resumePdf);
        setResumePdfName(pending.pdfName ?? 'resume.pdf');
        setResumeText('');
      } else {
        setResumeText(p.resumeText ?? '');
        setPromptText(p.styleInstructions ?? '');
      }
      setSelectedTemplateId(p.templateId);
      setStoredEmail(p.email);
      setEmailVerified(true);
      setQueue({
        phase: 'inLine',
        ticket: pending.ticket,
        skewMs: pending.skewMs,
        joinedAt: pending.joinedAt,
        deadline: toLocalTime(pending.readyAt, pending.skewMs),
      });
      setStep(3);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Follow the ticket: move the countdown, run when it's our turn, or stop when it's gone.
  useEffect(() => {
    if (queue?.phase !== 'inLine') return;
    const action = queueAction(queueStatus, claimingRef.current === queue.ticket);
    if (!action) return;
    const pending = pendingRef.current?.ticket === queue.ticket ? pendingRef.current : null;
    switch (action.type) {
      case 'wait': {
        const deadline = toLocalTime(action.readyAt, queue.skewMs);
        if (deadline !== queue.deadline) setQueue({ ...queue, deadline });
        if (pending && (pending.readyAt !== action.readyAt || pending.expiresAt !== action.expiresAt)) {
          pendingRef.current = { ...pending, readyAt: action.readyAt, expiresAt: action.expiresAt };
          void savePending(pendingRef.current);
        }
        return;
      }
      case 'claim':
        if (!pending) {
          forgetPending();
          setQueue({ phase: 'expired' });
          return;
        }
        claimingRef.current = queue.ticket;
        void runGenerate(pending.payload, { ticket: queue.ticket, claim: true, pdfName: pending.pdfName });
        return;
      case 'claiming':
        return;
      case 'expired':
        forgetPending();
        setQueue({ phase: 'expired' });
        return;
      case 'cancelled':
        forgetPending();
        setQueue(null);
        setStep(2);
        return;
      case 'usedElsewhere':
        forgetPending();
        setQueue({ phase: 'ticketUsed' });
        return;
    }
  }, [queue, queueStatus, runGenerate, forgetPending]);

  const handleLeaveQueue = useCallback(() => {
    const ticket = queue?.phase === 'inLine' ? queue.ticket : null;
    forgetPending();
    setQueue(null);
    setStep(hasInput ? 2 : 1);
    if (ticket) cancelQueueTicket({ ticket }).catch(() => {});
  }, [queue, forgetPending, hasInput, cancelQueueTicket]);

  const handleQueueBack = useCallback(() => {
    setQueue(null);
    setStep(hasInput ? 2 : 1);
  }, [hasInput]);

  const handleQueueRetry = useCallback(() => {
    setQueue(null);
    if (hasInput && storedEmail) void doGenerate();
    else setStep(1);
  }, [hasInput, storedEmail, doGenerate]);

  const handleGenerateClick = useCallback(() => {
    if (!hasInput) {
      toast.error('Please paste your resume text or upload a PDF');
      return;
    }
    if (!selectedTemplateId) {
      toast.error('Please select a template first');
      return;
    }
    trackFreeGeneratorStarted(selectedTemplateId);
    if (!emailVerified || !storedEmail) {
      setShowEmailGate(true);
      setGateMode('signup');
      setGateEmail('');
      setGateName('');
      setVerifyEmail('');
      return;
    }
    doGenerate();
  }, [hasInput, selectedTemplateId, emailVerified, storedEmail, doGenerate]);

  const handlePdfFile = (file: File) => {
    if (file.type !== 'application/pdf') {
      toast.error('Please upload a PDF file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('PDF must be under 5MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.includes(',') ? result.split(',')[1]! : result;
      setResumePdf(base64);
      setResumePdfName(file.name);
      setResumeText('');
      setPromptText('');
    };
    reader.readAsDataURL(file);
  };

  const clearPdf = () => {
    setResumePdf(null);
    setResumePdfName(null);
  };

  const runGenerateAfterVerify = useCallback(
    (email: string) => {
      setEmailVerified(true);
      setStoredEmail(email);
      setShowEmailGate(false);
      setVerifyEmail('');
      setPendingVerifyEmail(null);
      setGateMode('signup');
      toast.success('Email verified! Generating...');
      doGenerate(email);
    },
    [doGenerate]
  );

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gateName.trim()) {
      toast.error('Please enter your name');
      return;
    }
    if (!gateEmail.trim()) {
      toast.error('Please enter your email');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(gateEmail.trim())) {
      toast.error('Please enter a valid email');
      return;
    }
    try {
      const result = await addToEmailList({
        email: gateEmail.trim().toLowerCase(),
        name: gateName.trim(),
        submissionType: 'free-resume',
      });
      const email = gateEmail.trim().toLowerCase();
      if (result.success) {
        setEmailVerified(true);
        setStoredEmail(email);
        setShowEmailGate(false);
        toast.success(
          result.alreadyExisted
            ? "You're already on the list. Generating..."
            : "You're in! Generating your resume..."
        );
        doGenerate(email);
      } else {
        toast.error(result.message || 'Failed to sign up');
      }
    } catch {
      toast.error('Something went wrong. Please try again.');
    }
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const email = verifyEmail.trim();
    if (!email) {
      toast.error('Please enter your email');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      toast.error('Please enter a valid email');
      return;
    }
    setPendingVerifyEmail(email.toLowerCase());
    hasHandledVerify.current = false;
  };

  useEffect(() => {
    if (gateMode !== 'verify' || !pendingVerifyEmail || hasHandledVerify.current) return;
    if (checkResult === undefined) return;
    hasHandledVerify.current = true;
    if (checkResult.found) {
      runGenerateAfterVerify(pendingVerifyEmail);
    } else {
      toast.error('Email not found. Please sign up first.');
      setVerifyEmail('');
      setPendingVerifyEmail(null);
    }
  }, [gateMode, pendingVerifyEmail, checkResult, runGenerateAfterVerify]);

  const handleDownload = (pdfBase64ToUse?: string) => {
    const b64 = pdfBase64ToUse ?? pdfBase64;
    if (!b64) return;
    const link = document.createElement('a');
    link.href = `data:application/pdf;base64,${b64}`;
    link.download = 'formatted-resume.pdf';
    link.click();
    trackResumeExported({ method: 'download', template_id: selectedTemplateId });
  };

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    setPdfBase64(null);
  };

  const handleLockedTemplate = (templateName: string) => {
    toast.info(`${templateName} is a premium template`, {
      description: 'Subscribe to JobKompass to generate resumes with this design.',
    });
  };

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Free Resume Generator',
    description:
      'Paste your resume text — we extract and format it into a professional PDF for free. Extract experience, education, skills automatically. Download in seconds. No signup required to start.',
    applicationCategory: 'BusinessApplication',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    featureList: [
      'Free resume generation',
      'Upload PDF or paste text',
      'Automatic extraction of experience, education, skills',
      'Professional PDF formatting',
      'Download formatted resume',
      'No signup required to access',
    ],
    url: 'https://www.myjobkompass.com/free-resume-generator',
    author: { '@type': 'Organization', name: 'JobKompass' },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <JkFreeGeneratorView
        step={step}
        onStep={setStep}
        resumeText={resumeText}
        onResumeText={setResumeText}
        pdfName={resumePdf ? resumePdfName || 'resume.pdf' : null}
        onPdfFile={handlePdfFile}
        onClearPdf={clearPdf}
        promptText={promptText}
        onPromptText={setPromptText}
        freeTemplates={getFreeResumeTemplates()}
        lockedTemplates={getLockedFreeResumeTemplates()}
        selectedTemplateId={selectedTemplateId}
        onSelectTemplate={handleSelectTemplate}
        onLockedTemplate={handleLockedTemplate}
        onGenerate={handleGenerateClick}
        isGenerating={isGenerating}
        pdfBase64={pdfBase64}
        onDownload={handleDownload}
        downloads={generatedDownloads}
        storedEmail={emailVerified ? storedEmail : null}
        onNeedInput={() => toast.error('Paste your resume text or upload a PDF first')}
        queue={queue}
        onLeaveQueue={handleLeaveQueue}
        onQueueBack={handleQueueBack}
        onQueueRetry={handleQueueRetry}
      />

      <JkFreeEmailGate
        open={showEmailGate}
        onOpenChange={setShowEmailGate}
        mode={gateMode}
        onMode={setGateMode}
        name={gateName}
        onName={setGateName}
        email={gateEmail}
        onEmail={setGateEmail}
        verifyEmail={verifyEmail}
        onVerifyEmail={setVerifyEmail}
        onSignup={handleSignupSubmit}
        onVerify={handleVerifySubmit}
      />
    </>
  );
}
