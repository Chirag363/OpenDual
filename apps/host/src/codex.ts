// The owner's Codex program: finding it, checking its sign-in, listing its models, and starting it as a model.
// The model calls themselves (Codex's app-server protocol) are the Codex provider in @opendual/core.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rm, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import type { CodexEngine, EngineProcess } from "@opendual/core/providers/codex";
import { ProviderError } from "@opendual/core/types";
import type { CodexStatus, ModelOption } from "@opendual/protocol";

/** How to start Codex: the program, and arguments that go before Codex's own (tests run a script through node). */
export interface CodexCommand {
  file: string;
  args: string[];
}

const SECRET_ENV = /^(ANTHROPIC_|OPENAI_|CODEX_API_KEY$|COMPOSIO_API_KEY$|OPENDUAL_)/i;

/**
 * The owner's Codex: OPENDUAL_CODEX_PATH, else `codex` on PATH, else (Windows) the one inside the Codex app.
 * The path comes from the environment, never from settings, so nothing that can edit settings can choose a program.
 */
export async function findCodex(env: NodeJS.ProcessEnv = process.env): Promise<CodexCommand | undefined> {
  if (env.OPENDUAL_CODEX_PATH) return existsSync(env.OPENDUAL_CODEX_PATH) ? { file: env.OPENDUAL_CODEX_PATH, args: [] } : undefined;
  const names = process.platform === "win32" ? ["codex.exe"] : ["codex"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) {
    for (const name of names) if (existsSync(join(dir, name))) return { file: join(dir, name), args: [] };
  }
  if (process.platform === "win32") {
    const found = await output("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Get-AppxPackage -Name OpenAI.Codex).InstallLocation"], env, 10_000);
    const location = found.stdout.trim().split(/\r?\n/)[0];
    const file = location && join(location, "app", "resources", "codex.exe");
    if (file && existsSync(file)) return { file, args: [] };
  }
  return undefined;
}

/** The environment Codex gets: everything but API keys, so it runs on the owner's Codex sign-in. */
function codexEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && !SECRET_ENV.test(entry[0])));
}

/** A short command's output, without blocking the host. */
function output(file: string, args: string[], env: NodeJS.ProcessEnv, timeout: number, maxBuffer = 64 * 1024, signal?: AbortSignal): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: "utf8", timeout, windowsHide: true, env: codexEnvironment(env), maxBuffer, signal }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: stdout ?? "", stderr: stderr ?? "" });
    });
  });
}

/** Whether Codex is installed and signed in. Only Codex's own one-line answer is returned, never any credential. */
export async function codexStatus(command: CodexCommand | undefined, env: NodeJS.ProcessEnv = process.env): Promise<CodexStatus> {
  if (!command) return { found: false, signedIn: null };
  const result = await output(command.file, [...command.args, "login", "status"], env, 15_000);
  const line = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).find(Boolean) ?? "";
  return { found: true, signedIn: result.ok && /logged in/i.test(line) ? line.slice(0, 200) : null };
}

/**
 * The models the owner's plan offers, asked of their own Codex (`model/list`), for the picker in Settings. This only
 * reads Codex's catalog; it starts no turn and uses none of the plan.
 */
export async function listCodexModels(command: CodexCommand, env: NodeJS.ProcessEnv = process.env): Promise<ModelOption[]> {
  const child = spawn(command.file, [...command.args, "app-server", "--listen", "stdio://"], {
    env: codexEnvironment(env), windowsHide: true, signal: AbortSignal.timeout(20_000),
  });
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
  let next = 0;
  const send = (frame: object) => child.stdin.write(`${JSON.stringify(frame)}\n`);
  const request = async (method: string, params: object): Promise<unknown> => {
    const id = ++next;
    send({ id, method, params });
    for (;;) {
      const line = await lines.next();
      if (line.done) throw new Error("Codex closed before listing its models.");
      let frame: { id?: unknown; method?: string; error?: { message?: string }; result?: unknown };
      try {
        frame = JSON.parse(line.value) as typeof frame;
      } catch {
        continue;
      }
      if (frame.method) {
        if (frame.id !== undefined) send({ id: frame.id, error: { code: -32601, message: "Unavailable while listing models." } });
      } else if (frame.id === id) {
        if (frame.error) throw new Error(frame.error.message ?? "Codex could not list its models.");
        return frame.result;
      }
    }
  };
  try {
    await request("initialize", { clientInfo: { name: "opendual", title: null, version: "0.0.1" }, capabilities: null });
    send({ method: "initialized" });
    const models: ModelOption[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const result = await request("model/list", { includeHidden: false, cursor }) as {
        data?: Array<{ model?: unknown; displayName?: unknown; hidden?: unknown; isDefault?: unknown }>; nextCursor?: string | null;
      } | undefined;
      for (const model of result?.data ?? []) {
        if (typeof model.model !== "string" || model.hidden === true) continue;
        models.push({ id: model.model, name: typeof model.displayName === "string" ? model.displayName : model.model, isDefault: model.isDefault === true });
      }
      cursor = result?.nextCursor ?? null;
      if (!cursor) break;
    }
    return models;
  } finally {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  }
}

/**
 * Codex's own model list without its script runner, helper agents and file editor, which its models bring along
 * whatever the settings say. Without them a model calls OpenDual's tools directly. Reads Codex's local list only.
 */
async function bareModels(command: CodexCommand, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<string> {
  const listed = await output(command.file, [...command.args, "debug", "models"], env, 15_000, 16 * 1024 * 1024, signal);
  signal.throwIfAborted();
  if (!listed.ok) throw new Error("Codex did not list its models. Try again, and update Codex if this keeps happening.");
  try {
    const { models } = JSON.parse(listed.stdout) as { models: object[] };
    return JSON.stringify({ models: models.map((model) => ({
      ...model, tool_mode: null, multi_agent_version: null, multi_agent_reasoning_effort: null, experimental_supported_tools: [],
      apply_patch_tool_type: null, supports_search_tool: false, shell_type: "disabled",
    })) });
  } catch {
    throw new ProviderError("This version of Codex can't be used here. Update Codex, then try again.", false);
  }
}

/** The owner's Codex as the process the core Codex provider talks to. `close` removes the folder it was pointed at. */
export function codexEngine(find: () => Promise<CodexCommand | undefined>, env: NodeJS.ProcessEnv): CodexEngine & { close(): void } {
  const scratch = mkdtempSync(join(tmpdir(), "opendual-codex-"));
  return {
    scratch,
    close() {
      try {
        rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
      } catch { /* Codex may still hold it for a moment; it is an empty folder and a model list in the system's temp */ }
    },
    async start(signal) {
      const command = await find();
      if (!command) throw new ProviderError("Codex was not found. Install the Codex app, sign in with ChatGPT, then try again.", false);
      const file = join(scratch, `${randomUUID()}.json`);
      writeFileSync(file, await bareModels(command, env, signal));
      // A megabyte for each process, so it goes when the process does. `close` removes what could not go yet.
      signal.addEventListener("abort", () => rm(file, { force: true }, () => {}), { once: true });
      return startCodex(command, ["-c", `model_catalog_json=${JSON.stringify(file)}`], env, signal);
    },
  };
}

function startCodex(command: CodexCommand, args: string[], env: NodeJS.ProcessEnv, signal: AbortSignal): EngineProcess {
  const child = spawn(command.file, [...command.args, ...args, "app-server", "--listen", "stdio://"], {
    env: codexEnvironment(env), windowsHide: true, signal,
  });
  let failure: Error | undefined;
  let stderr = "";
  child.on("error", (error) => { failure ??= error; });
  child.on("exit", () => { failure ??= new Error(stderr.trim().split(/\r?\n/).at(-1) || "Codex disconnected."); });
  child.stdin.on("error", () => {});
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4_000); });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  signal.addEventListener("abort", () => {
    lines.close();
    child.stdout.destroy();
    child.stderr.destroy();
  }, { once: true });
  return {
    lines: lines[Symbol.asyncIterator](),
    write: (line) => { child.stdin.write(line); },
    error: () => failure,
    stderr: () => stderr,
  };
}
