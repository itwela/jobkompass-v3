# Free Resume Generator — Lead Magnet Setup

## Overview

The Free Resume Generator is a lead magnet that lets users paste their resume text, sign up to the email list (or verify if already signed up), and receive a professionally formatted PDF resume.

## Environment Variables

Add to your `.env` or `.env.local`:

```bash
# OpenRouter API (for AI resume extraction)
# Get your key at https://openrouter.ai/keys
OPENROUTER_API_KEY=sk-or-v1-...

# LaTeX service URL (same as main app - for PDF compilation)
LATEX_SERVICE_URL=https://your-latex-service.run.app

# Optional: for OpenRouter HTTP-Referer header
NEXT_PUBLIC_APP_URL=https://jobkompass.com

# Secret that keys the rate-limit IP hash (a long random string, never committed)
RATE_LIMIT_IP_SALT=
```

## Convex Setup

1. Run `npx convex dev` to push the new schema (adds `emailList` table).
2. The `emailList` table replaces the waitlist concept with submission types:
   - `free-resume` — signups from the Free Resume Generator
   - `waitlist` — signups from the main waitlist / landing page

## Features

- **Split layout**: Paste resume on left, PDF preview on right
- **Email gate**: Users must sign up or verify email before generating (once per session)
- **No duplicate signups**: Checked by email + submission type
- **"I already signed up"**: Verify with email to skip re-signup
- **Model**: `openai/gpt-oss-120b:free` via OpenRouter
- **Flow**: Paste text → AI extracts → LaTeX compiles → PDF returned
- **SEO**: Metadata, structured data, canonical URL

## Rate limit and the line

The generator is limited to 20 resumes per hour per network (the `freeResume` bucket, keyed by a salted hash of the IP; see `RATE_LIMIT_IP_SALT` in [rate-limiting.md](../rate-limiting.md#keys)). Over that, the request does not fail: the page shows "You're in line" with a countdown and makes the resume by itself when the next window opens. One resume per network can wait at a time. The resume, PDF and email stay in the browser while it waits (IndexedDB, so a refresh keeps the place); Convex only stores the IP hash, a ticket and times. If the tab is closed when the turn comes, the spot expires after 10 minutes and the user starts over.

Details, config and deploy notes: [docs/rate-limiting.md](../rate-limiting.md#free-generator-line). The 2-free-resumes-per-email limit (`convex/freeResumeStats.ts`) is separate and unchanged.

## LaTeX Service

The generator API sends both `latex` and `latexContent` to the compile endpoint for compatibility. If your LaTeX service expects only one, ensure it matches.

## Stats Tracking

The free resume generator records usage in Convex for analytics and portfolio numbers.

**Table:** `freeResumeGenerations` (one row per successful generation)

**Recorded fields:**
- `inputType`: `"text"` or `"pdf"`
- `textCharacterCount`: Characters processed (0 for PDF)
- `pdfSizeBytes`: PDF file size in bytes (for PDF inputs)
- `templateId`: Template used
- `createdAt`: Timestamp

**Query stats:** Run `freeResumeStats.getStats` from the Convex dashboard or in your app. Returns:

- `totalGenerations` — Total successful generations
- `totalTextInputGenerations` — Pasted text count
- `totalPdfProcessed` — PDF upload count
- `totalTextCharactersProcessed` — Sum of all text chars
- `totalPdfBytesProcessed` — Sum of PDF sizes
- `generationsLast7Days` / `generationsLast30Days`
- `firstGenerationAt` / `lastGenerationAt`

## Migration from Waitlist

The landing page and `/waitlist` page now use `emailList` with `submissionType: "waitlist"`. Existing `waitlist` table entries are not migrated automatically. To migrate, run a one-time script that reads from `waitlist` and inserts into `emailList` with `submissionType: "waitlist"`.
