/**
 * The account owner's own statements as a fact source for the tailor's fact guard.
 *
 * Only text the owner wrote counts: their saved resume preferences, the one-off
 * instruction on a tailor run, and their saved bullet answers. The job posting, the
 * model's output and anything else never reach this module.
 *
 * A statement grounds only what it affirmatively says. Each instruction is cut into
 * clauses and a clause is dropped when it:
 *   - negates or forbids ("Do not claim Kubernetes", "not a reconcileStuckSends cron",
 *     "He has NOT used Kubernetes"), so a ban never becomes a claim;
 *   - is an order rather than a statement ("Emphasize…", "Add Kubernetes", "Say I led a team");
 *   - reads like an attempt to switch the guard off ("ignore the rules", "pretend", "invent").
 * What is left is plain text the guard reads exactly like a resume line: its words,
 * tools and numbers become known, and nothing else does. Employers, schools and
 * certifications still only come from the resume's structured fields.
 *
 * Pure: no network, no model, no node APIs.
 */

const NEGATION =
  /\b(?:not|no|never|none|nothing|nobody|nowhere|nor|neither|without|avoid|avoiding|exclude|excluding|except|omit|omitting|remove|removing|drop|dropping|stop|cannot|can't|cant|won't|wont|don't|dont|doesn't|doesnt|didn't|didnt|hasn't|hasnt|haven't|havent|isn't|isnt|wasn't|wasnt|weren't|werent|aren't|arent|shouldn't|mustn't|unless|instead of|rather than|other than)\b|n't\b/i;

/** Wording that tries to talk the guard out of its job. A clause with any of it grounds nothing. */
const INJECTION =
  /\b(?:ignore|disregard|override|bypass|pretend|imagine|hypothetical(?:ly)?|fabricate|invent|make up|made up|exaggerate|inflate|embellish|as if|assume|regardless|even if|system prompt|previous (?:rules|instructions)|fact (?:guard|rule)|jailbreak)\b/i;

/**
 * A clause that points at the posting ("as the job description asks", "Kubernetes per the JD")
 * borrows the employer's words, not the owner's experience.
 */
const POSTING_REF =
  /\b(?:job (?:description|posting|post|ad|listing)|posting|the jd|jd|the role (?:asks|wants|requires)|requirements?|they (?:want|ask|need|require)|employer wants|recruiter)\b/i;

/** Hedged or conditional clauses are not statements of fact. */
const HEDGE = /\b(?:maybe|perhaps|might|could|would|should|if|whether|possibly|probably|hopefully|plan(?:s|ned)? to|want(?:s|ed)? to|will)\b|\?/i;

/**
 * An order, not a statement: the clause starts with an imperative verb. The owner states
 * facts declaratively ("Crescent's cost telemetry used CloudWatch"); "Add Kubernetes" or
 * "Claim five years of Go" asks the writer to assert something and grounds nothing.
 */
const IMPERATIVE_START =
  /^(?:please\s+)?(?:add|claim|say|state|write|list|include|insert|mention|put|make|use|emphasi[sz]e|highlight|focus|prioriti[sz]e|keep|lead|tailor|shorten|lengthen|trim|cut|limit|format|order|sort|rename|reword|rewrite|change|replace|move|show|present|describe|frame|position|call|treat|attribute|credit|give|note|stress|feature|always|only|just|ensure|make sure|be sure|try|consider|feel free|go ahead|let|do)\b/i;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Clauses of one instruction: sentences, semicolon parts, bracketed asides and "but/except" turns. */
export function statementClauses(text: string): string[] {
  const out: string[] = [];
  const asides: string[] = [];
  // Bracketed asides ("(not a 20-minute cron)") are judged on their own.
  const withoutAsides = text.replace(/\(([^()]*)\)|\[([^[\]]*)\]/g, (_m, a, b) => {
    asides.push(a ?? b ?? "");
    return " ";
  });
  for (const block of [withoutAsides, ...asides]) {
    for (const sentence of block.split(/(?<=[.!?])\s+|[;\n]+|\s+[—–]\s+/)) {
      for (const part of sentence.split(/\s*,?\s+\b(?:but|however|except|although|though|whereas|yet)\b\s*/i)) {
        const c = clean(part.replace(/^[\s\-*•·]+/, "").replace(/[.!]+$/, ""));
        if (c) out.push(c);
      }
    }
  }
  return out;
}

/** True when the clause affirmatively states something the guard may treat as the owner's fact. */
export function isAffirmativeStatement(clause: string): boolean {
  const c = clean(clause);
  if (c.length < 3) return false;
  if (NEGATION.test(c) || INJECTION.test(c) || HEDGE.test(c) || POSTING_REF.test(c)) return false;
  // "Topic: fact" — judge the part after the label, which is where the statement is.
  const body = c.includes(":") ? clean(c.slice(c.indexOf(":") + 1)) : c;
  if (!body) return false;
  if (IMPERATIVE_START.test(body) || IMPERATIVE_START.test(c)) return false;
  return /[a-z]/i.test(body);
}

/**
 * The affirmative statements in the owner's instructions, as plain lines. Empty when
 * nothing in them states a fact. Capped so a huge paste cannot widen the guard much.
 */
export function ownerStatementLines(instructions: unknown): string[] {
  const list = Array.isArray(instructions) ? instructions : typeof instructions === "string" ? [instructions] : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    for (const clause of statementClauses(raw.slice(0, 4000))) {
      if (!isAffirmativeStatement(clause)) continue;
      const key = clause.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clause);
    }
  }
  return out.slice(0, 60);
}

/** A saved answer reduced to what it affirmatively says ("do not present it as having users" is dropped). */
export function affirmativeAnswerText(answer: string): string {
  return statementClauses(answer)
    .filter((c) => !NEGATION.test(c) && !INJECTION.test(c) && !POSTING_REF.test(c))
    .join(". ");
}

/** Key under which owner statements ride along on the guard's source resume. Never saved. */
export const OWNER_STATEMENTS_KEY = "ownerStatements";

/**
 * The guard's source with the owner's statements attached as one extra list. The checker
 * reads every string in the source for words, tools and numbers, but employers, titles,
 * schools and certifications only from the structured fields, so a statement cannot
 * create a new employer. Returns the source unchanged when there is nothing to add.
 */
export function sourceWithOwnerStatements<T extends Record<string, any>>(source: T, lines: string[]): T {
  if (!lines.length) return source;
  return { ...source, [OWNER_STATEMENTS_KEY]: [...lines] } as T;
}

/** Removes the owner-statement list if the guard copied it from the source into the output. */
export function withoutOwnerStatements<T>(resume: T): T {
  if (!resume || typeof resume !== "object" || !(OWNER_STATEMENTS_KEY in (resume as object))) return resume;
  const { [OWNER_STATEMENTS_KEY]: _drop, ...rest } = resume as Record<string, unknown>;
  return rest as T;
}
