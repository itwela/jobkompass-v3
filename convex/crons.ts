import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

// The job-leads email agent was retired on Nov 17 2026: no Gmail polling, no
// follow-up checks, no send reconciliation.
const crons = cronJobs();

// Free generator line: expire spots whose scheduled run was missed and delete
// finished rows after a day. See convex/freeResumeQueue.ts.
crons.interval("free resume queue sweep", { hours: 1 }, internal.freeResumeQueue.sweep, {});

// What OpenRouter says our key has spent, for the check on /admin (convex/aiUsage.ts).
crons.interval("openrouter key reading", { hours: 1 }, internal.aiUsage.readKey, {});

// Reminders to people who stopped partway (convex/reminders.ts). 15:00 UTC is 10 or 11 AM in New York.
crons.daily("reminder emails", { hourUTC: 15, minuteUTC: 0 }, internal.reminders.run, {});

export default crons;
