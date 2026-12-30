/**
 * Runs the OpenAI Agents SDK through OpenRouter.
 *
 * Agents keep their plain OpenAI model names (`model: "gpt-5-mini"`); the model provider
 * installed here turns them into OpenRouter ids ("openai/gpt-5-mini") and sends every
 * request to OpenRouter's Chat Completions API. Tracing is off because it exports to
 * OpenAI and would need an OpenAI key.
 */
import { currentAgentStep, meteredFetch } from "./meter";
import OpenAI from "openai";
import {
  OpenAIChatCompletionsModel,
  setDefaultModelProvider,
  setDefaultOpenAIClient,
  setOpenAIAPI,
  setTracingDisabled,
  tool,
  type ModelProvider,
} from "@openai/agents";
import { z } from "zod";
import { WEB_SEARCH_MODEL_ID } from "@/lib/aiModels";
import {
  OPENROUTER_BASE_URL,
  OPENROUTER_CHAT_COMPLETIONS_URL,
  getOpenRouterKey,
  logAiProviderError,
  openRouterHeaders,
  orModel,
} from "./openrouter";

/** The SDK's own default when an agent names no model. */
const FALLBACK_AGENT_MODEL = "gpt-4.1";

let client: OpenAI | undefined;

/** OpenAI SDK client pointed at OpenRouter. Created on first use so builds without the key still load. */
export function openRouterClient(): OpenAI {
  if (client) return client;
  const apiKey = getOpenRouterKey();
  if (!apiKey) {
    logAiProviderError("agents", undefined, "OPENROUTER_API_KEY is not set");
    throw new Error("OPENROUTER_API_KEY is not set");
  }
  client = new OpenAI({
    apiKey,
    baseURL: OPENROUTER_BASE_URL,
    defaultHeaders: openRouterHeaders("JobKompass"),
    // Every agent turn passes through the meter, counted under the route that started it.
    fetch: (input, init) => meteredFetch(currentAgentStep(), input as RequestInfo, init as RequestInit),
  });
  return client;
}

/** Model provider that maps agent model names to OpenRouter ids. */
export const openRouterModelProvider: ModelProvider = {
  getModel(modelName?: string) {
    // The Agents SDK bundles its own `openai` major; the client is wire-compatible.
    return new OpenAIChatCompletionsModel(openRouterClient() as never, orModel(modelName || FALLBACK_AGENT_MODEL));
  },
};

let configured = false;

/**
 * Point the Agents SDK at OpenRouter. Call at module load in every route that runs an
 * agent, before the first `run()` (the SDK's default runner keeps the provider it
 * starts with). Safe to call more than once.
 */
export function configureAgentsForOpenRouter(): void {
  if (configured) return;
  configured = true;
  setDefaultModelProvider(openRouterModelProvider);
  setOpenAIAPI("chat_completions");
  setTracingDisabled(true);
  // Anything that still asks the SDK for its default OpenAI client gets OpenRouter too.
  if (getOpenRouterKey()) setDefaultOpenAIClient(openRouterClient() as never);
}

type WebCitation = { url: string; title?: string };

/**
 * Web search for chat-completions agents. OpenAI's hosted web search tool only works on
 * the Responses API, so this function tool asks OpenRouter's web plugin instead and
 * returns a short answer with its sources. The tool name matches the old hosted tool,
 * so the chat's step trace still shows "Searched the web".
 */
export function openRouterWebSearchTool() {
  return tool({
    name: "web_search",
    description:
      "Search the web for current information (company news, salary data, job market facts, anything after your training data). Returns a short summary with source links.",
    parameters: z.object({ query: z.string().describe("What to search for") }),
    async execute({ query }) {
      const key = getOpenRouterKey();
      if (!key) return "Web search is unavailable right now.";
      const response = await meteredFetch("web-search", OPENROUTER_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          ...openRouterHeaders("JobKompass Web Search"),
        },
        body: JSON.stringify({
          model: orModel(WEB_SEARCH_MODEL_ID),
          plugins: [{ id: "web", max_results: 3 }],
          messages: [
            {
              role: "user",
              content: `Search the web and answer briefly with the key facts: ${query}`,
            },
          ],
          max_tokens: 600,
        }),
      });
      if (!response.ok) {
        logAiProviderError("chat/web_search", response.status, (await response.text()).slice(0, 300));
        return "Web search failed. Answer from what you already know and say the search did not work.";
      }
      const data = await response.json();
      const message = data.choices?.[0]?.message;
      const text: string = typeof message?.content === "string" ? message.content : "";
      const sources: WebCitation[] = (message?.annotations ?? [])
        .filter((a: { type?: string }) => a?.type === "url_citation")
        .map((a: { url_citation?: WebCitation }) => a.url_citation)
        .filter((c: WebCitation | undefined): c is WebCitation => !!c?.url);
      const unique = [...new Map(sources.map((s) => [s.url, s])).values()];
      const sourceList = unique.length
        ? `\n\nSources:\n${unique.map((s) => `- ${s.title ? `${s.title}: ` : ""}${s.url}`).join("\n")}`
        : "";
      return `${text || "No results."}${sourceList}`;
    },
  });
}
