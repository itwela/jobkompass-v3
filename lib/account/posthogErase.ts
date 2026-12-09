/**
 * Erases a deleted account's analytics from PostHog: the person, their events and their
 * session recordings. The site identifies people to PostHog by their account id
 * (providers/jkAnalyticsProvider.tsx), so that id is the distinct id.
 *
 * Needs POSTHOG_PERSONAL_API_KEY (a personal key that may write persons; the public
 * project key cannot delete). POSTHOG_PROJECT_ID defaults to the JobKompass project.
 * Best effort: the account is already deleted when this runs, so a failure is logged and
 * never undoes or blocks the delete. PostHog removes the person within minutes and the
 * events in its next clean-up run (https://posthog.com/docs/privacy/data-storage).
 */
const DEFAULT_PROJECT_ID = "644267";
const DEFAULT_HOST = "https://us.posthog.com";

export type EraseResult = "erased" | "notConfigured" | "failed";

export async function eraseAnalytics(
  distinctIds: string[],
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<EraseResult> {
  const key = env.POSTHOG_PERSONAL_API_KEY?.trim();
  const ids = [...new Set(distinctIds.filter(Boolean))];
  if (!key || ids.length === 0) return "notConfigured";
  const host = (env.POSTHOG_PRIVATE_HOST?.trim() || DEFAULT_HOST).replace(/\/+$/, "");
  const project = env.POSTHOG_PROJECT_ID?.trim() || DEFAULT_PROJECT_ID;
  try {
    const res = await fetcher(`${host}/api/projects/${project}/persons/bulk_delete/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ distinct_ids: ids, delete_events: true, delete_recordings: true }),
    });
    if (!res.ok) {
      console.error(`[Account] PostHog erase answered ${res.status}`);
      return "failed";
    }
    const body = (await res.json().catch(() => null)) as { deletion_errors?: unknown[] } | null;
    if (body?.deletion_errors?.length) {
      console.error(`[Account] PostHog erase reported ${body.deletion_errors.length} error(s)`);
      return "failed";
    }
    return "erased";
  } catch (error) {
    console.error("[Account] PostHog erase failed", error instanceof Error ? error.name : "");
    return "failed";
  }
}
