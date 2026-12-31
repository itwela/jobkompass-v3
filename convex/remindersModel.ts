/**
 * Emails to people who already have an account and stopped (lifecycle or win-back emails).
 * Pure code: who is due for which one, and the words. convex/reminders.ts reads the database
 * and sends.
 *
 * The promise behind these rules: one email, then nothing until the person comes back.
 */
import { REMINDERS, type Reminder } from "./accountEventsModel";
import { safeName, SUPPORT, type Mail } from "./alertText";

const DAY = 86_400_000;

export const isReminder = (k: unknown): k is Reminder => (REMINDERS as readonly unknown[]).includes(k);

export interface PersonState {
  email?: string;
  isAdmin: boolean;
  /** They switched these off. */
  off: boolean;
  joinedAt: number;
  /** Any sign they used the app: a session renewed, a job, a document, a logged step. Never an email we sent. */
  lastSeenAt: number;
  /** Joined before the activity log and reminders existed, so they were never told about either. */
  before: boolean;
  hasResume: boolean;
  hasWritten: boolean;
  sent: { kind: string; at: number }[];
}

const TEST_ADDRESS = /@(?:[^@]+\.)?(?:example\.(?:com|org|net)|agentmail\.to)$|\.(?:test|invalid|example|local|localhost)$/i;
export const canEmail = (email: string | undefined): email is string => !!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !TEST_ADDRESS.test(email);

/** The one email this person should get now, or null. */
export function reminderDue(p: PersonState, now: number): Reminder | null {
  if (p.off || p.isAdmin || !canEmail(p.email)) return null;
  const last = p.sent.reduce((a, s) => Math.max(a, s.at), 0);
  if (last && (p.lastSeenAt <= last || now - last < 7 * DAY)) return null;
  const had = (k: Reminder) => p.sent.some((s) => s.kind === k);
  const away = now - p.lastSeenAt, age = now - p.joinedAt;
  // Older accounts hear about the rebuild first: that email also tells them what changed.
  if (p.before && !had("returning")) return away >= 7 * DAY ? "returning" : null;
  if (!p.hasResume && !had("no_resume")) return age >= 2 * DAY && away >= DAY ? "no_resume" : null;
  if (p.hasResume && !p.hasWritten && !had("no_job")) return age >= 3 * DAY && away >= DAY ? "no_job" : null;
  if (p.hasWritten && away >= 30 * DAY) return "quiet";
  return null;
}

/** Why this person gets this one, for the log on /admin. */
export function whyDue(p: PersonState, kind: Reminder, now: number): string {
  const days = (ms: number) => { const n = Math.max(1, Math.floor(ms / DAY)); return `${n} ${n === 1 ? "day" : "days"}`; };
  const away = days(now - p.lastSeenAt), age = days(now - p.joinedAt);
  switch (kind) {
    case "returning": return `Joined before the rebuild and has been away ${away}.`;
    case "no_resume": return `Joined ${age} ago and never added a resume.`;
    case "no_job": return `Joined ${age} ago and added a resume, but never had one written for a job.`;
    case "quiet": return `Had a resume written, then stayed away ${away}.`;
  }
}

export interface Links { site: string; stop: string; address: string }

function letter(name: string | undefined, body: string, { stop, address }: Links): string {
  const first = safeName(name).split(" ")[0];
  return `Hi${first ? ` ${first}` : ""},\n\n${body}\n\nItwela\n\n--\nYou get this because you have a JobKompass account.\nStop these emails: ${stop}\nJobKompass, ${address}`;
}

export function reminderText(kind: Reminder, name: string | undefined, links: Links): Mail {
  // Through sign-in: most people who get these are signed out, and it sends them on after.
  const { site } = links, to = (path: string) => `${site}/auth?next=${encodeURIComponent(path)}`;
  const mail = (subject: string, body: string): Mail => ({ from: "Itwela at JobKompass <noreply@myjobkompass.com>", replyTo: SUPPORT, subject, text: letter(name, body, links) });
  switch (kind) {
    case "returning": return mail("JobKompass has been rebuilt", `Itwela here. You made a JobKompass account a while back, and I have rebuilt it since.

Now you add your resume once, as a PDF or pasted text, and give it a job link. It writes a version for that job, and you can edit everything.

Take a look: ${to("/onboarding")}

Two things changed in the privacy policy. JobKompass now keeps a record of the setup steps in your account, so I can see when something breaks. And it can send a reminder like this one if you stop partway. The link at the bottom turns reminders off. The policy is at ${site}/privacy

If you have thoughts, reply. I read every email.`);
    case "no_resume": return mail("You can try an example first", `Itwela here. I built JobKompass.

You don't need to add your resume just to see what it makes. There is an example you can open first. If it looks useful, add a PDF or paste your text.

Take a look: ${to("/onboarding?example=1")}

If something got in your way, reply and tell me. I read every email.`);
    case "no_job": return mail("Try JobKompass on one job", `Itwela here. Your resume is saved in JobKompass.

When you find a job you like, paste the link and it writes a version for that job. You can edit everything before you download it.

Add a job link: ${to("/onboarding")}

If something got in your way, reply and tell me. I read every email.`);
    case "quiet": return mail("How is the job search going?", `Itwela here. It has been a while since you used JobKompass, so I wanted to check in.

If you are still looking, your resume and saved jobs are where you left them: ${to("/app")}

If you found something, I would love to hear about it. Reply any time. I read every email.`);
  }
}
