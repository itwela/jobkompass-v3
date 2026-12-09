/**
 * Which of a customer's Stripe subscriptions must be cancelled before their account is
 * deleted: every one that could still charge them. Ended ones are left alone.
 */
const ENDED = new Set(["canceled", "incomplete_expired"]);

export function subscriptionsToCancel(subs: { id: string; status: string }[]): string[] {
  return subs.filter((s) => !ENDED.has(s.status)).map((s) => s.id);
}

/** Set on a subscription we cancelled because its owner deleted their account. */
export const ACCOUNT_DELETED_FLAG = "accountDeleted";
