import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { NextRequest, NextResponse } from "next/server";
import {
  isQueueTicket,
  retryAfterSeconds,
  type FreeResumeAdmission,
} from "../../convex/rateLimitConfig";
import { anonymousKeyFromHeaders } from "./anonymousKey";
import { enforceAiRateLimit } from "./guard";
import { waitPhrase } from "../freeResumeQueue/format";

const admitRef = makeFunctionReference<
  "mutation",
  { anonymousKey: string; ticket?: string; serverSecret: string },
  FreeResumeAdmission
>("freeResumeQueue:admit");

const NO_STORE = { "Cache-Control": "no-store" };

/** Shown when this network already has a resume waiting somewhere else. */
export function alreadyQueuedMessage(waitMs: number): string {
  return `You already have a resume in line. It starts in ${waitPhrase(waitMs)}.`;
}

export const TICKET_USED_MESSAGE = "This resume already ran in another tab.";

/**
 * Turns the queue's decision into the route's answer. Null means run the request.
 * Pure apart from building the response, so it is tested on its own.
 */
export function responseForAdmission(
  admission: FreeResumeAdmission,
  now = Date.now(),
): NextResponse | null {
  switch (admission.outcome) {
    case "allowed":
      return null;
    case "queued": {
      const waitMs = Math.max(0, admission.readyAt - now);
      return NextResponse.json(
        {
          queued: true,
          ticket: admission.ticket,
          readyAt: admission.readyAt,
          expiresAt: admission.expiresAt,
          waitMs,
        },
        { status: 202, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds(waitMs)) } },
      );
    }
    case "alreadyQueued": {
      const waitMs = Math.max(0, admission.readyAt - now);
      return NextResponse.json(
        { error: alreadyQueuedMessage(waitMs), alreadyQueued: true, readyAt: admission.readyAt, waitMs },
        { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds(waitMs)) } },
      );
    }
    case "ticketUsed":
      return NextResponse.json(
        { error: TICKET_USED_MESSAGE, ticketUsed: true },
        { status: 409, headers: NO_STORE },
      );
    case "limited":
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        {
          status: 429,
          headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds(admission.retryAfter)) },
        },
      );
  }
}

function isAdmission(value: unknown): value is FreeResumeAdmission {
  const outcome = (value as { outcome?: unknown } | null)?.outcome;
  return (
    outcome === "allowed" ||
    outcome === "queued" ||
    outcome === "alreadyQueued" ||
    outcome === "ticketUsed" ||
    outcome === "limited"
  );
}

/**
 * The free generator's limit, with a line. Browsers that send `acceptsQueue`
 * wait in line when the IP hash is over its window (202 with a ticket) and come
 * back with the ticket to run. Everyone else gets the plain limit.
 *
 * Fails safe: if `freeResumeQueue.admit` is not deployed or errors, this is
 * exactly `enforceAiRateLimit(request, "freeResume")`: a 429 when over the
 * limit, and allowed when the limiter itself is missing.
 */
export async function admitFreeResume(
  request: NextRequest,
  options: { acceptsQueue?: unknown; ticket?: unknown },
): Promise<NextResponse | null> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;
  if (options.acceptsQueue !== true || !convexUrl) {
    return enforceAiRateLimit(request, "freeResume");
  }

  let admission: unknown;
  try {
    const client = new ConvexHttpClient(convexUrl);
    admission = await client.mutation(admitRef, {
      anonymousKey: anonymousKeyFromHeaders(request.headers),
      serverSecret: process.env.RESUME_EXPORT_SECRET ?? "",
      ...(isQueueTicket(options.ticket) ? { ticket: options.ticket } : {}),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    console.warn(`Free resume queue unavailable; using the plain limit (${name}).`);
    return enforceAiRateLimit(request, "freeResume");
  }

  if (!isAdmission(admission)) {
    console.warn("Free resume queue gave an unexpected answer; using the plain limit.");
    return enforceAiRateLimit(request, "freeResume");
  }
  return responseForAdmission(admission);
}
