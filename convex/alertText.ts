/** The words of every email in convex/alerts.ts. Plain text, no Convex imports. */
import { describe, type AccountEvent } from "./accountEventsModel";

export interface Mail { subject: string; text: string; from?: string; replyTo?: string }

/** Below this, in dollars, there is about a day to top up. */
export const LOW_CREDIT_USD = 5;
export const SUPPORT = "myjobkompass@gmail.com";

/** A name is typed by a stranger: one line, no links, short. */
export function safeName(name: string | undefined): string {
  const one = (name ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return !one || one.length > 60 || /https?:|www\.|\/\/|@|\.[a-z]{2,}(\b|\/)/i.test(one) ? "" : one;
}

export const isKeyProblem = (status: number | undefined) => status === 401 || status === 402 || status === 403;

export interface LowCredit { left: number; of: "account" | "limit" }
export function lowCredit(r: { limitRemainingUsd?: number; creditLeftUsd?: number }): LowCredit | null {
  const all: LowCredit[] = [];
  if (r.creditLeftUsd !== undefined) all.push({ left: r.creditLeftUsd, of: "account" });
  if (r.limitRemainingUsd !== undefined) all.push({ left: r.limitRemainingUsd, of: "limit" });
  const worst = all.sort((a, b) => a.left - b.left)[0];
  return worst && worst.left < LOW_CREDIT_USD ? worst : null;
}

export function newAccountText(name: string | undefined, link: string): Mail {
  const who = safeName(name) || "Someone";
  return { subject: `${who} just joined JobKompass`, text: `${who} made an account.\n\nSee what they do:\n${link}` };
}

export function stepFailedText(e: AccountEvent, name: string | undefined, link: string): Mail {
  const who = safeName(name) || "Someone";
  const what = describe(e).text;
  return {
    subject: `JobKompass broke for ${who}`,
    text: `${who}: ${what.charAt(0).toLowerCase()}${what.slice(1)}.\n\nTheir activity:\n${link}\n\nIf this keeps happening you will get one email an hour about it.`,
  };
}

export function aiDownText(refused: boolean, link: string): Mail {
  return refused
    ? { subject: "JobKompass AI is down: OpenRouter refused the key", text: `OpenRouter refused a request. The credit has run out, the monthly limit was reached, or the key was turned off. Nobody can write a resume until it is fixed.\n\nAdd credit or change the limit:\nhttps://openrouter.ai/settings/credits\n\nWhat the key has spent:\n${link}` }
    : { subject: "JobKompass AI is failing", text: `Several AI requests failed in the last half hour, so people may be seeing errors.\n\nSee which ones:\n${link}` };
}

export function creditText(low: LowCredit, link: string): Mail {
  const left = `$${Math.max(0, low.left).toFixed(2)}`;
  const what = low.of === "account" ? "of OpenRouter credit left, shared by every app on the account" : "left before the JobKompass key reaches its monthly limit";
  return {
    subject: low.left <= 0 ? "JobKompass AI is out of credit" : `JobKompass AI has ${left} left`,
    text: `There is ${left} ${what}. At $0, JobKompass can't write anything.\n\nAdd credit:\nhttps://openrouter.ai/settings/credits\n\nWhat the key has spent:\n${link}`,
  };
}

export function welcomeText(name: string | undefined, site: string): Mail {
  const first = safeName(name).split(" ")[0];
  return {
    from: "Itwela at JobKompass <noreply@myjobkompass.com>",
    replyTo: SUPPORT,
    subject: "One thing to try first",
    text: `Hi${first ? ` ${first}` : ""},

Itwela here. I built JobKompass.

Start by adding your resume once and giving it one job link. It writes a version for that job, and you can edit everything before downloading.

Start here: ${site}/onboarding

Have a question or notice something off? Hit reply. I read replies.

Itwela`,
  };
}
