/**
 * trackedStep: wraps a route so the person's activity log says it was tried, and how it ended.
 *
 *   export const POST = meteredRoute({ ... }, trackedStep("resume_read", async (request, step) => {
 *     step.detail = "pdf";
 *     ...
 *   }));
 *
 * The reason comes from the reply's own `code`, or its status. Only values on the lists in
 * convex/accountEventsModel.ts are stored. Writing the log never slows or fails the request.
 */
import { randomUUID } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { after, type NextRequest } from "next/server";
import { api } from "@/convex/_generated/api";
import { reasonOf, type AccountEventName, type Reason } from "@/convex/accountEventsModel";

export interface StepNote { detail?: string; reason?: Reason }

async function send(token: Promise<string | undefined>, args: Record<string, unknown>): Promise<void> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  const serverSecret = process.env.RESUME_EXPORT_SECRET;
  const session = await token;
  if (!url || !serverSecret || !session) return;
  const write = async (auth: boolean) => {
    const client = new ConvexHttpClient(url);
    if (auth) client.setAuth(session);
    await client.mutation(api.accountEvents.step, { serverSecret, ...args } as never);
  };
  try {
    await write(true);
  } catch {
    // The session can expire during a long run. The end is matched by run id, so it needs none.
    await write(false).catch((error) => console.error("[activity] not saved", error instanceof Error ? error.name : ""));
  }
}

export function trackedStep<R extends Response>(
  event: AccountEventName,
  handler: (request: NextRequest, step: StepNote) => Promise<R>,
): (request: NextRequest) => Promise<R> {
  return async (request) => {
    // Read now: cookies are not readable once the response has been sent.
    const token = convexAuthNextjsToken().catch(() => undefined);
    const run = { runId: randomUUID(), event, at: Date.now() };
    const note: StepNote = {};
    const started = send(token, { ...run, outcome: "started" });
    const finish = async (outcome: "ok" | "failed", reason?: Reason) => {
      const end = { ...run, outcome, reason, detail: note.detail, ms: Date.now() - run.at };
      const write = async () => { await started; await send(token, end); };
      try {
        after(write); // keeps the function alive without holding the reply
      } catch {
        await write(); // not inside a Next request (tests)
      }
    };
    let response: R;
    try {
      response = await handler(request, note);
    } catch (error) {
      await finish("failed", "crashed");
      throw error;
    }
    if (response.ok) await finish("ok");
    else {
      const body = (await response.clone().json().catch(() => null)) as { code?: unknown } | null;
      await finish("failed", note.reason ?? reasonOf(response.status, body?.code));
    }
    return response;
  };
}
