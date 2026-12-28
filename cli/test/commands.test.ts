import { describe, expect, it } from "vitest";
import { commands, flagKey, parseList } from "../src/commands";

const find = (name: string) => commands.find((c) => c.name === name);

describe("keys commands", () => {
  it("map to the /agent/keys routes", () => {
    expect(find("keys create")).toMatchObject({ method: "POST", path: "/agent/keys", identityBody: true });
    expect(find("keys list")).toMatchObject({ method: "GET", path: "/agent/keys" });
    expect(find("keys revoke")).toMatchObject({ method: "DELETE", path: "/agent/keys", confirm: true });
  });

  it("create takes --name; identity comes from the global --agent/--model/--provider/--agent-id flags", () => {
    expect(find("keys create")!.opts).toEqual([{ flag: "--name <name>", api: "name", type: "str", desc: "e.g. laptop (default cli)" }]);
  });

  it("revoke requires --id and takes --self", () => {
    const opts = find("keys revoke")!.opts;
    expect(opts.find((o) => o.api === "id")).toMatchObject({ flag: "--id <id>", required: true });
    expect(opts.find((o) => o.api === "self")).toMatchObject({ flag: "--self", type: "bool" });
  });

  it("list sends nothing", () => {
    expect(find("keys list")!.opts).toEqual([]);
  });
});

describe("resume question commands", () => {
  it("registers questions, answer and tailor against the right routes", () => {
    expect(find("resumes questions")).toMatchObject({ method: "GET", path: "/agent/resumes/questions" });
    expect(find("resumes answer")).toMatchObject({ method: "POST", path: "/agent/resumes/answers" });
    expect(find("resumes tailor")).toMatchObject({ method: "POST", path: "/agent/resumes/tailor" });
  });

  it("tailor takes an optional --instructions", () => {
    const opt = find("resumes tailor")!.opts.find((o) => o.api === "instructions");
    expect(opt).toMatchObject({ flag: "--instructions <text>", type: "str" });
    expect(opt).not.toHaveProperty("required", true);
  });

  it("add and update take --job and --ai-questions", () => {
    for (const name of ["resumes add", "resumes update"]) {
      const apis = find(name)!.opts.map((o) => o.api);
      expect(apis).toContain("jobId");
      expect(apis).toContain("aiQuestions");
    }
  });

  it("answer requires id and json answers", () => {
    const opts = find("resumes answer")!.opts;
    expect(opts.find((o) => o.api === "answers")).toMatchObject({ type: "json", required: true });
    expect(opts.find((o) => o.api === "id")).toMatchObject({ required: true });
  });

  it("has no duplicate command names or duplicate flags", () => {
    const names = commands.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const c of commands) {
      const flags = c.opts.flatMap((o) => [o.flag, ...(o.fileFlag ? [o.fileFlag] : [])]).map((f) => f.split(" ")[0]);
      expect(new Set(flags).size).toBe(flags.length);
    }
  });
});

describe("job status and follow-up commands", () => {
  it("lists Follow Up wherever a job status is passed", () => {
    for (const name of ["jobs list", "jobs add", "jobs update"]) {
      expect(find(name)!.opts.find((o) => o.api === "status")!.desc!.split("|")).toContain("Follow Up");
    }
  });

  it("map to the /agent/jobs/followups routes", () => {
    expect(find("jobs followups add")).toMatchObject({ method: "POST", path: "/agent/jobs/followups" });
    expect(find("jobs followups list")).toMatchObject({ method: "GET", path: "/agent/jobs/followups" });
    expect(find("jobs followups list")!.opts).toEqual([{ flag: "--id <jobId>", api: "jobId", type: "str", required: true }]);
  });

  it("add maps flags to the API params and requires the ones the API requires", () => {
    const opts = find("jobs followups add")!.opts;
    expect(Object.fromEntries(opts.map((o) => [o.flag.split(" ")[0], o.api]))).toEqual({
      "--id": "jobId", "--channel": "channel", "--recipient": "recipient", "--number": "followUpNumber", "--total": "totalFollowUps",
      "--sent-at": "sentAt", "--subject": "subject", "--summary": "summary", "--body": "body",
    });
    expect(opts.filter((o) => o.required).map((o) => o.api)).toEqual(["jobId", "channel", "recipient", "followUpNumber", "summary"]);
    expect(opts.filter((o) => o.type === "num").map((o) => o.api)).toEqual(["followUpNumber", "totalFollowUps"]);
    expect(opts.find((o) => o.api === "body")!.fileFlag).toBe("--body-file <path>");
  });

  it("flagKey matches commander's camelCase", () => {
    expect(flagKey("--body-file <path>")).toBe("bodyFile");
    expect(flagKey("--id <id>")).toBe("id");
  });
});

describe("folder commands", () => {
  it("registers folders list and resumes move against the right routes", () => {
    expect(find("folders list")).toMatchObject({ method: "GET", path: "/agent/folders" });
    expect(find("resumes move")).toMatchObject({ method: "POST", path: "/agent/resumes/move" });
  });

  it("resumes move maps flags to the API params", () => {
    const opts = find("resumes move")!.opts;
    const by = (api: string) => opts.find((o) => o.api === api);
    expect(by("folder")).toMatchObject({ flag: "--folder <name|id>", type: "str", required: true });
    expect(by("resumeIds")).toMatchObject({ flag: "--ids <ids>", type: "list" });
    expect(by("allExceptFavorites")).toMatchObject({ flag: "--all-except-favorites", type: "bool" });
    expect(by("dryRun")).toMatchObject({ flag: "--dry-run", type: "bool" });
    expect(by("confirm")).toMatchObject({ flag: "--yes", type: "bool" });
  });

  it("resumes move is not a generic confirm command (the server dry-runs bulk without --yes)", () => {
    expect(find("resumes move")!.confirm).toBeUndefined();
  });

  it("coverletters move maps flags to the API params", () => {
    const spec = find("coverletters move")!;
    expect(spec).toMatchObject({ method: "POST", path: "/agent/coverletters/move", itemNoun: "cover letter" });
    expect(spec.confirm).toBeUndefined(); // server dry-runs bulk without --yes
    const by = (api: string) => spec.opts.find((o) => o.api === api);
    expect(by("folder")).toMatchObject({ flag: "--folder <name|id>", type: "str", required: true });
    expect(by("coverLetterIds")).toMatchObject({ flag: "--ids <ids>", type: "list" });
    expect(by("all")).toMatchObject({ flag: "--all", type: "bool" });
    expect(by("unfiledOnly")).toMatchObject({ flag: "--unfiled-only", type: "bool" });
    expect(by("dryRun")).toMatchObject({ flag: "--dry-run", type: "bool" });
    expect(by("confirm")).toMatchObject({ flag: "--yes", type: "bool" });
  });

  it("parseList splits comma ids, trims, drops empties and duplicates", () => {
    expect(parseList("a, b,,c ,a")).toEqual(["a", "b", "c"]);
    expect(parseList("")).toEqual([]);
  });
});
