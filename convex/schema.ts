import { defineSchema, defineTable } from "convex/server";
import { jobSourceValidator } from "./jobSourceValidator";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { tailoringValidator } from "./tailoring";

const documentsTables = {
  resumes: defineTable({
    userId: v.string(),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    isActive: v.optional(v.boolean()),
    // File storage fields for uploaded resumes
    fileId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    fileType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    // Labels and tags for organization
    label: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    // Organization: at most one folder per document (see documentFolders).
    folderId: v.optional(v.id("documentFolders")),
    isFavorite: v.optional(v.boolean()),
    template: v.optional(v.string()), // Template used for this resume (e.g., "modern", "classic", "minimalist")
    // Flexible content field - can be any JSON structure
    content: v.optional(v.any()),
    // Track when user has seen/viewed this document
    seenAt: v.optional(v.number()),
    // Random public id for /r/<shareId>; unset means the resume is private
    shareId: v.optional(v.string()),
    // Set when chat tailored this resume to a saved job: what changed (derived by
    // diffing against the base resume), the marks on the page, and must-haves coverage.
    tailoring: v.optional(tailoringValidator),
    // Base resume only: the user's answers to bullet questions. Facts reused by every
    // later tailored resume so the model never has to guess a number.
    bulletAnswers: v.optional(v.array(v.object({
      section: v.union(v.literal("experience"), v.literal("projects")),
      index: v.number(),
      bullet: v.string(),
      answer: v.string(),
      answeredAt: v.number(),
    }))),
    // Tailored resume only: which base it came from, and the questions still open.
    tailoredFrom: v.optional(v.object({
      baseResumeId: v.id("resumes"),
      jobId: v.optional(v.id("jobs")),
    })),
    pendingQuestions: v.optional(v.array(v.object({
      id: v.string(),
      section: v.union(v.literal("experience"), v.literal("projects")),
      index: v.number(),
      bullet: v.string(),
      question: v.string(),
      example: v.optional(v.string()),
    }))),
    // When this resume was rewritten in place by the AI writer. Each is a used document.
    rerunsAt: v.optional(v.array(v.number())),
    // When the first answers update on this resume ran. That one is free and adds no
    // rerunsAt stamp; unset means the free update is still available (convex/documentCount.ts).
    freeUpdateUsedAt: v.optional(v.number()),
    // The user's own resume (Documents upload or paste, onboarding import), not written by
    // the AI. Never counts as an AI document, even once it has a PDF.
    uploaded: v.optional(v.boolean()),
  }).index("by_user", ["userId"]).index("by_shareId", ["shareId"]).index("by_fileId", ["fileId"]),
  resumeIRs: defineTable({
    userId: v.string(),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    ir: v.any(),
    meta: v.optional(v.object({
      template: v.optional(v.string()),
      lastEditedISO: v.optional(v.string()),
      version: v.optional(v.number()),
    })),
    isActive: v.optional(v.boolean()),
  }).index("by_user", ["userId"]),

  coverLetters: defineTable({
    userId: v.string(),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    isActive: v.optional(v.boolean()),
    // File storage fields for generated cover letters
    fileId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    fileType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    // Labels and tags for organization
    label: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    // Organization: at most one folder per document (see documentFolders).
    folderId: v.optional(v.id("documentFolders")),
    isFavorite: v.optional(v.boolean()),
    template: v.optional(v.string()),
    // Flexible content field - stores the input used to generate the cover letter
    content: v.optional(v.any()),
    // Track when user has seen/viewed this document
    seenAt: v.optional(v.number()),
  }).index("by_user", ["userId"]).index("by_fileId", ["fileId"]),

  // Append-only ledger of AI documents used (convex/documentUsage.ts). One row per counted
  // generation: a new resume or cover letter, or a paid answers update (re-run). Written by
  // the server when the document is saved and never removed when the document is deleted,
  // so deleting or duplicating cannot hand quota back. A row with `pendingUntil` is a
  // reservation taken before the AI work starts; it is confirmed on save (the field is
  // cleared) or removed if the work fails, and stops counting once it expires.
  documentUsage: defineTable({
    userId: v.string(),
    kind: v.union(
      v.literal("resume"),
      v.literal("coverLetter"),
      v.literal("rerun"),
      // Documents counted from live rows before the ledger existed, written once so a later
      // delete cannot lower the count (see convex/documentUsage.ts carryOver).
      v.literal("carryover"),
    ),
    at: v.number(),
    documentId: v.optional(v.string()),
    pendingUntil: v.optional(v.number()),
    // A claim on one resume's free answers update. Never counts against the limit.
    free: v.optional(v.boolean()),
  }).index("by_user_at", ["userId", "at"]),

  documentFolders: defineTable({
    userId: v.string(),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  emailTemplates: defineTable({
    userId: v.string(),
    name: v.string(),
    type: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    content: v.object({
      template: v.string(),
      variables: v.array(v.string()),
      defaultValues: v.optional(v.record(v.string(), v.string())),
    }),
  }).index("by_user_and_type", ["userId", "type"]),

  resources: defineTable({
    userId: v.optional(v.string()), // Legacy field for backward compatibility
    username: v.optional(v.string()), // Username for user identification
    type: v.string(), // 'resource', 'link', etc.
    title: v.string(),
    url: v.optional(v.string()), // Optional: a "note" entry has no URL
    description: v.optional(v.string()),
    notes: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    category: v.optional(v.string()), // Optional category for filtering
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  jobs: defineTable({
    userId: v.optional(v.string()), // Legacy field for backward compatibility
    username: v.optional(v.string()), // Username for user identification
    company: v.string(),
    title: v.string(),
    link: v.string(),
    status: v.string(), // e.g., "Interested", "Applied", "Follow Up", "Callback", "Interviewing", "Rejected", "Offered"
    compensation: v.optional(v.string()), // e.g., "$100k-$150k", "€60k", "Competitive"
    keywords: v.optional(v.array(v.string())),
    skills: v.optional(v.array(v.string())),
    description: v.optional(v.string()),
    dateApplied: v.optional(v.string()),
    interviewed: v.optional(v.boolean()),
    easyApply: v.optional(v.string()), // "Yes" or "No"
    resumeUsed: v.optional(v.string()),
    coverLetterUsed: v.optional(v.string()),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    // Track when user has seen/viewed this job
    seenAt: v.optional(v.number()),
    // Every status change with its time, oldest first (appended by jobs.add / jobs.update).
    statusHistory: v.optional(v.array(v.object({ status: v.string(), at: v.number() }))),
    // Must-haves read from the description once, so every tailor run scores the same list.
    // mustHavesKey fingerprints the description they came from (lib/chat/mustHaves.ts).
    mustHaves: v.optional(v.array(v.string())),
    mustHavesKey: v.optional(v.string()),
    // Where the job came from (Gmail, Outlook, a site online, the extension). Set when the job
    // is added (lib/jkJobSource.ts buildJobSource); older jobs have none and the UI derives it.
    source: v.optional(jobSourceValidator),
  }).index("by_user", ["userId"])
    .index("by_username", ["username"]),

  // Follow-ups sent on a job (convex/jobFollowUps.ts), one row per message. A separate table,
  // so logging one never rewrites the job. Checked by convex/jobFollowUpLog.ts before insert.
  jobFollowUps: defineTable({
    userId: v.string(), // convex_user_id, same owner as the job
    jobId: v.id("jobs"),
    sentAt: v.number(), // ms since epoch
    channel: v.union(v.literal("email"), v.literal("linkedin")),
    recipient: v.string(), // name, email address or LinkedIn handle
    followUpNumber: v.number(), // 1, 2, ...
    totalFollowUps: v.optional(v.number()), // how many are planned, for "1 of 2"
    subject: v.optional(v.string()),
    summary: v.string(),
    body: v.optional(v.string()), // the full message, when the agent sends it
    loggedBy: v.optional(v.string()), // agent name, from the key or X-Agent-Name
  }).index("by_job", ["jobId"])
    .index("by_user", ["userId"]),

  // Chrome extension API keys for saving job listings
  extensionApiKeys: defineTable({
    userId: v.string(), // convex_user_id
    key: v.string(), // The API key string (jk_...)
    isActive: v.boolean(),
    createdAt: v.number(),
    lastUsedAt: v.number(),
  }).index("by_user", ["userId"])
    .index("by_key", ["key"]),

  threads: defineTable({
    userId: v.optional(v.string()), // Use convex_user_id as the sole identifier
    username: v.string(), // Keep for backward compatibility
    title: v.string(), // Auto-generated from first message
    createdAt: v.number(),
    updatedAt: v.number(),
    lastMessageAt: v.number(),
    messageCount: v.number(),
    contextWindowExceeded: v.optional(v.boolean()), // True if this thread exceeded the AI context window
  }).index("by_user", ["userId"])
    .index("by_username", ["username"])
    .index("by_username_and_updated", ["username", "updatedAt"]),

  messages: defineTable({
    threadId: v.id("threads"),
    username: v.optional(v.string()), // Use username instead of userId (optional for backward compatibility)
    userId: v.optional(v.string()), // Legacy field for backward compatibility
    role: v.string(), // 'user' or 'assistant'
    content: v.string(),
    createdAt: v.number(),
    toolCalls: v.optional(v.array(v.object({
      name: v.string(),
      arguments: v.any(),
      result: v.any(),
    }))),
  }).index("by_thread", ["threadId"])
    .index("by_thread_and_created", ["threadId", "createdAt"]),
};

const schema = defineSchema({
  ...authTables,
  ...documentsTables,
  emailAccounts: defineTable({
    userId: v.string(), // convex_user_id
    email: v.string(),
    accessToken: v.string(),
    refreshToken: v.string(),
    tokenExpiresAt: v.number(),
    historyId: v.optional(v.string()), // Gmail checkpoint cursor; unset until first poll
    // "paused" = user-initiated stop. Tokens stay valid and historyId is left alone, so
    // resuming picks up from the old checkpoint and catches up on the pause gap. Distinct
    // from "revoked", which means Google cut us off and a reconnect is required.
    status: v.union(v.literal("active"), v.literal("paused"), v.literal("revoked")),
    pausedAt: v.optional(v.number()),
    connectedAt: v.number(),
  }).index("by_user", ["userId"]),

  jobLeads: defineTable({
    userId: v.string(), // convex_user_id
    sourceAccountId: v.id("emailAccounts"),
    sourceType: v.union(v.literal("personal_outreach"), v.literal("digest_listing")),
    company: v.string(),
    role: v.string(),
    senderEmail: v.optional(v.string()),
    rawSnippet: v.string(),
    originalMessageId: v.string(), // Gmail internal message id
    rfcMessageId: v.optional(v.string()), // RFC Message-ID header, needed for In-Reply-To/References
    threadId: v.string(),
    status: v.union(
      v.literal("new"),
      v.literal("pending_approval"),
      v.literal("sending"),
      v.literal("sent"),
      v.literal("followed_up"),
      v.literal("replied"),
      v.literal("closed"),
      v.literal("extracted"),
      v.literal("promoted")
    ),
    draftResumeId: v.optional(v.id("resumes")),
    // Live status of the user-triggered "Generate résumé" action so the button can
    // show a real spinner until the PDF actually lands, and surface failures instead
    // of silently returning. Unset once a draftResumeId is attached (that = done).
    resumeStatus: v.optional(v.union(v.literal("generating"), v.literal("error"))),
    resumeError: v.optional(v.string()), // human-readable failure detail, shown on click
    // Human-readable reason the last "Approve & Send" failed. Set by markSendError when a
    // send throws (e.g. the Gmail account's access was revoked), cleared by `approve` on the
    // next attempt. Surfaced in the approval queue so a failed send is never silent.
    sendError: v.optional(v.string()),
    draftMessage: v.optional(v.string()),
    isFollowUp: v.optional(v.boolean()),
    approvedAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    followUpSentAt: v.optional(v.number()),
    promotedAt: v.optional(v.number()),
    classificationError: v.optional(v.boolean()),
    emailReceivedAt: v.optional(v.number()), // Gmail internalDate — when the email arrived
    seenAt: v.optional(v.number()), // when the user first opened/clicked the lead (unset = new)
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_status", ["status"])
    .index("by_user_and_status", ["userId", "status"]),

  // Extend users table with custom fields
  users: defineTable({
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    image: v.optional(v.string()),
    isAnonymous: v.optional(v.boolean()),
    username: v.optional(v.string()), // Username field (optional for backward compatibility)
    resumePreferences: v.optional(v.array(v.string())), // User's resume generation preferences
    defaultTemplate: v.optional(v.string()), // Resume template id used when none is chosen (jake | joseph | mar)
    lastSignInAt: v.optional(v.number()), // Timestamp of last sign-in
    convex_user_id: v.optional(v.string()), // Convex user ID stored as string for subscription matching
  })
    .index("email", ["email"])
    .index("by_username", ["username"])
    .index("by_convex_user_id", ["convex_user_id"]),

  // Waitlist table (deprecated - use emailList with submissionType: 'waitlist')
  waitlist: defineTable({
    email: v.string(),
    name: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_email", ["email"]),

  // Email list - unified table for lead capture (free-resume, waitlist, etc.)
  emailList: defineTable({
    email: v.string(),
    name: v.string(),
    submissionType: v.string(), // 'free-resume' | 'waitlist' | etc.
    createdAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_email_and_type", ["email", "submissionType"])
    .index("by_submission_type", ["submissionType"]),

  // Contacts table - contact form submissions
  contacts: defineTable({
    name: v.string(),
    email: v.string(),
    subject: v.string(),
    message: v.string(),
    createdAt: v.number(),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  })
    .index("by_email", ["email"])
    .index("by_created_at", ["createdAt"]),

  // Subscriptions table
  subscriptions: defineTable({
    userId: v.string(),
    name: v.optional(v.string()), // User's name for debugging
    stripeSubscriptionId: v.string(), // Stripe subscription ID
    stripeCustomerId: v.string(), // Stripe customer ID
    planId: v.string(), // Your plan identifier (e.g., "free", "pro", "enterprise")
    status: v.string(), // "active", "trialing", "past_due", "canceled", etc.
    currentPeriodStart: v.number(),
    currentPeriodEnd: v.number(),
    trialEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.boolean(),
    // Lifetime ($99, one payment). Kept when a Premium subscription is written over the row,
    // so the person falls back to Lifetime when that subscription ends.
    lifetimePurchasedAt: v.optional(v.number()),
    lifetimePaymentId: v.optional(v.string()),
    // Set when Lifetime was taken away because its payment was fully refunded or charged back.
    lifetimeRevokedAt: v.optional(v.number()),
    lifetimeRevokedPaymentId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"])
    .index("by_stripe_subscription", ["stripeSubscriptionId"])
    .index("by_lifetime_payment", ["lifetimePaymentId"]),

  // Referrals table
  referrals: defineTable({
    referrerUserId: v.string(), // User who referred
    referredUserId: v.string(), // User who was referred
    paddleReferralId: v.optional(v.string()),
    status: v.string(), // "pending", "active", "completed"
    rewardAmount: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_referrer", ["referrerUserId"])
    .index("by_referred", ["referredUserId"]),

  // Free Resume Generator stats - track usage for analytics / portfolio
  freeResumeGenerations: defineTable({
    email: v.optional(v.string()), // Track by email for unauthenticated limit (2 per email)
    createdAt: v.number(),
    inputType: v.union(v.literal("text"), v.literal("pdf")),
    textCharacterCount: v.number(),
    pdfSizeBytes: v.optional(v.number()),
    templateId: v.string(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_input_type", ["inputType"])
    .index("by_email", ["email"]),

  // The free generator's line: one row per over-limit request waiting for its IP's next
  // window (convex/freeResumeQueue.ts). Only the IP hash, a random ticket, a status and
  // times. The resume, PDF and email stay in the browser and are never sent here.
  freeResumeQueue: defineTable({
    key: v.string(), // "ip:<32 hex>" from lib/rateLimit/anonymousKey.ts, never a raw IP
    ticket: v.string(), // 32 random hex characters; the browser's handle for this spot
    status: v.union(
      v.literal("waiting"),
      v.literal("ready"),
      v.literal("claimed"),
      v.literal("expired"),
      v.literal("cancelled"),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
    // Waiting: when the spot is next tried. Ready and after: when it was reserved.
    readyAt: v.number(),
    // Waiting: give up after this. Ready: the claim deadline.
    expiresAt: v.number(),
    // Times the spot was gone at readyAt and the try was moved later.
    attempts: v.optional(v.number()),
  })
    .index("by_ticket", ["ticket"])
    .index("by_key_and_status", ["key", "status"])
    .index("by_status_and_expires", ["status", "expiresAt"])
    .index("by_status_and_updated", ["status", "updatedAt"]),

  // What a person did in their own account, whether it worked and why not. Names, outcomes and
  // reasons come from fixed lists (convex/accountEventsModel.ts): never anything typed, a file
  // name, a job or resume text. Written by convex/accountEvents.ts, read on /admin.
  accountEvents: defineTable({
    userId: v.string(), // convex_user_id
    at: v.number(),
    event: v.string(),
    detail: v.optional(v.string()),
    outcome: v.optional(v.string()), // started | ok | failed, for a request our server handled
    reason: v.optional(v.string()),
    ms: v.optional(v.number()),
    runId: v.optional(v.string()), // lets the end of a request find its start
  })
    .index("by_user_at", ["userId", "at"])
    .index("by_at", ["at"])
    .index("by_run", ["runId"]),

  // How often the sign-up form failed, per day and reason. A count with no one attached.
  signupProblems: defineTable({ day: v.string(), reason: v.string(), count: v.number() })
    .index("by_day_reason", ["day", "reason"]),

  // Reminder emails (convex/reminders.ts): what each account was sent and whether they switched
  // them off. `token` is what the "stop these emails" link carries.
  reminders: defineTable({
    userId: v.string(), // convex_user_id
    token: v.string(),
    off: v.boolean(),
    sent: v.array(v.object({ kind: v.string(), at: v.number() })),
  })
    .index("by_user", ["userId"])
    .index("by_token", ["token"]),

  // Every email JobKompass tried to send: to whom, why, and what became of it (convex/mail.ts
  // writes, /admin reads). Codes and unsubscribe links are blanked out before they get here.
  emailLog: defineTable({
    at: v.number(),
    kind: v.string(), // convex/emailLogModel.ts
    why: v.string(),
    to: v.string(), // "" for a deleted account
    userId: v.optional(v.string()), // convex_user_id of the person it went to
    aboutId: v.optional(v.string()), // for an alert to us: the account it is about
    subject: v.string(),
    text: v.string(),
    ok: v.boolean(), // Resend took it
    httpStatus: v.optional(v.number()),
    providerId: v.optional(v.string()),
    delivery: v.optional(v.string()), // delivered | bounced | ... once Resend reports back
    deliveryAt: v.optional(v.number()),
  })
    .index("by_at", ["at"])
    .index("by_user_at", ["userId", "at"])
    .index("by_about", ["aboutId"])
    .index("by_provider", ["providerId"]),

  // How many emails of each kind went out in the current window (convex/alerts.ts).
  mailGuards: defineTable({ kind: v.string(), windowStart: v.number(), sent: v.number() })
    .index("by_kind", ["kind"]),

  // One row per request to an AI model: who caused it, what for, from where, and what it cost
  // (lib/ai/meter.ts writes them, convex/aiUsage.ts stores them, /admin reads them). Counts,
  // ids and costs only: never prompts, answers, resume text or a provider key.
  aiUsage: defineTable({
    callId: v.string(), // made by the meter; a retry of the write finds the same row
    runId: v.string(), // shared by every call one action caused
    seq: v.number(),
    attempt: v.number(),
    at: v.number(),
    userId: v.optional(v.string()), // convex_user_id; absent for a visitor with no account
    signedIn: v.boolean(),
    plan: v.string(), // plan at the time of the call; "visitor" with no account
    surface: v.string(), // web | extension | cli | free
    trigger: v.string(), // what the person did
    step: v.string(), // which model job
    model: v.string(),
    provider: v.optional(v.string()),
    keyFp: v.optional(v.string()), // sha256 fingerprint of our OpenRouter key, never the key
    clientKeyId: v.optional(v.string()), // the customer's own CLI or extension key
    status: v.string(), // ok | error | timeout
    httpStatus: v.optional(v.number()),
    finishReason: v.optional(v.string()),
    rejected: v.optional(v.string()), // a paid answer the code could not use, and why
    latencyMs: v.number(),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    reasoningTokens: v.optional(v.number()),
    cachedTokens: v.optional(v.number()),
    costUsd: v.optional(v.number()), // as OpenRouter reported it; absent = no price came back
    generationId: v.optional(v.string()),
  })
    .index("by_call", ["callId"])
    .index("by_run", ["runId"])
    .index("by_at", ["at"])
    .index("by_user_at", ["userId", "at"])
    .index("by_client_key_at", ["clientKeyId", "at"])
    .index("by_generation", ["generationId"]),

  // The same calls added up per day and combination, so /admin never reads the whole ledger.
  // When an account is deleted its rows stay as "deleted" totals (convex/accountTables.ts).
  aiUsageDaily: defineTable({
    day: v.string(), // YYYY-MM-DD in REPORT_TZ
    sig: v.string(), // the combination below, joined
    userId: v.optional(v.string()),
    plan: v.string(),
    surface: v.string(),
    trigger: v.string(),
    step: v.string(),
    model: v.string(),
    keyFp: v.optional(v.string()),
    clientKeyId: v.optional(v.string()),
    calls: v.number(),
    runs: v.number(), // actions started (first call of a run)
    errors: v.number(),
    timeouts: v.number(),
    rejected: v.number(),
    rejectedCostUsd: v.number(),
    unpriced: v.number(), // successful calls that came back without a price
    costUsd: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    reasoningTokens: v.number(),
    cachedTokens: v.number(),
    latencyMs: v.number(),
    hourCalls: v.array(v.number()), // 24 slots, REPORT_TZ
    hourCost: v.array(v.number()),
  })
    .index("by_day_sig", ["day", "sig"])
    .index("by_user_day", ["userId", "day"]),

  // What OpenRouter itself says each key has spent, saved hourly (one row per key per day), so
  // the ledger can be checked against the bill and anything else using the key shows up.
  aiKeySnapshots: defineTable({
    keyFp: v.string(),
    day: v.string(),
    at: v.number(),
    firstUsageUsd: v.number(), // lifetime usage at the first reading of the day
    usageUsd: v.number(), // lifetime usage at the latest reading
    limitUsd: v.optional(v.number()),
    limitRemainingUsd: v.optional(v.number()),
    creditsBoughtUsd: v.optional(v.number()),
    creditsUsedUsd: v.optional(v.number()),
  }).index("by_key_day", ["keyFp", "day"]).index("by_day", ["day"]),

  // Names given to our provider keys on /admin, by fingerprint.
  adminKeyNames: defineTable({ keyFp: v.string(), name: v.string(), updatedAt: v.number() }).index("by_key", ["keyFp"]),

  // Running costs typed in on /admin (hosting, domains, tools), for profit.
  adminCosts: defineTable({
    name: v.string(),
    amountUsd: v.number(),
    cadence: v.union(v.literal("month"), v.literal("year"), v.literal("once")),
    startDay: v.string(),
    endDay: v.optional(v.string()),
    updatedAt: v.number(),
  }),

  agentApiKeys: defineTable({
    userId: v.string(),
    name: v.string(),
    keyHash: v.string(),
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    // Optional identity: activity made with this key is named by these, never by request headers.
    // Legacy keys have none and keep working (the agent reports its own identity).
    agentName: v.optional(v.string()),
    agentId: v.optional(v.string()),
    model: v.optional(v.string()),
    provider: v.optional(v.string()),
  })
    .index("by_hash", ["keyHash"])
    .index("by_user", ["userId"]),

  // What agents did through the Agent API (automatic) or outside it (POST /agent/activity).
  // Identity comes from the key when it carries one, else X-Agent-* headers; "unknown" when neither. Never bodies or secrets.
  agentActivityLog: defineTable({
    userId: v.string(),
    timestamp: v.number(),
    agentName: v.string(),
    agentId: v.string(),
    model: v.string(),
    provider: v.string(),
    actionType: v.string(),
    source: v.union(v.literal("api"), v.literal("external")),
    route: v.optional(v.string()),
    target: v.optional(v.string()),
    summary: v.string(),
    status: v.union(v.literal("success"), v.literal("error")),
    errorMessage: v.optional(v.string()),
    latencyMs: v.optional(v.number()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    costUsd: v.optional(v.number()),
    bodyHash: v.optional(v.string()),
    // How the identity was decided. Optional: rows from before scoped keys have none.
    keyId: v.optional(v.id("agentApiKeys")),
    identitySource: v.optional(v.union(v.literal("key"), v.literal("header"), v.literal("profile"), v.literal("none"))),
    // Where the model came from (resolveModel). Optional: older rows have none.
    modelSource: v.optional(v.union(v.literal("key"), v.literal("header"), v.literal("body"), v.literal("none"))),
    client: v.optional(v.string()), // truncated User-Agent, display only
  })
    .index("by_user_time", ["userId", "timestamp"])
    .index("by_user_agent", ["userId", "agentName", "timestamp"])
    .index("by_user_model", ["userId", "model", "timestamp"])
    .index("by_user_action", ["userId", "actionType", "timestamp"]),

  interviewPreps: defineTable({
    userId: v.string(),
    jobId: v.optional(v.id("jobs")),
    company: v.string(),
    role: v.string(),
    interviewerName: v.optional(v.string()),
    interviewerRole: v.optional(v.string()),
    interviewerEmail: v.optional(v.string()),
    interviewDate: v.optional(v.string()),
    // When the call starts (ms since epoch). Shown in the D10 header; interviewDate stays as free text.
    callAt: v.optional(v.number()),
    meetingLink: v.optional(v.string()),
    phoneBackup: v.optional(v.string()),
    compensationTarget: v.optional(v.string()),
    resumeUsed: v.optional(v.string()),
    status: v.string(), // "upcoming" | "ready" | "completed" | "archived"
    elevatorPitch: v.optional(v.string()),
    roleSummary: v.optional(v.string()),
    // "The big four": the proof points to lead with (D10 side panel).
    proofPoints: v.optional(v.array(v.object({ id: v.string(), title: v.string(), detail: v.string() }))),
    flashcards: v.array(
      v.object({
        id: v.string(),
        category: v.string(), // "role" | "technical" | "experience" | "objection" | "behavioral" | "logistics"
        front: v.string(),
        back: v.string(),
        hint: v.optional(v.string()),
        confidence: v.optional(v.string()), // "new" | "learning" | "mastered"
        starred: v.optional(v.boolean()),
      })
    ),
    stories: v.array(
      v.object({
        id: v.string(),
        title: v.string(),
        tag: v.string(),
        hook: v.optional(v.string()),
        situation: v.string(),
        action: v.string(),
        outcome: v.string(),
        takeaway: v.string(),
      })
    ),
    requirementMatches: v.optional(
      v.array(
        v.object({
          id: v.string(),
          requirement: v.string(),
          priority: v.string(), // "must-have" | "nice-to-have"
          yourProof: v.string(),
          strength: v.string(), // "strong" | "moderate" | "pivot"
        })
      )
    ),
    questionsToAsk: v.array(
      v.object({
        id: v.string(),
        question: v.string(),
        whyItMatters: v.optional(v.string()),
        category: v.optional(v.string()),
        asked: v.optional(v.boolean()),
        answerNotes: v.optional(v.string()),
      })
    ),
    trapsAndGuardrails: v.optional(
      v.array(
        v.object({
          id: v.string(),
          trap: v.string(),
          howToHandle: v.string(),
        })
      )
    ),
    checklist: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        done: v.boolean(),
      })
    ),
    callNotes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_job", ["jobId"]),

  // A code waiting to be entered: "change my email" or "verify my email" (convex/emailChange.ts).
  // Holds only a hash of the code. Removed when used, cancelled, or replaced by a new request.
  emailChanges: defineTable({
    userId: v.id("users"),
    newEmail: v.string(),
    codeHash: v.string(),
    expiresAt: v.number(),
    attempts: v.number(),
    sentAt: v.number(),
  }).index("by_user", ["userId"]),

  // "What JobKompass sees" on Performance: the last observations written for a user,
  // kept with a fingerprint of the numbers they were written from so they are reused
  // until those numbers change.
  performanceInsights: defineTable({
    userId: v.id("users"),
    factsKey: v.string(),
    items: v.array(v.object({ headline: v.string(), evidence: v.string(), count: v.optional(v.number()), total: v.optional(v.number()) })),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),
});
export default schema;
