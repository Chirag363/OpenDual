// Codex as a model: what a call sends, what comes back, and what Codex is never allowed to do itself.
import { expect, it, vi } from "vitest";
import { messageContent } from "../src/attachments.ts";
import { codexModels, type CodexEngine, type EngineProcess } from "../src/providers/codex.ts";
import type { MessageParam, ToolSpec, TurnRequest } from "../src/types.ts";

interface Frame { id?: number | string; method?: string; params?: Record<string, unknown>; error?: object }
type Script = (emit: (method: string, params: object, id?: number) => void, turn: number) => void;

/** Codex's app server in memory. `script` plays out each turn. */
function fakeCodex(script: Script) {
  const processes: { sent: Frame[]; die: () => void; signal: AbortSignal }[] = [];
  const engine: CodexEngine = {
    scratch: "/empty",
    start: vi.fn<CodexEngine["start"]>(async (signal) => {
      const queue: string[] = [];
      const sent: Frame[] = [];
      let wake: (() => void) | undefined;
      let failure: Error | undefined;
      let turns = 0;
      let threads = 0;
      const push = (frame: object) => { queue.push(JSON.stringify(frame)); wake?.(); };
      const die = () => { failure = new Error("Codex disconnected."); wake?.(); };
      signal.addEventListener("abort", die, { once: true });
      processes.push({ sent, die, signal });
      const process: EngineProcess = {
        lines: { async next() {
          while (!queue.length && !failure) await new Promise<void>((resolve) => { wake = resolve; });
          return queue.length ? { value: queue.shift()!, done: false as const } : { value: undefined, done: true as const };
        } },
        write(line) {
          const frame = JSON.parse(line) as Frame;
          sent.push(frame);
          if (frame.method === "thread/start") threads++;
          const results: Record<string, object> = {
            initialize: {}, "account/read": { account: { type: "chatgpt" } }, "config/read": { config: { mcp_servers: { "my.server": { command: "x" } } } },
            "thread/start": { thread: { id: `t${threads}` } }, "thread/inject_items": {}, "turn/start": { turn: { id: "u" } },
          };
          if (frame.method && results[frame.method]) push({ id: frame.id, result: results[frame.method] });
          if (frame.method === "turn/start") script((method, params, id) => push({ method, id, params: { threadId: `t${threads}`, turnId: "u", ...params } }), ++turns);
        },
        error: () => failure,
        stderr: () => "",
      };
      return process;
    }),
  };
  return { engine, processes, sent: (method: string) => processes.flatMap((item) => item.sent).filter((frame) => frame.method === method) };
}

const tools = [{ name: "lookup", description: "Looks up", input_schema: { type: "object", properties: { q: { type: "string" } } } }] as ToolSpec[];
const request = (change: Partial<TurnRequest> = {}): TurnRequest =>
  ({ system: "Be brief.", messages: [{ role: "user", content: "Hi" }], tools, maxTokens: 100, signal: new AbortController().signal, ...change });
const call = (id: string) => ({ type: "function_call", id: `fc_${id}`, call_id: id, name: "lookup", arguments: `{"q":"${id}"}` });
const say: Script = (emit) => {
  emit("item/agentMessage/delta", { itemId: "m", delta: "Hel" });
  emit("item/agentMessage/delta", { itemId: "m", delta: "lo" });
  emit("rawResponseItem/completed", { item: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Hello" }] } });
  emit("rawResponse/completed", { responseId: "r", usage: { inputTokens: 7, outputTokens: 2 } });
  emit("turn/completed", { turnId: undefined, turn: { id: "u", status: "completed" } });
};
const failing = (error: object): Script => (emit) => emit("turn/completed", { turnId: undefined, turn: { id: "u", status: "failed", error } });

it("sends OpenDual's instructions, history and tools to a bare Codex, and streams the answer", async () => {
  const fake = fakeCodex(say);
  const codex = codexModels(fake.engine);
  const shown: string[] = [];
  const messages = [
    { role: "user", content: "Hi" },
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "lookup", input: { q: "a" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "found" }] },
  ] as MessageParam[];
  const message = await codex.provider({ model: "default", effort: "low" }).turn(request({ messages, onText: (delta) => shown.push(delta) }));
  expect(message).toMatchObject({ content: [{ type: "text", text: "Hello" }], stop_reason: "end_turn", usage: { input_tokens: 7, output_tokens: 2 } });
  expect(shown).toEqual(["Hel", "lo"]);

  const start = fake.sent("thread/start")[0]!.params!;
  expect(start).toMatchObject({
    ephemeral: true, environments: [], sandbox: "read-only", cwd: "/empty", baseInstructions: "Be brief.",
    dynamicTools: [{ type: "function", name: "lookup", inputSchema: tools[0]!.input_schema }],
  });
  expect(start).not.toHaveProperty("model");
  // The owner's own Codex servers and Codex's own abilities stay off, whatever a server is called.
  expect(start.config).toMatchObject({ mcp_servers: { "my.server": { enabled: false } }, "features.apps": false, "features.shell_tool": false, web_search: "disabled", notify: [], developer_instructions: "" });
  expect(fake.sent("thread/inject_items")[0]!.params!.items).toEqual([
    { type: "message", role: "user", content: [{ type: "input_text", text: "Hi" }] },
    { type: "function_call", call_id: "c1", name: "lookup", arguments: '{"q":"a"}' },
    { type: "function_call_output", call_id: "c1", output: "found" },
  ]);
  codex.close();
});

it("searches with Codex's own web search in a bare call, and refuses an answer that came without one", async () => {
  // As Codex 0.179 sends it: the model calls its `web` tool, Codex runs that, and the model goes on.
  const search = (results: unknown[] | null, namespace = "web"): Script => (emit) => {
    emit("rawResponseItem/completed", { item: { type: "function_call", id: "fc", call_id: "c1", namespace, name: "run", arguments: "{}" } });
    emit("rawResponse/completed", { responseId: "r0", usage: { inputTokens: 3, outputTokens: 1 } });
    emit("item/started", { item: { type: "webSearch", id: "c1", results: null } });
    emit("item/completed", { item: { type: "webSearch", id: "c1", results } });
    emit("rawResponseItem/completed", { item: { type: "function_call_output", call_id: "c1", output: "found" } });
    say(emit, 1);
  };
  const searching = fakeCodex(search([]));
  const ask = { system: "Search.", query: "Who won?", signal: new AbortController().signal };
  const codex = codexModels(searching.engine);
  const provider = codex.provider({ model: "default", effort: "high" });
  expect(await provider.search!(ask)).toEqual({ text: "Hello", sources: [], inputTokens: 10, outputTokens: 3 });
  expect(searching.sent("thread/start")[0]!.params).toMatchObject({ dynamicTools: [], environments: [], config: { web_search: "live", "features.shell_tool": false } });
  codex.close();

  const from = (script: Script) => {
    const other = codexModels(fakeCodex(script).engine);
    return other.provider({ model: "default", effort: "low" });
  };
  // Older models use OpenAI's search, which Codex passes on as it is.
  const hosted: Script = (emit) => {
    emit("item/started", { item: { type: "webSearch" } });
    emit("rawResponseItem/completed", { item: { type: "web_search_call", id: "ws" } });
    say(emit, 1);
  };
  expect((await from(hosted).search!(ask)).text).toBe("Hello");
  await expect(from(hosted).turn(request())).rejects.toThrow("a tool of its own"); // a normal answer may not search by itself
  await expect(from(say).search!(ask)).rejects.toThrow("did not search");
  await expect(from(search(null)).search!(ask)).rejects.toThrow("did not search");
  await expect(from(search([], "other")).search!(ask)).rejects.toThrow("a tool of its own");
});

it("sends attached images to Codex as input_image items", async () => {
  const fake = fakeCodex(say);
  const codex = codexModels(fake.engine);
  const content = messageContent("What is this?", [{ kind: "image", name: "photo.png", mediaType: "image/png", data: "iVBORw0KGgoAAAANSUhEUg==" }]);
  await codex.provider({ model: "default", effort: "low" }).turn(request({ messages: [{ role: "user", content }] as MessageParam[] }));
  const items = fake.sent("thread/inject_items")[0]!.params!.items as Array<{ type: string; role: string; content: Array<Record<string, string>> }>;
  expect(items).toEqual([{
    type: "message",
    role: "user",
    content: [
      { type: "input_text", text: expect.stringContaining("What is this?") },
      { type: "input_image", image_url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" },
    ],
  }]);
  expect(JSON.stringify(fake.processes[0]!.sent)).not.toContain("this model cannot see images");
  codex.close();
});

it("hands tool calls back to OpenDual, unanswered, and refuses anything else Codex asks", async () => {
  const fake = fakeCodex((emit) => {
    emit("item/commandExecution/requestApproval", {}, 90);
    for (const id of ["a", "b"]) {
      emit("rawResponseItem/completed", { item: call(id) });
      emit("item/tool/call", { callId: id, tool: "lookup" }, 91);
    }
    emit("rawResponse/completed", { responseId: "r", usage: { inputTokens: 1, outputTokens: 1 } });
  });
  const codex = codexModels(fake.engine);
  const message = await codex.provider({ model: "gpt", effort: "low" }).turn(request());
  expect(message).toMatchObject({ stop_reason: "tool_use", content: [{ id: "a", name: "lookup", input: { q: "a" } }, { id: "b" }] });
  expect(fake.sent("turn/interrupt")).toHaveLength(1);
  const answers = fake.processes[0]!.sent.filter((frame) => !frame.method);
  expect(answers).toEqual([{ id: 90, error: { code: -32601, message: "Not available in OpenDual." } }]);
  codex.close();
});

it("stops the answer when Codex starts work of its own, or calls a tool from a script", async () => {
  for (const [script, text] of [
    [(emit) => emit("item/started", { item: { type: "commandExecution", id: "x" } }), "a tool of its own"],
    [(emit) => emit("item/tool/call", { callId: "hidden", tool: "lookup" }, 5), "Update OpenDual and Codex"],
  ] as [Script, string][]) {
    const fake = fakeCodex(script);
    const codex = codexModels(fake.engine);
    await expect(codex.provider({ model: "gpt", effort: "low" }).turn(request())).rejects.toMatchObject({ transient: false, message: expect.stringContaining(text) });
    expect(fake.processes[0]!.signal.aborted).toBe(true);
    codex.close();
  }
});

it("tells the owner's own problems apart from Codex being down", async () => {
  const turn = (error: object) => codexModels(fakeCodex(failing(error)).engine).provider({ model: "gpt", effort: "low" }).turn(request());
  await expect(turn({ message: "Plan limit reached.", codexErrorInfo: "usageLimitExceeded" })).rejects.toMatchObject({ message: "Plan limit reached.", transient: false });
  for (const codexErrorInfo of ["other", "modelNotFound", { httpConnectionFailed: { httpStatusCode: 401 } }]) {
    await expect(turn({ message: "Refused.", codexErrorInfo })).rejects.toMatchObject({ transient: false });
  }
  for (const codexErrorInfo of ["serverOverloaded", { httpConnectionFailed: { httpStatusCode: 502 } }, undefined]) {
    await expect(turn({ message: "Down.", codexErrorInfo })).rejects.not.toHaveProperty("transient");
  }
});

it("keeps one process for the next call, starts another for a call at the same time, and replaces a dead one", async () => {
  const fake = fakeCodex(say);
  const codex = codexModels(fake.engine);
  const provider = codex.provider({ model: "gpt", effort: "low" });
  await provider.turn(request());
  await provider.turn(request());
  expect(fake.processes).toHaveLength(1);
  await Promise.all([provider.turn(request()), provider.turn(request())]);
  expect(fake.processes).toHaveLength(2);
  for (const process of fake.processes) process.die();
  await provider.turn(request());
  expect(fake.processes).toHaveLength(3);
  codex.close();
  expect(fake.processes.every((process) => process.signal.aborted)).toBe(true);
  await expect(provider.turn(request())).rejects.toThrow("closing");
});

it("starts a new process for the next call once the owner signs in again", async () => {
  const fake = fakeCodex(say);
  const codex = codexModels(fake.engine);
  const provider = codex.provider({ model: "gpt", effort: "low" });
  await provider.turn(request());
  codex.renew();
  expect(fake.processes[0]!.signal.aborted).toBe(true);
  await provider.turn(request({ onText: () => codex.renew() })); // under way: finishes, then is not used again
  await provider.turn(request());
  expect(fake.processes).toHaveLength(3);
  codex.close();
});

it("does not keep a process that was starting while the owner signed in again", async () => {
  const fake = fakeCodex(say);
  const codex = codexModels(fake.engine);
  const provider = codex.provider({ model: "gpt", effort: "low" });
  const first = provider.turn(request());
  codex.renew();
  await first;
  expect(fake.processes[0]!.signal.aborted).toBe(true);
  codex.close();
});

it("ends Codex when the owner stops the run", async () => {
  const fake = fakeCodex((emit) => emit("item/agentMessage/delta", { itemId: "m", delta: "Hel" }));
  const codex = codexModels(fake.engine);
  const controller = new AbortController();
  const turn = codex.provider({ model: "gpt", effort: "low" }).turn(request({ signal: controller.signal, onText: () => controller.abort() }));
  await expect(turn).rejects.toMatchObject({ name: "AbortError" });
  expect(fake.processes[0]!.signal.aborted).toBe(true);
  codex.close();
});

it("gives up when Codex is still reconnecting after a while, instead of waiting for a network", async () => {
  let now = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 4_000));
  const fake = fakeCodex((emit) => { for (let i = 0; i < 6; i++) emit("error", { willRetry: true, error: { message: "Reconnecting" } }); });
  const codex = codexModels(fake.engine);
  const error = await codex.provider({ model: "gpt", effort: "low" }).turn(request()).catch((reason: unknown) => reason);
  expect(error).toMatchObject({ message: expect.stringContaining("could not reach ChatGPT") });
  expect(error).not.toHaveProperty("transient"); // counts as down, so the breaker can open
  clock.mockRestore();
  codex.close();
});

it("keeps going when Codex reconnects and works on between two short drops", async () => {
  let now = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 20_000));
  const fake = fakeCodex((emit, turn) => {
    emit("error", { willRetry: true });
    emit("item/started", { item: { type: "reasoning", id: "x" } });
    emit("error", { willRetry: true });
    say(emit, turn);
  });
  const codex = codexModels(fake.engine);
  expect(await codex.provider({ model: "gpt", effort: "low" }).turn(request())).toMatchObject({ content: [{ text: "Hello" }] });
  clock.mockRestore();
  codex.close();
});

it("returns calls to unknown and oddly named tools, so OpenDual's loop answers and counts them", async () => {
  const fake = fakeCodex((emit) => {
    emit("rawResponseItem/completed", { item: { ...call("a"), name: "gone", namespace: "message_user" } });
    emit("rawResponseItem/completed", { item: { ...call("b"), name: "mcp_-find" } });
    emit("rawResponse/completed", { responseId: "r" });
  });
  const codex = codexModels(fake.engine);
  const messages = [{ role: "assistant", content: [{ type: "tool_use", id: "c", name: "mcp__find", input: {} }] }] as MessageParam[];
  const message = await codex.provider({ model: "gpt", effort: "low" }).turn(request({ messages, tools: [{ ...tools[0]!, name: "mcp__find" }] }));
  expect(message.content).toMatchObject([{ name: "gone" }, { name: "mcp__find" }]);
  expect(fake.sent("thread/start")[0]!.params!.dynamicTools).toMatchObject([{ name: "mcp_-find" }]);
  expect(fake.sent("thread/inject_items")[0]!.params!.items).toMatchObject([{ name: "mcp_-find" }]);
  codex.close();
});

it("ignores what an earlier, stopped turn still sends, and reads the owner's servers on every call", async () => {
  const fake = fakeCodex((emit, turn) => {
    if (turn === 1) {
      emit("rawResponseItem/completed", { item: call("a") });
      emit("rawResponse/completed", { responseId: "r" });
      return;
    }
    emit("turn/completed", { threadId: "t1", turnId: undefined, turn: { id: "u", status: "interrupted" } });
    emit("item/agentMessage/delta", { threadId: "t1", itemId: "m", delta: "old" });
    say(emit, turn);
  });
  const codex = codexModels(fake.engine);
  const provider = codex.provider({ model: "gpt", effort: "low" });
  await provider.turn(request());
  const shown: string[] = [];
  expect(await provider.turn(request({ onText: (delta) => shown.push(delta) }))).toMatchObject({ content: [{ text: "Hello" }] });
  expect(shown).toEqual(["Hel", "lo"]);
  expect(fake.processes).toHaveLength(1);
  expect(fake.sent("config/read")).toHaveLength(2);
  codex.close();
});

it("fails when Codex dies during an answer, and stops a start the owner or the host gave up on", async () => {
  const dying = fakeCodex(() => dying.processes[0]!.die());
  await expect(codexModels(dying.engine).provider({ model: "gpt", effort: "low" }).turn(request())).rejects.toThrow("disconnected");

  const signals: AbortSignal[] = [];
  const start: CodexEngine["start"] = (signal) => {
    signals.push(signal);
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true }));
  };
  const codex = codexModels({ scratch: "/empty", start });
  const controller = new AbortController();
  const turn = codex.provider({ model: "gpt", effort: "low" }).turn(request({ signal: controller.signal }));
  controller.abort();
  await expect(turn).rejects.toMatchObject({ name: "AbortError" });
  expect(signals[0]!.aborted).toBe(true);
});
