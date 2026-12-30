import { meteredFetch } from "@/lib/ai/meter";
import { meteredRoute } from "@/lib/ai/meterRoute";
import { NextRequest, NextResponse } from "next/server";
import { enforceAiRateLimit } from "@/lib/rateLimit/guard";
import { requireSignedIn, rejectLargeBody } from "@/lib/security/session";
import {
  OPENROUTER_CHAT_COMPLETIONS_URL,
  getOpenRouterKey,
  logAiProviderError,
  openRouterHeaders,
  orModel,
} from "@/lib/ai/openrouter";

const ROUTE = "api/chat/retitle";

async function handle(request: NextRequest) {
  // Signed-in only: every call spends OpenRouter money.
  const unauthorized = await requireSignedIn();
  if (unauthorized) return unauthorized;
  const tooLarge = rejectLargeBody(request, 200000);
  if (tooLarge) return tooLarge;
  const limited = await enforceAiRateLimit(request, "ai");
  if (limited) return limited;

  const key = getOpenRouterKey();
  if (!key) {
    logAiProviderError(ROUTE, undefined, "OPENROUTER_API_KEY is not set");
    return NextResponse.json(
      { error: "AI provider not configured" },
      { status: 500 }
    );
  }

  let body: { excerpt?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  const excerpt =
    typeof body.excerpt === "string" ? body.excerpt.trim() : "";
  if (!excerpt) {
    return NextResponse.json(
      { error: "Conversation excerpt is required" },
      { status: 400 }
    );
  }

  try {
    const response = await meteredFetch("chat-title", OPENROUTER_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        ...openRouterHeaders("JobKompass Chat"),
      },
      body: JSON.stringify({
        model: orModel("gpt-4o-mini"),
        messages: [
          {
            role: "system",
            content:
              "Generate a concise, descriptive title (max 50 characters) for this conversation. Only return the title, nothing else.",
          },
          {
            role: "user",
            content: excerpt,
          },
        ],
        max_tokens: 50,
        temperature: 0.7,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      const message =
        data.error?.message || data.message || "AI request failed";
      logAiProviderError(ROUTE, response.status, message);
      return NextResponse.json(
        { error: "Couldn't rename the chat right now." },
        { status: response.status >= 500 ? 502 : 400 }
      );
    }

    const rawTitle = data.choices?.[0]?.message?.content;
    if (typeof rawTitle !== "string") {
      return NextResponse.json(
        { error: "Invalid response from title generation" },
        { status: 502 }
      );
    }

    const title = rawTitle.trim().slice(0, 100) || "New chat";
    return NextResponse.json({ title });
  } catch (err) {
    console.error("Retitle API error:", err);
    return NextResponse.json(
      { error: "Failed to generate title" },
      { status: 500 }
    );
  }
}

export const POST = meteredRoute({ trigger: "rename-chat", surface: "web" }, handle);
