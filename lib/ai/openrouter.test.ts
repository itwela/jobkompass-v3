import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aiProviderErrorStatus, logAiProviderError, orModel } from "./openrouter";

describe("orModel", () => {
  it("prefixes bare OpenAI names and leaves vendor ids alone", () => {
    expect(orModel("gpt-5-mini")).toBe("openai/gpt-5-mini");
    expect(orModel("gpt-4o-mini")).toBe("openai/gpt-4o-mini");
    expect(orModel("openai/gpt-5-nano")).toBe("openai/gpt-5-nano");
    expect(orModel("anthropic/claude-sonnet-5.5")).toBe("anthropic/claude-sonnet-5.5");
  });
});

describe("logAiProviderError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("names the route and says out of credits on 402", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(logAiProviderError("api/chat", Object.assign(new Error("Insufficient credits"), { status: 402 }))).toBe(402);
    const line = String(spy.mock.calls[0][0]);
    expect(line).toMatch(/^\[ai-provider\] route=api\/chat \| status=402 \| .*out of credits/);
    expect(line).toContain("Insufficient credits");
  });

  it("logs a raw fetch status with its body", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logAiProviderError("api/chat/retitle", 429, "Rate limit exceeded");
    expect(String(spy.mock.calls[0][0])).toMatch(/route=api\/chat\/retitle \| status=429 \| OpenRouter rate limit hit \| message=Rate limit exceeded/);
  });

  it("stays quiet for errors that are not provider HTTP errors", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(logAiProviderError("api/template/generate", new Error("Convex said no"))).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it("finds a status on a wrapped cause", () => {
    expect(aiProviderErrorStatus({ cause: { status: 402 } })).toBe(402);
  });
});

describe("no direct OpenAI calls", () => {
  const roots = ["app", "lib", "convex"];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "_generated") continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        files.push(full);
      }
    }
  };
  for (const r of roots) walk(path.resolve(__dirname, "../..", r));

  it("no source needs an OpenAI key or calls api.openai.com", () => {
    const offenders = files.filter((f) =>
      /OPENAI_API_KEY|api\.openai\.com|setDefaultOpenAIKey|setTracingExportApiKey|webSearchTool\(/.test(fs.readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
