/**
 * meteredRoute: wraps a Next route handler so every model call inside it is recorded.
 *
 *   export const POST = meteredRoute({ trigger: "chat", surface: "web", agentStep: "chat-reply" }, handler);
 *
 * The person is never taken from the request body. The row is sent with their own session
 * token and Convex reads the user off it (convex/aiUsage.ts); no session means an anonymous
 * visitor. RESUME_EXPORT_SECRET proves the row came from this server.
 */
import { ConvexHttpClient } from "convex/browser";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { after, type NextRequest } from "next/server";
import { api } from "@/convex/_generated/api";
import { flushScope, newScope, runInScope, type AiSink, type MeterScopeOptions } from "./meter";
import "./meterNode";

function convexSink(token: Promise<string | undefined>): AiSink {
  return async (event) => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
    const serverSecret = process.env.RESUME_EXPORT_SECRET;
    if (!url || !serverSecret) throw new Error("NEXT_PUBLIC_CONVEX_URL or RESUME_EXPORT_SECRET is not set");
    const client = new ConvexHttpClient(url);
    const session = await token;
    if (session) client.setAuth(session);
    try {
      await client.mutation(api.aiUsage.record, { serverSecret, ...event });
    } catch (error) {
      if (!session) throw error;
      // The session may have expired during a long run. The spend still counts; it is stored
      // as "signed in, person unknown" rather than lost. callId makes the retry safe.
      client.clearAuth();
      await client.mutation(api.aiUsage.record, { serverSecret, ...event, sessionLost: true });
    }
  };
}

export function meteredRoute<R extends Response>(
  options: Omit<MeterScopeOptions, "sink" | "clientKeyId">,
  handler: (request: NextRequest) => Promise<R>,
): (request: NextRequest) => Promise<R> {
  return async (request) => {
    // Read now: cookies are not readable once the response has been sent.
    const token = convexAuthNextjsToken().catch(() => undefined);
    const scope = newScope({ ...options, sink: convexSink(token) });
    try {
      return await runInScope(scope, () => handler(request));
    } finally {
      if (scope.calls > 0) {
        try {
          after(() => flushScope(scope)); // keeps the function alive without holding the reply
        } catch {
          await flushScope(scope); // not inside a Next request (tests)
        }
      }
    }
  };
}
