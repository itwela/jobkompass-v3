import { describe, expect, it } from "vitest";
import { Agent, RunContext, Usage, run } from "@openai/agents";
import {
  documentGateResult,
  documentLimitFromResult,
  documentLimitFromToolCalls,
  documentLimitMessage,
  stopOnDocumentLimit,
} from "@/lib/chat/documentLimit";
import { traceSteps } from "@/lib/chat/toolTrace";
import { createCoverLetterJakeTemplateTool, createResumeJakeTemplateTool } from "@/app/ai/tools/file";

// What convex/usage.ts reserveDocument (and canGenerateDocument) returns for a Free person at 2 of 2.
const freeAtLimit = { allowed: false, reason: "Document limit reached", used: 2, limit: 2, planId: "free" };

const letterInput = {
  personalInfo: { firstName: "Jordan", lastName: "Lee", email: "jordan@example.com", phone: null, location: null },
  jobInfo: { company: "PTC", position: "Solutions Engineer", hiringManagerName: null, companyAddress: null },
  letterContent: { openingParagraph: "Hello.", bodyParagraphs: ["I build things."], closingParagraph: "Thanks." },
};

/**
 * A Convex client whose quota reservation (usage.reserveDocument, a mutation: the check and
 * the hold are one transaction) answers with `answer` (or throws it). Nothing else may run.
 */
function fakeConvex(answer: unknown, opts: { throws?: boolean } = {}) {
  const calls: string[] = [];
  const client = {
    query: async () => {
      calls.push("query");
      throw new Error("no reads expected before the reservation");
    },
    mutation: async () => {
      calls.push("mutation");
      if (opts.throws) throw answer;
      return answer;
    },
  };
  return { client: client as never, calls };
}

describe("documentGateResult", () => {
  it("lets the document through when the plan has room", () => {
    expect(documentGateResult({ allowed: true, used: 1, limit: 2 }, "cover letter")).toBeNull();
  });

  it("returns a structured limit result, not an error, at 2 of 2 on Free", () => {
    expect(documentGateResult(freeAtLimit, "cover letter")).toEqual({
      success: false,
      error: "Document limit reached",
      message: "You've used 2 of 2 free AI documents this month.",
      limitReached: true,
      used: 2,
      limit: 2,
      planId: "free",
    });
  });

  it("does not offer an upgrade when the check failed because the session is gone", () => {
    const r = documentGateResult({ allowed: false, reason: "Not authenticated" }, "resume");
    expect(r).toMatchObject({ success: false, error: "Not authenticated" });
    expect(r).not.toHaveProperty("limitReached");
  });
});

describe("documentLimitMessage", () => {
  it("says free only on the Free plan", () => {
    expect(documentLimitMessage({ used: 2, limit: 2, planId: "free" })).toBe("You've used 2 of 2 free AI documents this month.");
    expect(documentLimitMessage({ used: 180, limit: 180, planId: "premium" })).toBe("You've used 180 of 180 AI documents this month.");
  });

  it("never reads more used than the limit", () => {
    expect(documentLimitFromResult({ limitReached: true, used: 3, limit: 2, planId: "free" })).toEqual({ used: 2, limit: 2, planId: "free" });
  });
});

describe("documentLimitFromToolCalls", () => {
  const limitResult = documentGateResult(freeAtLimit, "cover letter");

  it("reads the limit off the serialised tool result the chat route streams", () => {
    const calls = [
      { name: "getJobById", result: { type: "text", text: JSON.stringify({ success: true, job: { title: "SE" } }) } },
      { name: "createCoverLetterJakeTemplate", result: { type: "text", text: JSON.stringify(limitResult) } },
    ];
    expect(documentLimitFromToolCalls(calls)).toEqual({ used: 2, limit: 2, planId: "free" });
  });

  it("ignores the job tracker's own limit and ordinary failures", () => {
    expect(documentLimitFromToolCalls([{ name: "addJobToTracker", result: { success: false, limitReached: true } }])).toBeNull();
    expect(documentLimitFromToolCalls([{ name: "createCoverLetterJakeTemplate", result: { success: false, message: "Failed to generate cover letter" } }])).toBeNull();
    expect(documentLimitFromToolCalls(undefined)).toBeNull();
  });

  it("shows the limit as a plain step, not a failure", () => {
    const steps = traceSteps([{ name: "createCoverLetterJakeTemplate", result: limitResult }]);
    expect(steps).toEqual([{ tone: "bar-3", text: "Not written · AI document limit reached" }]);
  });
});

describe("stopOnDocumentLimit (the chat agent's toolUseBehavior)", () => {
  const tool = (name: string) => ({ name });

  it("ends the turn with the limit message", () => {
    const out = stopOnDocumentLimit({}, [{ type: "function_output", tool: tool("createCoverLetterJakeTemplate"), output: documentGateResult(freeAtLimit, "cover letter") }]);
    expect(out).toEqual({ isFinalOutput: true, isInterrupted: undefined, finalOutput: "You've used 2 of 2 free AI documents this month." });
  });

  it("lets every other result go back to the model", () => {
    expect(stopOnDocumentLimit({}, [{ type: "function_output", tool: tool("getJobById"), output: { success: true } }]).isFinalOutput).toBe(false);
    expect(stopOnDocumentLimit({}, [{ type: "function_output", tool: tool("addJobToTracker"), output: { limitReached: true } }]).isFinalOutput).toBe(false);
  });
});

describe("chat document tools at the limit", () => {
  it("the cover letter tool returns the limit result and writes nothing", async () => {
    const { client, calls } = fakeConvex(freeAtLimit);
    const t = createCoverLetterJakeTemplateTool(client) as any;
    const out = await t.invoke(new RunContext(), JSON.stringify(letterInput));
    expect(out).toMatchObject({ success: false, limitReached: true, used: 2, limit: 2, planId: "free" });
    expect(calls).toEqual(["mutation"]);
    expect(stopOnDocumentLimit({}, [{ type: "function_output", tool: { name: t.name }, output: out }])).toMatchObject({ isFinalOutput: true });
  });

  it("the cover letter tool turns a failed check into a result instead of throwing", async () => {
    const { client } = fakeConvex(new Error("Convex down"), { throws: true });
    const t = createCoverLetterJakeTemplateTool(client) as any;
    const out = await t.invoke(new RunContext(), JSON.stringify(letterInput));
    expect(out).toMatchObject({ success: false, message: "Failed to generate cover letter" });
    expect(out).not.toHaveProperty("limitReached");
  });

  it("the resume tool returns the same limit result", async () => {
    const prev = process.env.LATEX_SERVICE_URL;
    process.env.LATEX_SERVICE_URL = "http://latex.invalid";
    try {
      const { client, calls } = fakeConvex(freeAtLimit);
      const t = createResumeJakeTemplateTool(client) as any;
      const input = { personalInfo: { firstName: "Jordan", lastName: "Lee", email: "jordan@example.com" }, templateId: "jake" };
      const out = await t.invoke(new RunContext(), JSON.stringify(input));
      expect(out).toMatchObject({ success: false, limitReached: true, used: 2, limit: 2, planId: "free" });
      expect(calls).toEqual(["mutation"]);
    } finally {
      if (prev === undefined) delete process.env.LATEX_SERVICE_URL;
      else process.env.LATEX_SERVICE_URL = prev;
    }
  });
});

describe("a chat run that hits the limit", () => {
  it("stops after the tool and the history carries a result the route reads as the limit", async () => {
    const { client } = fakeConvex(freeAtLimit);
    let modelCalls = 0;
    // A scripted model: it asks for the cover letter once. A second call would mean the
    // run went back to the model after the limit.
    const model = {
      async getResponse() {
        modelCalls += 1;
        if (modelCalls > 1) throw new Error("the run asked the model again");
        return {
          usage: new Usage(),
          output: [{ type: "function_call", callId: "call_1", name: "createCoverLetterJakeTemplate", arguments: JSON.stringify(letterInput), status: "completed" }],
        };
      },
      async *getStreamedResponse() { throw new Error("not used"); },
    };
    const agent = new Agent({
      name: "JobKompass",
      instructions: "test",
      tools: [createCoverLetterJakeTemplateTool(client)],
      toolUseBehavior: stopOnDocumentLimit,
      model: model as never,
    });
    const result = await run(agent, "Write a cover letter for the Solutions Engineer role at PTC.");
    expect(modelCalls).toBe(1);
    expect(result.finalOutput).toBe("You've used 2 of 2 free AI documents this month.");

    // The same extraction app/api/chat/route.ts does on result.history.
    const outputs = new Map<string, unknown>();
    for (const item of result.history as any[]) if (item.type === "function_call_result") outputs.set(item.callId, item.output);
    const toolCalls = (result.history as any[])
      .filter((item) => item.type === "function_call")
      .map((item) => ({ name: item.name, arguments: JSON.parse(item.arguments), result: outputs.get(item.callId) }));
    expect(documentLimitFromToolCalls(toolCalls)).toEqual({ used: 2, limit: 2, planId: "free" });
  });
});
