import { Command } from "commander";
import { readFileSync } from "node:fs";
import { commands, flagKey, parseList, type CommandSpec, type OptSpec } from "./commands";
import { apiRequest, CliError } from "./client";
import { emit } from "./output";
import { UNSCOPED_KEY_NOTICE, agentHeaders, clientHeaders, keyIdentityBody, keyModelWarning, type AgentFlags } from "./agent";
import { resolveDate } from "./dates";
import { configPath, deleteConfig, loadConfig, saveConfig } from "./config";
import pkg from "../package.json";

const program = new Command();
program
  .name("jk")
  .description("Agent-first CLI for JobKompass. All output is JSON when piped; add --json to force it.")
  .option("--json", "Force JSON output")
  .option("--agent <name>", "Agent name for the activity log (env JK_AGENT_NAME)")
  .option("--agent-id <id>", "Agent id for the activity log (env JK_AGENT_ID)")
  .option("--model <model>", "Model the agent runs on (env JK_AGENT_MODEL)")
  .option("--provider <p>", "Model provider, e.g. anthropic (env JK_AGENT_PROVIDER)")
  .version(pkg.version);

function identityFlags(): AgentFlags {
  const { agent, agentId, model, provider } = program.opts();
  return { agent, agentId, model, provider };
}

function identityHeaders(): Record<string, string> {
  return { ...clientHeaders(pkg.version), ...agentHeaders(identityFlags()) };
}

/** `jk auth status` / `login`: say so when the key does not name its agent. */
function withKeyNotice(data: unknown): object {
  const d = (data ?? {}) as { key?: { scoped?: boolean } };
  return d.key && d.key.scoped === false ? { notice: UNSCOPED_KEY_NOTICE, ...d } : d;
}

function coerceOpt(spec: OptSpec, raw: unknown): unknown {
  if (raw === undefined) return undefined;
  switch (spec.type) {
    case "num": {
      const n = Number(raw);
      if (Number.isNaN(n)) fatal("invalid_option", `Option ${spec.flag.split(" ")[0]} must be a number, got '${raw}'`, undefined, 1);
      return n;
    }
    case "bool":
      return true; // value-less flag
    case "list":
      return parseList(String(raw));
    case "json":
      try {
        const text = String(raw);
        return JSON.parse(text.startsWith("@") ? readFileSync(text.slice(1), "utf8") : text);
      } catch {
        fatal("invalid_option", `Option ${spec.flag.split(" ")[0]} must be valid JSON`, `Example: '${spec.desc ?? "[...]"}'`, 1);
      }
      break;
    case "date":
      try {
        return resolveDate(String(raw));
      } catch (err) {
        fatal("invalid_option", err instanceof Error ? err.message : String(err), undefined, 1);
      }
      break;
    default:
      return raw;
  }
}

/** What the user passed for an option: the flag's value, or the text of its "--x-file <path>". */
function rawValue(opt: OptSpec, options: Record<string, unknown>): unknown {
  const value = options[flagKey(opt.flag)];
  const file = opt.fileFlag ? options[flagKey(opt.fileFlag)] : undefined;
  if (file === undefined) return value;
  if (value !== undefined) fatal("invalid_option", `Pass ${opt.flag.split(" ")[0]} or ${opt.fileFlag!.split(" ")[0]}, not both`, undefined, 1);
  try {
    return readFileSync(String(file), "utf8");
  } catch {
    return fatal("invalid_option", `Could not read '${String(file)}' for ${opt.fileFlag!.split(" ")[0]}`, undefined, 1);
  }
}

function fatal(code: string, message: string, hint: string | undefined, exitCode: number): never {
  const err = { ok: false, error: { code, message, ...(hint ? { hint } : {}) } };
  if (process.stderr.isTTY) {
    process.stderr.write(`error (${code}): ${message}\n${hint ? `hint: ${hint}\n` : ""}`);
  } else {
    process.stderr.write(JSON.stringify(err) + "\n");
  }
  process.exit(exitCode);
}

function register(spec: CommandSpec): void {
  const path = spec.name.split(" ");
  const verb = path.pop()!;
  let parent = program;
  for (const [i, noun] of path.entries()) {
    parent = parent.commands.find((c) => c.name() === noun) ?? parent.command(noun).description(`${path.slice(0, i + 1).join(" ")} commands`);
  }
  const cmd = parent.command(verb).description(spec.desc);
  for (const opt of spec.opts) {
    const desc = opt.desc ?? "";
    if (opt.required) cmd.requiredOption(opt.flag, desc, opt.default);
    else cmd.option(opt.flag, desc, opt.default);
    if (opt.fileFlag) cmd.option(opt.fileFlag, `Read ${opt.flag.split(" ")[0]} from a text file`);
  }
  if (spec.confirm) cmd.option("--yes", "Confirm this destructive action");
  cmd.action(async (options: Record<string, unknown>) => {
    if (spec.confirm && !options.yes) {
      fatal("confirm_required", `'jk ${spec.name}' is destructive.`, `Re-run with --yes to confirm.`, 1);
    }
    const payload: Record<string, unknown> = {};
    for (const opt of spec.opts) {
      const value = coerceOpt(opt, rawValue(opt, options));
      if (value !== undefined) payload[opt.api] = value;
    }
    if (spec.identityBody) {
      const body = keyIdentityBody(identityFlags());
      Object.assign(payload, body);
      const warning = keyModelWarning(body);
      if (warning) process.stderr.write(`warning: ${warning}\n`);
    }
    try {
      const data =
        spec.method === "GET" || spec.method === "DELETE"
          ? await apiRequest(spec.method, spec.path, { query: payload, headers: identityHeaders() })
          : await apiRequest(spec.method, spec.path, { body: payload, headers: identityHeaders() });
      emit(data, { json: Boolean(program.opts().json), itemNoun: spec.itemNoun });
    } catch (err) {
      if (err instanceof CliError) fatal(err.code, err.message, err.hint, err.exitCode);
      throw err;
    }
  });
}

for (const spec of commands) register(spec);

// ---- auth ----
const auth = program.command("auth").description("Manage the API key");
auth
  .command("login <key>")
  .description("Save the API key to " + configPath())
  .action(async (key: string) => {
    saveConfig({ apiKey: key });
    try {
      const data = await apiRequest("GET", "/agent/ping", { headers: identityHeaders() });
      emit({ saved: true, ...withKeyNotice(data) }, { json: Boolean(program.opts().json) });
    } catch (err) {
      deleteConfig();
      if (err instanceof CliError) fatal(err.code, `Key rejected: ${err.message}`, err.hint, err.exitCode);
      throw err;
    }
  });
auth
  .command("status")
  .description("Verify the configured key")
  .action(async () => {
    try {
      const data = await apiRequest("GET", "/agent/ping", { headers: identityHeaders() });
      emit({ authenticated: true, baseUrl: loadConfig().baseUrl, ...withKeyNotice(data) }, { json: Boolean(program.opts().json) });
    } catch (err) {
      if (err instanceof CliError) fatal(err.code, err.message, err.hint, err.exitCode);
      throw err;
    }
  });
auth
  .command("logout")
  .description("Delete the stored key")
  .action(() => {
    deleteConfig();
    emit({ loggedOut: true }, { json: Boolean(program.opts().json) });
  });

// ---- schema ----
program
  .command("schema")
  .description("Full machine-readable API surface (teach an agent everything in one call)")
  .action(async () => {
    try {
      const data = await apiRequest("GET", "/agent/schema", { headers: identityHeaders() });
      emit(data, { json: true });
    } catch (err) {
      if (err instanceof CliError) fatal(err.code, err.message, err.hint, err.exitCode);
      throw err;
    }
  });

program.parseAsync(process.argv);
