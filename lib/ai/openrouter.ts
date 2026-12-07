/**
 * OpenRouter settings shared by every feature that used to call OpenAI directly.
 *
 * All model traffic goes through OpenRouter's OpenAI-compatible API, so one key
 * (OPENROUTER_API_KEY) and one bill cover every feature. Nothing here imports an SDK,
 * so Convex functions can use it too. The Agents SDK wiring lives in ./openrouterAgents.
 */

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_CHAT_COMPLETIONS_URL = `${OPENROUTER_BASE_URL}/chat/completions`;

/** Same attribution the existing OpenRouter callers in lib/ send. */
const OPENROUTER_REFERER = "https://myjobkompass.com";

export function getOpenRouterKey(): string | undefined {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  return key ? key : undefined;
}

/**
 * OpenRouter model id for a model name. OpenRouter needs the vendor prefix
 * ("openai/gpt-5-mini"); bare names are OpenAI models, so they get "openai/".
 */
export function orModel(id: string): string {
  const trimmed = id.trim();
  return trimmed.includes("/") ? trimmed : `openai/${trimmed}`;
}

/** HTTP-Referer and X-Title, so OpenRouter's activity view shows which feature spent what. */
export function openRouterHeaders(title = "JobKompass"): Record<string, string> {
  return { "HTTP-Referer": OPENROUTER_REFERER, "X-Title": title };
}

/** HTTP status of a provider error (OpenAI SDK APIError, or a plain { status }). */
export function aiProviderErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const e = error as { status?: unknown; error?: { status?: unknown; code?: unknown }; cause?: unknown };
  if (typeof e.status === "number") return e.status;
  if (typeof e.error?.code === "number") return e.error.code;
  if (e.cause && e.cause !== error) return aiProviderErrorStatus(e.cause);
  return undefined;
}

const STATUS_MEANING: Record<number, string> = {
  401: "OpenRouter rejected the API key (check OPENROUTER_API_KEY)",
  402: "OpenRouter account is out of credits (top up at openrouter.ai/settings/credits)",
  429: "OpenRouter rate limit hit",
};

/**
 * Logs a provider failure with a stable "[ai-provider]" prefix so it is easy to find
 * in Vercel / Convex logs. Out-of-credits (402), rate limit (429) and bad key (401)
 * get a plain-English reason. Errors with no HTTP status (a Convex failure inside a
 * tool, a bad request body) are left to the caller's own logging unless `detail` is
 * given. Returns the status it found, if any.
 */
export function logAiProviderError(route: string, error: unknown, detail?: string): number | undefined {
  const status = typeof error === "number" ? error : aiProviderErrorStatus(error);
  if (status === undefined && detail === undefined) return undefined;
  const meaning = status !== undefined ? STATUS_MEANING[status] : undefined;
  const message =
    detail ?? (error instanceof Error ? error.message : typeof error === "string" ? error : undefined);
  const parts = [
    `[ai-provider] route=${route}`,
    status !== undefined ? `status=${status}` : undefined,
    meaning,
    message ? `message=${message.slice(0, 300)}` : undefined,
  ].filter(Boolean);
  console.error(parts.join(" | "));
  return status;
}
