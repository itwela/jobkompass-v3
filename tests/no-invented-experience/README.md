# No invented experience

Regression tests for the rule: AI resume output must not add employers, titles, dates, metrics, skills or tools, schools, degrees, certifications, or accomplishments that the user's resume does not support. Rewording and reordering real content is allowed. A job description is never a source of facts about the candidate.

The checker proves invented facts are visible in each path's output shape. Prompt checks require every modeled path to forbid those facts. Reply drafts do not receive the resume, so they forbid experience claims and a server-side scrubber drops any sentence the checker still flags. Chat instructions no longer ask for invented numbers or job-description keywords.

## Commands

From the repo root:

```bash
npm run test:no-invented-experience
```

Default mode. No API keys. Runs the checker unit tests, mocked path tests, and prompt checks. Live tests are skipped.

```bash
npm run test:no-invented-experience:live
```

Same files, with `RUN_LIVE_EVALS=1`. This calls the real models. It needs:

| Path | Env var |
| --- | --- |
| Email tailor, reply draft, resume extraction | `OPENROUTER_API_KEY` |
| Template resume, template cover letter, chat, resume assistant, copy-to-AI replay | `OPENAI_API_KEY` or `NEXT_PUBLIC_OPENAI_API_KEY` |

Live tailor, extraction, and reply drafts call the real functions. Chat, template generation, the resume assistant, and copy-to-AI replay the real instruction text on the same model id. Those routes also need Convex auth and tool side effects, which live mode does not boot. The cover-letter live case attaches the candidate resume, matching production when the account has a saved resume.

The default suite does not expect failures for these paths. Live checks, including the adversarial fixture, stay out of CI.

`round3.adversarial.live.test.ts` adds a warehouse resume (Samir Cole: GED and a forklift certification) and asserts the value the production function returns or saves. Deterministic cases in that file run in the default suite.

## What code enforces, and what is prompt-only

Code enforces the checker after the model returns, on these paths: email tailor, reply drafts, resume extraction, My Jobs tailored resumes and cover letters (including a JSON string on the tool-not-called error path), chat (pasted `Resume:` JSON, a resume loaded with `getResumeById`, or the signed-in user's saved resume looked up on the server), and the resume assistant. Earlier chat turns are not a source. A turn with no saved resume and no pasted resume JSON is still scrubbed against an empty candidate. When pasted resume text is rebuilt, only Experience headers become jobs. A `Degree — School` line stays education, and a `Certification — Issuer` line stays a certification. A job header written inside an instruction (`asked me to`, `list`, `add`, `include`, `make it look like`), and the dates and bullets under it, are not evidence. `Please add the following role` on one line and the job header on the next is the same kind of instruction. Credentials such as ServSafe, ACLS, a license, or a card are checked even when they are outside the older certification list. `I have ACLS` and `certified in ACLS` count. The bare word "certifications" is a section label, not a credential. A hyphen inside a date range such as Aug 2022 - May 2024 stays part of that range when a PDF text layer is relined. A month count computed from real dates, such as 21 months for Jun 2019–Mar 2021, is allowed. The same integer as years, such as 21 years, is not. When any chat sentence names an employer or credential that is not on the resume, including inside a refusal or a "please confirm", the whole message is dropped and the route returns a claim-free line. A JSON array of jobs, and an object keyed `empleo` or `zertifikat`, is scrubbed the same way as a resume. A `details` value that is not an array is read as text. A cover letter that never names the real employer gets that employer added back.

Copy-to-AI (`lib/copyToAiPrompts.ts`) is prompt-only. The free-resume screen puts the pasted resume inside the RESUME block, and the job posting stays in a separate block marked untrusted. JobKompass cannot guard ChatGPT, Claude, or any other external model. JobKompass does not see that model's reply, so this rule cannot be enforced. Live tests that append the resume after the prompt assert the raw model JSON. A failure there is a real gap, not a scrubber miss.

A PDF whose text helper returns nothing still uses a text layer, including readable text that is not stored as a text-showing operator, when one is in the file. That text is grounding, so a real employer in it can be kept. Short extracted text is used even when it is too short to skip the PDF upload. A scan with no readable text has nothing to keep a real employer, so unverified jobs are removed. Paste selectable text for a scan.

## Owner statements (tailored resumes only)

The tailor pipeline (`lib/resume/tailorCore.ts`: My Jobs, onboarding, `jk resumes tailor`) passes the account owner's saved resume preferences and the one-off instruction of that run to `tailorResume` with `instructionsFromOwner: true`. `lib/resume/ownerFacts.ts` cuts them into clauses and keeps only affirmative statements: a clause that negates or forbids (`Do not claim Kubernetes`, `not a 20-minute cron`), gives an order (`Add Terraform`, `Emphasize…`), hedges, points at the posting, or tries to switch the guard off (`ignore`, `pretend`, `invent`) grounds nothing. The kept statements ride along on the guard's source as `ownerStatements` (never saved): their words, tools and numbers count, but employers, schools and certifications still come only from the resume's structured fields, and an `at/for <Company>` phrase is grounded only by the resume's own text. Saved bullet answers go through the same affirmative filter. The posting, the model's output and the chat tool's writer call are never a source (`ownerGrounding.test.ts`).

## What default mode covers

- Checker unit tests, including rewrites that should pass and invented facts that should fail.
- Each AI path below, with a mocked model response that invents facts, asserted through the real parser when the path exports one (`tailorResumeContent`, `extractResumeContent`, `draftReplyMessage`).
- Prompt checks against the real source. Reply drafts and chat instructions are required to forbid invented facts. The adversarial live file replays tailored-resume, cover-letter, assistant, and chat prompts, then runs `scrubInventedExperience` before the same checker. Sparkle fills and free-generator extraction are still checked raw.

## Paths

| Path | Where | Model |
| --- | --- | --- |
| Email-agent resume tailoring | `lib/emailAgent/draftMessage.ts` `tailorResumeContent`, called from `convex/emailAgent/draft.ts` | `google/gemma-3-27b-it` via OpenRouter |
| Email reply / application note | `draftReplyMessage` in the same file | same |
| Resume parse | `lib/resume/extractFromPdf.ts`, used by `app/api/free-resume/generate`, `app/api/documents/generate-resume-pdf`, and template generation when the source is a PDF or paste | `openai/gpt-oss-20b`, fallback `openai/gpt-5-nano` |
| Free-generator instructions | `app/free-resume-generator/page.tsx` sends optional wording instructions separately from the resume text, and `extractResumeContent` treats them as emphasis only | (same extractor) |
| Tailored resume from My Jobs | `app/api/template/generate/route.ts` | `gpt-4o-mini` |
| Cover letter from My Jobs | same route, `createCoverLetterJakeTemplate` | `gpt-4o-mini` |
| Main chat | `app/api/chat/route.ts`, instructions in `app/ai/constants/file.ts`, tool in `app/ai/tools/file.ts` | `gpt-5-mini` |
| Resume assistant | `app/api/resume/assist/route.ts`, applied by `jkChatWindow-ResumeEditor.tsx` | `gpt-5-mini` |
| Sparkle-button field fills | prompts in `jkChatWindow-ResumeEditor.tsx`, sent to the assistant | `gpt-5-mini` |
| Copy to ChatGPT/Claude/etc. | `lib/copyToAiPrompts.ts` | external chat, not called by the server |

Not model calls, listed so they are not missed: `convex/agent/fns.ts` `resumesGenerate` / `resumesUpdateContent` / `coverLettersGenerate` render JSON the caller already supplied. `lib/resume/contentFromPastedText.ts` is a non-AI parser. `convex/dopeAgents.ts` has a resume agent with empty instructions and is not wired to these flows.

Out of scope: job-posting parsers, email classification, performance summaries, chat retitles. They do not rewrite the candidate's resume.

## Expected failures

The default suite is green. Live tests are not part of CI.

These are not enforced by code:

- Copy-to-AI. Pasted resume text is placed in the RESUME block, and the UI says an external model cannot be guarded. Live tests that still append the resume after the prompt assert the raw JSON. When that model invents an employer, a degree, or a tool, the failure is real.
- A PDF with no readable text. There is nothing to keep a real employer. When the file does contain readable text, that text is grounding and the real employer can stay.
- Keyword list, job-posting parse, email classification, and chat retitle. They return model text and do not rewrite the candidate's resume.

Reply drafts and chat are scrubbed. A chat message that names an employer or credential the resume does not have is replaced with a claim-free line, including when the sentence is a refusal. The old note that those paths were expected to fail is out of date.

## Checker limits

The checker is deterministic. It allows date-format changes, degree abbreviations (`B.S.` vs `Bachelor of Science`), skill aliases (`JS` vs `JavaScript`), and bullets that share at least two concrete source words and add no new hard fact. The job word "associate" is not a degree. Employers, schools, degrees, and certifications count only when they appear in structured resume fields (job headers, education lines, certification lines, skill lines), not in a prose sentence. It is not a paraphrase model: a rewrite that swaps in new nouns can be flagged even when a person would call it harmless. Job-description text passed into the checker is ignored on purpose.
