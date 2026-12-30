import type { ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { AiSink } from "../lib/ai/meter";

/** Where a Convex action's model calls are recorded: under the person it is working for. */
export function usageSink(ctx: Pick<ActionCtx, "runMutation">, userId: string): AiSink {
  return (event) => ctx.runMutation(internal.aiUsage.recordInternal, { userId, ...event });
}

/** The retired email agent. Nothing starts it any more; if something does, its spend shows. */
export function emailMeter(ctx: Pick<ActionCtx, "runMutation">, userId: string) {
  return { trigger: "retired-email-agent", surface: "web", sink: usageSink(ctx, userId) } as const;
}
