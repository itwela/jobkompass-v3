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

/**
 * Cancels every subscription of a Stripe customer that could still charge them, flagging
 * each so the webhook knows its row is going away on purpose. Throws if Stripe refuses:
 * the caller must then delete nothing.
 */
export async function stopBilling(
  stripe: {
    subscriptions: {
      list(args: { customer: string; status: "all"; limit: number }): Promise<{ data: { id: string; status: string }[] }>;
      update(id: string, args: { metadata: Record<string, string> }): Promise<unknown>;
      cancel(id: string): Promise<unknown>;
    };
  },
  customerId: string,
): Promise<string[]> {
  const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
  const ids = subscriptionsToCancel(subs.data);
  for (const id of ids) {
    await stripe.subscriptions.update(id, { metadata: { [ACCOUNT_DELETED_FLAG]: new Date().toISOString() } });
    await stripe.subscriptions.cancel(id);
  }
  return ids;
}
