import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { webhook as resendWebhook } from "./emailLog";
import { registerAgentRoutes } from "./agent/dispatch";
import { RANK_LIFETIME } from "./plans";
import { consumeOrFailOpen } from "./rateLimit";
import { retryAfterSeconds } from "./rateLimitConfig";
import { hasLegacyKeyShape, isPresentableKey, storedFormOf } from "./extensionKeyFormat";
import type { Id } from "./_generated/dataModel";

const http = httpRouter();

auth.addHttpRoutes(http);

// Resend reports what happened to each email (convex/emailLog.ts).
http.route({ path: "/resend/events", method: "POST", handler: resendWebhook });

// CORS headers for Chrome extension requests
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// Handle CORS preflight for extension endpoint
http.route({
  path: "/extension/saveJob",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }),
});

// Chrome Extension endpoint: Save a job listing
http.route({
  path: "/extension/saveJob",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const body = await request.json();
      const { apiKey, pageText, pageUrl, pageTitle, status } = body;

      // Validate required fields
      if (!apiKey || typeof apiKey !== "string") {
        return new Response(
          JSON.stringify({ success: false, error: "API key is required" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      if (!pageText || typeof pageText !== "string" || pageText.trim().length < 20) {
        return new Response(
          JSON.stringify({ success: false, error: "Page text is required (minimum 20 characters)" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // Authenticate via API key. Keys are stored hashed; a key made before that is
      // matched once in plaintext and its row rewritten to the hash.
      let keyRecord: { _id: Id<"extensionApiKeys">; userId: string } | null = null;
      if (isPresentableKey(apiKey)) {
        const stored = await storedFormOf(apiKey);
        keyRecord = await ctx.runQuery(internal.extensionApiKeys.lookupByKey, { key: stored });
        if (!keyRecord && hasLegacyKeyShape(apiKey)) {
          keyRecord = await ctx.runMutation(internal.extensionApiKeys.lookupLegacyAndMigrate, { presented: apiKey, stored });
          // A concurrent first request may have just migrated this row to the hash.
          if (!keyRecord) keyRecord = await ctx.runQuery(internal.extensionApiKeys.lookupByKey, { key: stored });
        }
      }
      if (!keyRecord) {
        return new Response(
          JSON.stringify({ success: false, error: "Invalid API key" }),
          { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const rank = await ctx.runQuery(internal.agent.fns.agentPlanRank, {
        userId: keyRecord.userId,
      });
      if (rank < RANK_LIFETIME) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "The Chrome extension is part of Premium and Lifetime.",
            upgradeUrl: "https://www.myjobkompass.com/pricing",
          }),
          { status: 402, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const limit = await consumeOrFailOpen(ctx, "extension", keyRecord.userId);
      if (!limit.ok) {
        const seconds = retryAfterSeconds(limit.retryAfter);
        return new Response(
          JSON.stringify({
            success: false,
            error: "Too many requests. Please try again later.",
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": String(seconds),
              "Cache-Control": "no-store",
              ...corsHeaders,
            },
          },
        );
      }

      // Run the parse + save action
      console.log("Extension HTTP - status from body:", status, "type:", typeof status);
      const result = await ctx.runAction(internal.extensionSaveJob.parseAndSave, {
        userId: keyRecord.userId,
        apiKeyId: keyRecord._id,
        pageText: pageText,
        pageUrl: pageUrl || "",
        pageTitle: pageTitle || "",
        ...(status && typeof status === "string" ? { status } : {}),
      });

      return new Response(
        JSON.stringify({
          success: true,
          jobListingId: result.jobListingId,
          message: "Job listing saved successfully",
        }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    } catch (error: any) {
      console.error("Extension saveJob error:", error);
      // The job-limit message is meant for the user; anything else stays in the logs.
      const raw = String(error?.message ?? "");
      const isJobLimit = raw.includes("Job limit");
      const message = isJobLimit ? raw.slice(raw.indexOf("Job limit")) : "Failed to save job listing";
      const errorStatus = isJobLimit ? 429 : 500;

      return new Response(
        JSON.stringify({ success: false, error: message }),
        { status: errorStatus, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
  }),
});

registerAgentRoutes(http);

export default http;
