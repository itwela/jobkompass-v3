# AI rate limiting

AI calls are limited with the Convex component `@convex-dev/rate-limiter` (0.4.x). There is no Redis, Upstash, or other new vendor. The numbers live in one file: `convex/rateLimitConfig.ts`.

Limits do nothing until that component is deployed. Until then every check fails open: the AI feature still runs, and the server logs a short warning. See [Deploy](#deploy) before changing production.

## Limits

| Bucket | Who | Kind | Limit |
| --- | --- | --- | --- |
| `ai` | Signed-in user id from the Convex auth token | Token bucket | 30 requests per hour, burst of 8 |
| `anonymousAi` | Logged-out caller, hashed IP | Token bucket | 8 requests per hour, burst of 3 |
| `freeResume` | Free resume generator, hashed IP, even if signed in | Fixed window | 20 requests per hour. Over that, the request waits in line for the next window ([Free generator line](#free-generator-line)) |
| `extension` | Chrome extension user id | Token bucket | 15 requests per hour, burst of 3 |
| `emailAgent` | Inbox classify, tailor, and draft | Token bucket | 40 requests per hour, burst of 8 |

One HTTP request counts as one, even when chat or template tools call a model more than once inside that request. One email-agent action counts as one, even when a draft both tailors a resume and writes a reply.

The free generator does not share a bucket with chat. The email agent does not share a bucket with chat, so a busy inbox cannot lock the product UI.

`rate` is how many requests refill over `period`. `capacity` is how many can fire in a burst. A fixed window allows `rate` requests and then waits until the window ends.

## Keys

Signed-in product routes use the Convex auth user id. They do not trust a user id sent in the JSON body.

Logged-out routes and the free generator use `ip:` plus the first 32 hex characters of an HMAC-SHA256 of the client address, keyed with the server env var `RATE_LIMIT_IP_SALT`. The address is taken from the first `x-forwarded-for` hop, or `x-real-ip`. The raw address is not stored and not written to logs. If those headers are missing, every such caller shares `ip:unknown`.

The Next server builds the key (`lib/rateLimit/anonymousKey.ts`), so `RATE_LIMIT_IP_SALT` belongs in the Next app's environment (Vercel and `.env.local`), not on the Convex deployment. Convex only checks the `ip:<32 hex>` shape. Use a long random string, for example the output of `openssl rand -hex 32`, and keep it secret: without it, anyone could hash every IPv4 address and match the stored keys back to addresses.

If `RATE_LIMIT_IP_SALT` is missing or empty, the key falls back to a plain SHA-256 of the address and the server logs `RATE_LIMIT_IP_SALT is not set; rate-limit IP keys use an unsalted hash.` once per process. Requests are never refused because of it.

Setting the salt for the first time, or changing it, gives every network a new key. Current windows start fresh, and waiting or ready places in the free generator line belong to the old key: when such a page comes back with its ticket, the ticket is ignored and the request is judged on its own under the new key (see [Flow](#flow)). The old rows expire and are swept as usual. Treat a salt change like a one-time reset of the IP buckets.

The public `rateLimits.consume` mutation checks the key shape. A raw IP, an email, or any other string is treated as `ip:unknown`. Direct calls to that mutation do not call a model. They can still spend the `ip:unknown` bucket after the function is deployed.

## What users see

The free resume generator does not show an error when its window is spent. The page shows "You're in line" with a countdown and makes the resume by itself when the window opens. See [Free generator line](#free-generator-line).

Other Next routes return HTTP 429 with a `Retry-After` header in seconds and `Cache-Control: no-store`. The JSON body is `{ "error": "Too many requests. Please try again later." }`. The UI shows a sentence that includes the wait when `Retry-After` is present. A 429 on template generation does not open the plan upgrade modal. Plan document limits stay on 403.

The extension `/extension/saveJob` endpoint returns the same 429. That is separate from the Plus plan check and from the "Job limit" plan error.

When inbox classification is over the limit, that poll stops and does not advance the Gmail history cursor, so the mail is tried again later. It is not labeled "neither". A manual "add lead from email" shows "Too many AI requests. Try again in a few minutes." Tailor-resume records that same sentence on the lead. A reply draft skips the model, keeps the lead reviewable with the existing generic fallback sentence, and records the same error on the resume.

## Free generator line

The `freeResume` bucket allows 20 per hour per IP hash. What changes is what happens at the 21st request: instead of a 429, it waits for that IP hash's next window and then runs.

### Flow

1. The page posts to `POST /api/free-resume/generate` with `acceptsQueue: true`. The route validates the body, checks the email list and the 2-per-email limit (`convex/freeResumeStats.ts`, unchanged), then calls the public mutation `freeResumeQueue.admit` with the IP hash. The model only runs after admit allows it.
2. If the window has room, admit spends a slot (the same `freeResume` limiter as before) and the request runs.
3. If not, admit adds a row to `freeResumeQueue` with status `waiting`, a random 32-hex ticket, and `readyAt` = when the limiter says the window frees up. It schedules `freeResumeQueue.reserve` for `readyAt`. The route answers `202 { queued: true, ticket, readyAt, expiresAt, waitMs }` with `Retry-After` and `Cache-Control: no-store`.
4. The page keeps the request (text or PDF, template, email) in the browser, shows the countdown, and watches the ticket with the public query `freeResumeQueue.status`. That query returns only `status`, `readyAt` and `expiresAt`.
5. At `readyAt`, `reserve` spends one slot of the new window for the entry and marks it `ready`, with a claim deadline `claimGraceMs` (10 minutes) away. If the slot is already gone (another tab on the same network spent the new window first), it tries again when the limiter says, at least `minRetryMs` later. An entry still not ready `maxWaitMs` (2 hours) after it joined expires.
6. The page sees `ready` and posts the same request again with `queueTicket`. Admit claims the entry in one transaction: the ticket must exist, belong to the caller's IP hash, be `ready`, and be unclaimed. A claimed request runs without spending a second slot. The response is the normal PDF, and the page goes to the download step as usual.

Statuses: `waiting` → `ready` → `claimed`, or `expired` / `cancelled`. A ticket sent from another IP hash is ignored and the request is judged on its own. A ticket that was already claimed gets `409 { ticketUsed: true }`. An expired or cancelled ticket is ignored, so the request runs or joins the line again.

### One place per network

`maxActivePerKey` (1) caps waiting plus ready-but-unclaimed entries per IP hash. Admit checks it with the `by_key_and_status` index in the same transaction that inserts, so two requests cannot both take the last place. A second over-limit request from that network gets `429 { alreadyQueued: true, readyAt, waitMs, error: "You already have a resume in line. It starts in about N min." }`. It does not get the ticket: the ticket belongs to the tab that joined. The page shows that sentence in the card, not as an error toast. If the second request comes from the same browser, the page sends the ticket it saved, and admit puts it back on the same countdown instead.

`ip:unknown` (no proxy header) is shared by every such caller, so it never queues and keeps the plain 429.

### Privacy

The queue row holds the IP hash, the ticket, the status and times. It never holds the resume text, the PDF, the style instructions or the email. Those stay in the browser, which sends them again when its turn comes. Nothing runs on the server while the browser is away: a spot whose page is closed just expires. The hourly cron `free resume queue sweep` expires anything a scheduled run missed and deletes claimed, expired and cancelled rows after `keepFinishedMs` (1 day).

### Refresh and closing the tab

The page saves the pending request and ticket in IndexedDB (database `jobkompass-free-resume`). IndexedDB, not sessionStorage, because a 5 MB PDF is about 6.7 MB of base64. On load, the page restores the request, the template and the countdown, and runs it when the ticket is ready. A second tab in the same browser restores the same place; whichever tab claims first makes the resume, and the other shows "This one already ran".

If the page is closed when the turn comes, the ready spot waits 10 minutes and then expires. The slot it reserved stays spent: the window refills on its own schedule, and the network has one fewer free resume that hour. The same holds for "Leave the line" after the spot is ready. Coming back after that, the page clears the saved request; if it is still within the entry's deadline it shows "Your place in line ran out" with Try again.

The saved request is cleared when the user leaves the line, when the spot expires or is used by another tab, and just before the page sends its claim: the server spends a ticket as soon as it reads it, before the resume is made, so a refresh during that run starts clean (that run is lost, as with a refresh during any generation). If a request that carried a ticket is refused before admission (for example the email reached its 2 free resumes meanwhile), the page cancels the ticket so the spot does not hold the network's one place in line until it expires. A claimed ticket stays spent even if the model then fails.

### Tuning

`convex/rateLimitConfig.ts`:

- `RATE_LIMITS.freeResume`: the limit (one line).
- `FREE_RESUME_QUEUE`: `maxActivePerKey`, `claimGraceMs`, `maxWaitMs`, `minRetryMs`, `keepFinishedMs`.

If a wait would be at least `maxWaitMs` (for example a daily limit), admit does not queue and returns the plain 429.

### Fails safe

- The page opts in with `acceptsQueue: true`. A caller that does not (curl, a page cached from before this change) gets the old 429.
- If `freeResumeQueue.admit` is not deployed, throws, or answers something unexpected, the route logs `Free resume queue unavailable; using the plain limit` and runs exactly the old check (`rateLimits.consume`): 429 when over, allowed when the limiter is missing.
- If admit is deployed but the limiter component is not, admit fails open like every other bucket and the request runs.
- Other routes and buckets (`ai`, `anonymousAi`, `extension`, `emailAgent`) are unchanged.

A request that admit committed but whose answer was lost on the network could spend a second slot through the fallback. That needs a failure between Convex and Vercel after the commit and costs one slot.

Like `rateLimits.consume`, `freeResumeQueue.admit` is public and trusts the IP hash the Next server sends. Someone who calls it directly with another network's hash can spend that network's window or take its one place in line. They cannot make a resume that way, and they cannot claim a place they did not join without its ticket.

## Deploy

This repo does not deploy Convex by itself.

- `package.json` `build` is `next build`.
- There is no `vercel.json`.
- GitHub Actions runs install, lint, typecheck, and vitest. It does not run `convex deploy` or `convex dev`.

A merge to `main` updates the Next.js app. It does not install the rate-limiter component. Vercel may build the Next app. That build does not push Convex functions.

Pushing this component means a backend deploy:

```bash
npm run deploy:backend
```

Do not run that, or `npx convex deploy`, or any Convex dashboard push, without the owner's approval.

What that push changes:

- It creates the rate-limiter component's own tables.
- It pushes the new `rateLimits.consume` function and the checks inside the email agent and extension HTTP action.
- It does not change existing app tables.

The free generator line needs its own approved backend deploy. That push:

- Adds the `freeResumeQueue` table (new, empty; no existing table changes).
- Adds `freeResumeQueue.admit`, `.status`, `.cancel` (public) and `.reserve`, `.expire`, `.sweep` (internal).
- Adds the hourly cron `free resume queue sweep` in `convex/crons.ts`.

Until it is deployed, the Next route's call to `freeResumeQueue.admit` fails and the route falls back to the plain 429 (see [Fails safe](#fails-safe)). The page never gets a ticket, so it never calls the status query. Nothing in the UI changes until then. The generated types in `convex/_generated/api.d.ts` were edited by hand for the new module, the same way earlier modules were added without running `convex dev`.

Until that push happens, the new Next code calls a function that is not on the deployment yet. The call throws, the route logs a warning, and the AI request is allowed. The same fail-open applies if the function is deployed and the component tables are not.

A Convex dashboard "deploy on git push" setting is not in this repo, so this document cannot confirm it is off. Do not approve a Convex push from the dashboard either.

Installing `@convex-dev/rate-limiter@0.4.0` also moved the `convex` npm package to 1.46.x (the component requires `convex` ^1.43). That is the client library in this repo. It is not a Convex deployment.

## How to tune

Edit `convex/rateLimitConfig.ts` only. Then the new numbers apply on the next approved backend deploy. Changing the file in git does not change production limits by itself.

## How to test

Unit tests mock the limiter and do not call Convex:

```bash
npm test
```

They cover bucket selection, the IP hash (salted, unsalted fallback, the once-only warning), Retry-After seconds, a 429 from the Next guard, and fail-open when the component throws or the Convex URL is missing. Warnings in those tests must not contain the raw IP or the user key.

The line is covered by `convex/freeResumeQueue.test.ts` (joining, the one-per-network cap, reserve and reschedule, claim by the right key, double claim, expiry, sweep, status fields), `lib/rateLimit/freeResumeQueue.test.ts` (the 202 / 429 / 409 answers and the fallback when admit is not deployed), `app/api/free-resume/generate/route.test.ts` (checks run before the line, the model does not run for a queued request), and `lib/freeResumeQueue/client.test.ts` plus `app/jk-components/jk-free/jkFreeQueuePanel.test.tsx` (countdown, wait copy, response reading, status handling, the saved request).

After an approved deploy, make 21 free resumes from one network inside an hour. The 21st should show "You're in line" with a countdown, keep it across a refresh, and download the PDF when the window opens. A 22nd from another browser on that network should show "You already have a resume in line". The 2-per-email limit still applies, so use 11 or more emails.

Before the component is deployed, call any AI route. It should succeed, and the server log should include `Rate limiter unavailable; allowing request`. No 429 is expected in that state.

After an approved deploy, send more requests than the bucket allows. The Next route should return 429 with `Retry-After`. The UI should show the wait, not a stack trace and not the plan upgrade modal.

## Covered

- `POST /api/chat`
- `POST /api/chat/retitle`
- `POST /api/resume/assist`
- `POST /api/template/generate`
- `POST /api/jobs/add`
- `POST /api/performance/summary`
- `POST /api/documents/generate-resume-pdf`
- `POST /api/free-resume/generate` (over the limit, it waits in line instead of failing)
- Convex HTTP `POST /extension/saveJob` (before the OpenRouter parse)
- Email classification in `convex/emailAgent/poll.ts` and `convex/emailAgent/manualLead.ts`
- Resume tailoring and reply drafts in `convex/emailAgent/draft.ts`

Tools in `app/ai/tools/file.ts` and `extractResumeContent` run inside those HTTP requests. They are not limited a second time.

## Not covered

- LaTeX export and template switch (`/api/resume/export`, `/api/resume/switch-template`, `/api/coverletter/export`). They do not call a model.
- `GET /api/introduction`. It returns static JSON.
- Stripe, Gmail OAuth, and the agent HTTP routes that only read or write Convex data or call the LaTeX export.
- `convex/dopeAgents.ts`. It constructs an agent and does not export a Convex function, so nothing can call it.
- Archived clients under `clients/!!archived/`.
