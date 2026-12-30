/** Plain names for what the ledger stores as ids, and how numbers are written on /admin. */
import { DELETED_USER, VISITOR } from "../../convex/aiUsageModel";
import { normalizePlanId, PLAN_SPECS } from "../../convex/plans";
import { OTHER, type Dim } from "./metrics";

const SURFACE: Record<string, string> = { web: "Web app", extension: "Chrome extension", cli: "CLI and agents", free: "Free generator" };
const TRIGGER: Record<string, string> = {
  chat: "Chat message", "rename-chat": "Chat title", "resume-assistant": "Resume assistant", "tailor-resume": "Tailor a resume",
  "answer-questions": "Answer resume questions", "cli-questions": "CLI resume questions", "generate-template": "Write a document",
  "interview-prep": "Interview prep", "import-resume": "Import a resume", "add-job": "Add a job", "save-job-extension": "Save a job from Chrome",
  "performance-insight": "Performance insight", "free-resume": "Free resume", "retired-email-agent": "Old email agent", unlabelled: "Not labelled",
};
const STEP: Record<string, string> = {
  "chat-reply": "Reply in chat", "web-search": "Search the web", "chat-title": "Title a chat", "resume-assistant": "Resume assistant",
  "write-document": "Write a document", "write-resume": "Write the resume", "rewrite-bullets": "Rewrite bullets", "find-must-haves": "Find must-haves",
  "read-resume": "Read a resume", "read-job-post": "Read a job post", "interview-deck": "Write interview prep", "performance-insight": "Write an insight",
  email: "Email", agent: "Agent turn",
};
const REJECTED: Record<string, string> = {
  "bad-json": "The answer was cut off or not readable", "dropped-jobs": "It left out jobs from the resume", "no-terms": "It found no must-haves", "no-usable-insight": "The insight did not match the numbers",
};

export const DIM_NAME: Record<Dim, string> = {
  trigger: "Feature", surface: "Where", step: "AI task", model: "Model", plan: "Plan", userId: "Person", keyFp: "Our key", clientKeyId: "Customer key",
};

export interface Lookup { people?: Map<string, { name: string | null; email: string | null }>; keyNames?: Record<string, string>; customerKeys?: Map<string, { name: string; kind: string }> }

export const personName = (id: string, people?: Lookup["people"]) => {
  if (!id) return "Visitors, no account";
  if (id === DELETED_USER) return "Deleted accounts";
  const p = people?.get(id);
  return p?.name || p?.email || `Account ${id.slice(-6)}`;
};
export const planTitle = (id: string) => {
  if (id === VISITOR) return "No account";
  if (id === "unknown") return "Not known";
  return id === "premium-quarterly" ? "Premium, quarterly" : id === "premium" ? "Premium, monthly" : PLAN_SPECS[normalizePlanId(id)].name;
};
export const modelTitle = (id: string) => id.replace(/^[^/]+\//, "");
export const rejectedTitle = (id: string) => REJECTED[id] ?? id;

export function nameOf(dim: Dim, key: string, look: Lookup = {}): string {
  if (key === OTHER) return dim === "userId" ? "Everyone else" : "Everything else";
  switch (dim) {
    case "surface": return SURFACE[key] ?? key;
    case "trigger": return TRIGGER[key] ?? key;
    case "step": return STEP[key] ?? key;
    case "model": return modelTitle(key);
    case "plan": return planTitle(key);
    case "userId": return personName(key, look.people);
    case "keyFp": return !key ? "Key not recorded" : look.keyNames?.[key] ?? `Key ${key.slice(0, 6)}`;
    case "clientKeyId": return !key ? "No customer key" : look.customerKeys?.get(key)?.name ?? "Removed key";
  }
}

/** $1,204 · $19.99 · $0.0321 · −$4.10. Small amounts keep their digits: a call can cost $0.0003. */
export function usd(n: number, opts: { sign?: boolean } = {}): string {
  const a = Math.abs(n);
  const digits = a === 0 ? 0 : a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.1 ? 2 : a >= 0.01 ? 3 : 4;
  const text = a > 0 && a < 0.0001 ? "<$0.0001" : `$${a.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  return n < 0 ? `−${text}` : opts.sign && n > 0 ? `+${text}` : text;
}
export const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : whole(n));
export const pct = (f: number) => { const p = f * 100; return `${p !== 0 && Math.abs(p) < 10 ? p.toFixed(1) : Math.round(p)}%`; };
export const secs = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`);
export const count = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "Dec 30", with the year only when asked. */
export const dayTitle = (day: string, year = false) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}${year ? `, ${day.slice(0, 4)}` : ""}`;
export const bucketTitle = (day: string, grain: "day" | "week" | "month") =>
  grain === "month" ? `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` : grain === "week" ? `Week of ${dayTitle(day)}` : dayTitle(day);
