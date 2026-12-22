// The owner's ChatGPT plan as a model, through their own Codex program and its sign-in, which OpenDual never sees.
// Codex is only the model here: each call is a throwaway Codex thread that gets OpenDual's instructions, the
// conversation and OpenDual's tools. When the model asks for a tool the call comes back to OpenDual's own loop, with
// its approvals and limits. Codex's own tools, apps, MCP servers and file access are off, except web search in a call
// that OpenDual makes for nothing else.
// This file speaks Codex's app-server protocol; the host starts the process and hands it over as an EngineProcess.
import { ProviderError, type Provider, type TurnRequest } from "../types.ts";
import { ResponsesBuilder, responsesInput, type ReasoningItem, type ResponsesItem } from "./openai.ts";

/** A running Codex process, as the host gives it: JSON lines out, JSON lines in. */
export interface EngineProcess {
  /** Standard output, one line at a time. Ends when the process exits or its signal aborts. */
  readonly lines: AsyncIterator<string>;
  write(line: string): void;
  /** Why the process failed to start or is gone, if it is. */
  error(): Error | undefined;
  /** The end of standard error, for an error message. */
  stderr(): string;
}

export interface CodexEngine {
  /**
   * Starts Codex's app server with its script runner and helper agents taken out of its model list, or throws a
   * ProviderError that says what the owner should do. Aborting the signal kills it.
   */
  start(signal: AbortSignal): Promise<EngineProcess>;
  /** An empty folder to name as the working folder. Codex gets no access to it. */
  scratch: string;
}

/** How long a Codex process waits for the next call. Starting one takes about half a second. */
const IDLE_MS = 60_000;

/** Codex's own abilities, all off. A name this Codex does not know is ignored by it. */
const OFF: Record<string, unknown> = {
  ...Object.fromEntries([
    "apps", "plugins", "hooks", "shell_tool", "unified_exec", "shell_snapshot", "view_image", "image_generation", "multi_agent", "multi_agent_v2",
    "goals", "memories", "tool_suggest", "skill_mcp_dependency_install", "browser_use", "browser_use_external", "in_app_browser", "computer_use",
    "sleep_tool", "workspace_dependencies", "code_mode_host",
  ].map((name) => [`features.${name}`, false])),
  // `notify` is the owner's own program, which Codex would start after each answer with the chat in its arguments.
  notify: [], developer_instructions: "", web_search: "disabled", project_doc_max_bytes: 0, "skills.include_instructions": false, include_permissions_instructions: false,
  include_apps_instructions: false, include_environment_context: false, include_collaboration_mode_instructions: false,
};
/** Work Codex does itself. None of it should ever start; if it does, OpenDual's approvals are being passed by. */
const OWN_WORK = new Set(["commandExecution", "fileChange", "mcpToolCall", "webSearch", "collabAgentToolCall", "imageGeneration"]);
/**
 * How long Codex may keep reconnecting before a call fails. With no network it would try for good, ever more slowly.
 * ponytail: checked when Codex reports a retry, so offline takes about 30 seconds; use a timer if that is too slow.
 */
const RECONNECT_MS = 15_000;

/** Codex keeps names that start with mcp__ for itself. A server name has no _, so the stand-in matches no other tool. */
const toCodex = (name: string) => name.replace(/^mcp__/, "mcp_-");
const fromCodex = (name: string) => name.replace(/^mcp_-/, "mcp__");

interface Usage { inputTokens?: number; outputTokens?: number }
interface Frame {
  id?: number | string;
  method?: string;
  params?: {
    threadId?: string; turnId?: string; itemId?: string; callId?: string; delta?: string; responseId?: string; usage?: Usage | null;
    error?: { message?: string }; willRetry?: boolean;
    item?: ResponsesItem & { role?: string; namespace?: string | null; results?: unknown[] | null };
    turn?: { id: string; status: string; error?: { message?: string; codexErrorInfo?: unknown } | null };
  };
  error?: { message?: string };
  result?: { thread?: { id?: string }; turn?: { id?: string }; config?: { mcp_servers?: Record<string, unknown> | null }; account?: object | null };
}

const notConnected = () => new ProviderError("OpenDual is not signed in to ChatGPT. Connect it in Settings, Model.", false);

class Connection {
  private nextId = 0;
  private readonly process: EngineProcess;
  private readonly controller: AbortController;
  idle: ReturnType<typeof setTimeout> | undefined;

  constructor(process: EngineProcess, controller: AbortController) {
    this.process = process;
    this.controller = controller;
  }

  static async open(engine: CodexEngine, controller: AbortController): Promise<Connection> {
    const connection = new Connection(await engine.start(controller.signal), controller);
    await connection.request("initialize", { clientInfo: { name: "opendual", title: null, version: "0.0.1" }, capabilities: { experimentalApi: true } });
    connection.send({ method: "initialized" });
    // Without a sign-in Codex would retry for a quarter of a minute. A check that fails says nothing, so the call goes on.
    const account = await connection.request("account/read", {}).catch(() => undefined);
    if (account?.account === null) throw notConnected();
    return connection;
  }

  /** Signed in before the owner changed accounts, so it is not used again. */
  retired = false;

  get dead(): boolean {
    return this.process.error() !== undefined;
  }

  close(): void {
    clearTimeout(this.idle);
    this.controller.abort();
  }

  send(frame: object): void {
    const problem = this.process.error();
    if (problem) throw problem;
    this.process.write(`${JSON.stringify(frame)}\n`);
  }

  /** Sends a request whose answer does not matter. */
  tell(method: string, params: object): void {
    this.send({ id: ++this.nextId, method, params });
  }

  async read(): Promise<Frame> {
    for (;;) {
      const next = await this.process.lines.next();
      if (next.done) throw this.process.error() ?? new Error(this.process.stderr().trim().split(/\r?\n/).at(-1) || "Codex disconnected.");
      let frame: Frame | null;
      try {
        frame = JSON.parse(next.value) as Frame | null;
      } catch {
        continue;
      }
      if (!frame || typeof frame !== "object") continue;
      // A tool call is all Codex may ask for. Anything else (an approval, a question) is refused.
      if (frame.method && frame.id !== undefined && frame.method !== "item/tool/call") {
        this.send({ id: frame.id, error: { code: -32601, message: "Not available in OpenDual." } });
        continue;
      }
      return frame;
    }
  }

  async request(method: string, params: object): Promise<Frame["result"]> {
    const id = ++this.nextId;
    this.send({ id, method, params });
    for (;;) {
      const frame = await this.read();
      if (frame.method || frame.id !== id) continue;
      if (frame.error) throw new ProviderError(`Codex refused the request: ${frame.error.message ?? "unknown error"}`, false);
      return frame.result;
    }
  }
}

/** Core messages as the raw items Codex adds to a thread, including attached images as input_image items. */
function items(request: TurnRequest, reasoning: ReadonlyMap<string, ReasoningItem[]>): unknown[] {
  return (responsesInput(request.messages, reasoning) as Array<{ type?: string; name?: string; role?: string; content?: string | unknown[] }>).map((item) => item.type
    ? item.name ? { ...item, name: toCodex(item.name) } : item
    : {
        type: "message",
        role: item.role,
        content: Array.isArray(item.content)
          ? item.content
          : [{ type: item.role === "assistant" ? "output_text" : "input_text", text: item.content }],
      });
}

/** Only a server or network failure opens the breaker. A refused sign-in, plan limit or request says nothing about Codex being down. */
function turnError(error: { message?: string; codexErrorInfo?: unknown } | null | undefined): Error {
  const message = error?.message ?? "Codex did not finish the answer.";
  if (!error?.codexErrorInfo) return new Error(message);
  const info = JSON.stringify(error.codexErrorInfo);
  if (/"httpStatusCode":401\b/.test(info)) return notConnected();
  const down = /serverOverloaded|internalServerError|rateLimitExceeded|httpConnectionFailed|responseStream|responseTooManyFailedAttempts/i.test(info)
    && !/"httpStatusCode":40[0134]\b/.test(info);
  return down ? new Error(message) : new ProviderError(message, false);
}

/** The owner's Codex, shared by every model chosen from it. A process is kept for a minute and used for one call at a time. */
export function codexModels(engine: CodexEngine) {
  const free: Connection[] = [];
  const open = new Set<Connection>();
  let closed = false;
  /** Raised by each new sign-in. */
  let signIns = 0;

  function drop(connection: Connection): void {
    open.delete(connection);
    const index = free.indexOf(connection);
    if (index >= 0) free.splice(index, 1);
    connection.close();
  }

  async function call(options: { model: string; effort: string }, reasoning: Map<string, ReasoningItem[]>, request: TurnRequest, search = false): Promise<ResponsesBuilder> {
    request.signal.throwIfAborted();
    if (closed) throw new Error("OpenDual is closing.");
    let connection = free.pop();
    while (connection?.dead) {
      drop(connection);
      connection = free.pop();
    }
    clearTimeout(connection?.idle);
    const controller = new AbortController();
    const abort = () => (connection ? connection.close() : controller.abort());
    request.signal.addEventListener("abort", abort, { once: true });
    let usable = false;
    const started = signIns;
    try {
      connection ??= await Connection.open(engine, controller);
      if (started !== signIns) connection.retired = true; // it may have read the old sign-in as it started
      open.add(connection);
      request.signal.throwIfAborted();
      const answered = await answer(connection, options, reasoning, request, search);
      usable = true;
      return answered;
    } catch (error) {
      request.signal.throwIfAborted();
      throw error;
    } finally {
      request.signal.removeEventListener("abort", abort);
      if (!connection) controller.abort();
      else if (!usable || closed || connection.retired) drop(connection);
      else {
        const kept = connection;
        kept.idle = setTimeout(() => drop(kept), IDLE_MS);
        free.push(kept);
      }
    }
  }

  async function answer(connection: Connection, { model, effort }: { model: string; effort: string }, reasoning: Map<string, ReasoningItem[]>, request: TurnRequest, search: boolean): Promise<ResponsesBuilder> {
    // Read on every call, since Codex picks up a server the owner adds while it runs.
    const own = (await connection.request("config/read", {}))?.config?.mcp_servers ?? {};
    // ponytail: request.maxTokens is not sent, since Codex takes no such limit. The loop still counts what each answer used.
    const thread = await connection.request("thread/start", {
      cwd: engine.scratch, ephemeral: true, experimentalRawEvents: true, approvalPolicy: "never", sandbox: "read-only",
      // No environment means no files and no commands, whatever else is on.
      environments: [],
      ...(model !== "default" && { model }),
      baseInstructions: request.system || "Answer the user.",
      dynamicTools: request.tools.map((tool) => ({ type: "function", name: toCodex(tool.name), description: tool.description ?? "", inputSchema: tool.input_schema })),
      config: { ...OFF, ...(search && { web_search: "live" }), mcp_servers: Object.fromEntries(Object.keys(own).map((name) => [name, { enabled: false }])) },
    });
    const threadId = thread?.thread?.id;
    if (!threadId) throw new Error("Codex did not start.");
    await connection.request("thread/inject_items", { threadId, items: items(request, reasoning) });
    const turnId = (await connection.request("turn/start", { threadId, input: [], effort, approvalPolicy: "never", environments: [] }))?.turn?.id;
    if (!turnId) throw new Error("Codex did not start.");

    const asked = new Set<string | undefined>();
    const builder = new ResponsesBuilder(model);
    const usage = { input_tokens: 0, output_tokens: 0 };
    let id = "";
    let speaking: string | undefined;
    let lost: number | undefined;
    for (;;) {
      const { method, params } = await connection.read();
      if (!params || params.threadId !== threadId || (params.turnId ?? params.turn?.id) !== turnId) continue;
      const { item } = params;
      if (method === "error" && params.willRetry) {
        const now = Date.now();
        lost ??= now;
        if (now - lost >= RECONNECT_MS) throw new Error(`Codex could not reach ChatGPT: ${params.error?.message ?? "no connection"}`);
      } else if (method?.startsWith("item/") || method === "rawResponseItem/completed") {
        lost = undefined;
      }
      if (method === "item/agentMessage/delta" && params.delta) {
        // Shown live only: the message keeps the finished text, which has no half answer from before a reconnect.
        request.onText?.((speaking && speaking !== params.itemId ? "\n" : "") + params.delta);
        speaking = params.itemId;
      } else if (method === "item/tool/call" && !asked.has(params.callId)) {
        // A call the model did not make directly comes from a script Codex runs itself, which would hide it from OpenDual.
        throw new ProviderError("This version of Codex can't be used here. Update OpenDual and Codex, then try again.", false);
      } else if (method === "item/started" && item && OWN_WORK.has(item.type) && !(search && item.type === "webSearch")) {
        throw new ProviderError("Codex tried to use a tool of its own, so the answer was stopped.", false);
      } else if (search && method === "item/completed" && item?.type === "webSearch") {
        // Codex reports a search that failed with no results at all; one that found nothing has an empty list.
        if (Array.isArray(params.item?.results)) builder.add({ type: "response.output_item.done", item: { type: "web_search_call" } });
      } else if (method === "rawResponseItem/completed" && item) {
        // Every call goes to OpenDual's loop, also one for a tool it never offered: the loop refuses it and counts the step.
        // Left to Codex, it would ask the model again and again inside this one call.
        // The search tool is Codex's own `web` tool or OpenAI's, depending on the model. Codex runs it and goes on.
        if (search && item.type === "function_call") {
          if (params.item?.namespace !== "web") throw new ProviderError("Codex tried to use a tool of its own, so the answer was stopped.", false);
        } else if (item.type === "function_call") {
          asked.add(item.call_id);
          builder.add({ type: "response.output_item.done", item: { ...item, name: fromCodex(item.name ?? "") } });
        } else if (search && item.type === "web_search_call") {
          builder.add({ type: "response.output_item.done", item });
        } else if (item.type.endsWith("_call")) {
          throw new ProviderError("Codex tried to use a tool of its own, so the answer was stopped.", false);
        } else if (item.type === "reasoning" || (item.type === "message" && item.role === "assistant")) {
          builder.add({ type: "response.output_item.done", item });
        }
      } else if (method === "rawResponse/completed") {
        id = params.responseId ?? id;
        usage.input_tokens += params.usage?.inputTokens ?? 0;
        usage.output_tokens += params.usage?.outputTokens ?? 0;
        // Codex now waits for the tools. OpenDual runs them, and the next call starts over with their results.
        if (asked.size) {
          connection.tell("turn/interrupt", { threadId, turnId });
          break;
        }
      } else if (method === "turn/completed") {
        if (params.turn?.status !== "completed") throw turnError(params.turn?.error);
        break;
      }
    }
    connection.tell("thread/unsubscribe", { threadId });
    builder.add({ type: "response.completed", response: { id, usage } });
    for (const [callId, kept] of builder.reasoningByCall()) reasoning.set(callId, kept);
    // ponytail: the newest 1,000 calls' reasoning, as in the OpenAI provider.
    for (const key of reasoning.keys()) if (reasoning.size > 1_000) reasoning.delete(key);
    return builder;
  }

  return {
    provider(options: { model: string; effort: string }): Provider {
      const reasoning = new Map<string, ReasoningItem[]>();
      return {
        id: `codex:${options.model}`,
        turn: async (request) => (await call(options, reasoning, request)).message(),
        // Codex's own web search, on for this one call, which gets none of the conversation and no tools.
        search: async ({ system, query, signal }) => (await call({ ...options, effort: "low" }, new Map(), {
          system, messages: [{ role: "user", content: query }], tools: [], maxTokens: 8_000, signal,
        }, true)).searchResult(),
      };
    },
    /** After a new sign-in: the next call starts a process that uses it. Calls under way finish first. */
    renew(): void {
      signIns++;
      for (const connection of open) connection.retired = true;
      while (free.length) drop(free[0]!);
    },
    close(): void {
      closed = true;
      for (const connection of open) drop(connection);
    },
  };
}
