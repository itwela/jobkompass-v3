/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as accountEvents from "../accountEvents.js";
import type * as accountEventsModel from "../accountEventsModel.js";
import type * as accountTables from "../accountTables.js";
import type * as admin from "../admin.js";
import type * as adminAuth from "../adminAuth.js";
import type * as agent_activity from "../agent/activity.js";
import type * as agent_activityLog from "../agent/activityLog.js";
import type * as agent_auth from "../agent/auth.js";
import type * as agent_dispatch from "../agent/dispatch.js";
import type * as agent_fns from "../agent/fns.js";
import type * as agent_keyIdentity from "../agent/keyIdentity.js";
import type * as agent_keys from "../agent/keys.js";
import type * as agent_resumeMove from "../agent/resumeMove.js";
import type * as agent_resumePdf from "../agent/resumePdf.js";
import type * as agent_resumeQuestions from "../agent/resumeQuestions.js";
import type * as agent_routes from "../agent/routes.js";
import type * as agent_tailor from "../agent/tailor.js";
import type * as agent_tailorFlow from "../agent/tailorFlow.js";
import type * as aiUsage from "../aiUsage.js";
import type * as aiUsageModel from "../aiUsageModel.js";
import type * as aiUsageSink from "../aiUsageSink.js";
import type * as alertText from "../alertText.js";
import type * as alerts from "../alerts.js";
import type * as auth from "../auth.js";
import type * as authLinking from "../authLinking.js";
import type * as authPasswordReset from "../authPasswordReset.js";
import type * as authSessions from "../authSessions.js";
import type * as baseResume from "../baseResume.js";
import type * as contacts from "../contacts.js";
import type * as crons from "../crons.js";
import type * as documentCount from "../documentCount.js";
import type * as documentFiles from "../documentFiles.js";
import type * as documentFolders from "../documentFolders.js";
import type * as documentUsage from "../documentUsage.js";
import type * as documents from "../documents.js";
import type * as emailAccounts from "../emailAccounts.js";
import type * as emailAgent_draft from "../emailAgent/draft.js";
import type * as emailAgent_followUp from "../emailAgent/followUp.js";
import type * as emailAgent_gmailClient from "../emailAgent/gmailClient.js";
import type * as emailAgent_manualLead from "../emailAgent/manualLead.js";
import type * as emailAgent_mirror from "../emailAgent/mirror.js";
import type * as emailAgent_poll from "../emailAgent/poll.js";
import type * as emailAgent_send from "../emailAgent/send.js";
import type * as emailChange from "../emailChange.js";
import type * as emailChangeLogic from "../emailChangeLogic.js";
import type * as emailList from "../emailList.js";
import type * as emailLog from "../emailLog.js";
import type * as emailLogModel from "../emailLogModel.js";
import type * as extensionApiKeys from "../extensionApiKeys.js";
import type * as extensionKeyFormat from "../extensionKeyFormat.js";
import type * as extensionSaveJob from "../extensionSaveJob.js";
import type * as freeResumeQueue from "../freeResumeQueue.js";
import type * as freeResumeStats from "../freeResumeStats.js";
import type * as http from "../http.js";
import type * as inputSanitizer from "../inputSanitizer.js";
import type * as interviewPreps from "../interviewPreps.js";
import type * as jobFollowUpLog from "../jobFollowUpLog.js";
import type * as jobFollowUps from "../jobFollowUps.js";
import type * as jobLeads from "../jobLeads.js";
import type * as jobSourceValidator from "../jobSourceValidator.js";
import type * as jobStatusHistory from "../jobStatusHistory.js";
import type * as jobs from "../jobs.js";
import type * as linkSafety from "../linkSafety.js";
import type * as mail from "../mail.js";
import type * as performanceInsights from "../performanceInsights.js";
import type * as plans from "../plans.js";
import type * as rateLimit from "../rateLimit.js";
import type * as rateLimitConfig from "../rateLimitConfig.js";
import type * as rateLimits from "../rateLimits.js";
import type * as reminders from "../reminders.js";
import type * as remindersModel from "../remindersModel.js";
import type * as resources from "../resources.js";
import type * as resumeShares from "../resumeShares.js";
import type * as serverSecret from "../serverSecret.js";
import type * as subscriptionWrites from "../subscriptionWrites.js";
import type * as subscriptions from "../subscriptions.js";
import type * as tailoring from "../tailoring.js";
import type * as threads from "../threads.js";
import type * as usage from "../usage.js";
import type * as waitlist from "../waitlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  accountEvents: typeof accountEvents;
  accountEventsModel: typeof accountEventsModel;
  accountTables: typeof accountTables;
  admin: typeof admin;
  adminAuth: typeof adminAuth;
  "agent/activity": typeof agent_activity;
  "agent/activityLog": typeof agent_activityLog;
  "agent/auth": typeof agent_auth;
  "agent/dispatch": typeof agent_dispatch;
  "agent/fns": typeof agent_fns;
  "agent/keyIdentity": typeof agent_keyIdentity;
  "agent/keys": typeof agent_keys;
  "agent/resumeMove": typeof agent_resumeMove;
  "agent/resumePdf": typeof agent_resumePdf;
  "agent/resumeQuestions": typeof agent_resumeQuestions;
  "agent/routes": typeof agent_routes;
  "agent/tailor": typeof agent_tailor;
  "agent/tailorFlow": typeof agent_tailorFlow;
  aiUsage: typeof aiUsage;
  aiUsageModel: typeof aiUsageModel;
  aiUsageSink: typeof aiUsageSink;
  alertText: typeof alertText;
  alerts: typeof alerts;
  auth: typeof auth;
  authLinking: typeof authLinking;
  authPasswordReset: typeof authPasswordReset;
  authSessions: typeof authSessions;
  baseResume: typeof baseResume;
  contacts: typeof contacts;
  crons: typeof crons;
  documentCount: typeof documentCount;
  documentFiles: typeof documentFiles;
  documentFolders: typeof documentFolders;
  documentUsage: typeof documentUsage;
  documents: typeof documents;
  emailAccounts: typeof emailAccounts;
  "emailAgent/draft": typeof emailAgent_draft;
  "emailAgent/followUp": typeof emailAgent_followUp;
  "emailAgent/gmailClient": typeof emailAgent_gmailClient;
  "emailAgent/manualLead": typeof emailAgent_manualLead;
  "emailAgent/mirror": typeof emailAgent_mirror;
  "emailAgent/poll": typeof emailAgent_poll;
  "emailAgent/send": typeof emailAgent_send;
  emailChange: typeof emailChange;
  emailChangeLogic: typeof emailChangeLogic;
  emailList: typeof emailList;
  emailLog: typeof emailLog;
  emailLogModel: typeof emailLogModel;
  extensionApiKeys: typeof extensionApiKeys;
  extensionKeyFormat: typeof extensionKeyFormat;
  extensionSaveJob: typeof extensionSaveJob;
  freeResumeQueue: typeof freeResumeQueue;
  freeResumeStats: typeof freeResumeStats;
  http: typeof http;
  inputSanitizer: typeof inputSanitizer;
  interviewPreps: typeof interviewPreps;
  jobFollowUpLog: typeof jobFollowUpLog;
  jobFollowUps: typeof jobFollowUps;
  jobLeads: typeof jobLeads;
  jobSourceValidator: typeof jobSourceValidator;
  jobStatusHistory: typeof jobStatusHistory;
  jobs: typeof jobs;
  linkSafety: typeof linkSafety;
  mail: typeof mail;
  performanceInsights: typeof performanceInsights;
  plans: typeof plans;
  rateLimit: typeof rateLimit;
  rateLimitConfig: typeof rateLimitConfig;
  rateLimits: typeof rateLimits;
  reminders: typeof reminders;
  remindersModel: typeof remindersModel;
  resources: typeof resources;
  resumeShares: typeof resumeShares;
  serverSecret: typeof serverSecret;
  subscriptionWrites: typeof subscriptionWrites;
  subscriptions: typeof subscriptions;
  tailoring: typeof tailoring;
  threads: typeof threads;
  usage: typeof usage;
  waitlist: typeof waitlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  agent: import("@convex-dev/agent/_generated/component.js").ComponentApi<"agent">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
