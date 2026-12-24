import { describe, expect, it, vi, afterEach } from "vitest";
import { DEFAULT_POLICY } from "@opendual/core/policy";
import { providerFor, modelsFor } from "../src/host.ts";
import { settingsSchema } from "@opendual/protocol";

const root = "https://opencode.ai/inference/openai/v1";
const catalog = { data: [
  { id: "gpt-test", recommended_api: "responses" },
  { id: "chat-test", recommended_api: "chat-completions" },
  { id: "claude-test", recommended_api: "messages" },
] };
afterEach(() => vi.unstubAllGlobals());

describe("OpenCode Console", () => {
  it.each([["gpt-test", "responses"], ["chat-test", "chat/completions"]])("routes %s to %s using the Console key", async (model, endpoint) => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/models")) return Response.json(catalog);
      const event = endpoint === "responses"
        ? 'data: {"type":"response.completed","response":{"id":"r","status":"completed","usage":{"input_tokens":1,"output_tokens":1}}}\n\n'
        : 'data: {"id":"r","choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
      return new Response(event, { headers: { "content-type": "text/event-stream" } });
    });
    const settings = settingsSchema.parse({ provider: "openai-compatible", baseUrl: root, model, effort: "high", policy: DEFAULT_POLICY });
    const provider = providerFor(settings, { OPENDUAL_OPENAI_KEYS: JSON.stringify({ "https://opencode.ai": "key-for-opencode" }) });
    await provider.turn({ system: "test", messages: [{ role: "user", content: "hello" }], tools: [], maxTokens: 20, signal: AbortSignal.timeout(1000) });
    expect(calls[1]?.url).toBe(`${root}/${endpoint}`);
    expect((calls[1]!.init!.headers as Record<string, string>).authorization).toBe("Bearer key-for-opencode");
    expect(calls[0]?.init?.headers).toBeUndefined();
  });
  it("runs a Go model at the plan's address, naming OpenDual and the conversation, and returns its reasoning", async () => {
    const go = "https://opencode.ai/inference/go/openai/v1";
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/models")) return Response.json({ data: [{ id: "kimi-test", recommended_api: "chat-completions", api: { "chat-completions": { compatibility: { reasoning_field: "reasoning_content" } } } }] });
      return new Response('data: {"id":"r","choices":[{"delta":{"reasoning_content":"think"}}]}\n\n'
        + 'data: {"id":"r","choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"look","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
    });
    const settings = settingsSchema.parse({ provider: "openai-compatible", baseUrl: `${go}/`, model: "kimi-test", effort: "high", policy: DEFAULT_POLICY });
    const provider = providerFor(settings, { OPENDUAL_OPENAI_KEYS: JSON.stringify({ "https://opencode.ai": "k" }) }, "1.2.3");
    const ask = { system: "", tools: [], maxTokens: 20, signal: AbortSignal.timeout(1000) };
    const first = await provider.turn({ ...ask, session: "chat-1", messages: [{ role: "user", content: "hello" }] });
    expect(JSON.stringify(first.content)).not.toContain("think");
    await provider.turn({ ...ask, session: "chat-1", messages: [
      { role: "assistant", content: "from before a restart" }, { role: "user", content: "hello" },
      { role: "assistant", content: first.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "ok" }] },
    ] });
    await provider.turn({ ...ask, messages: [{ role: "user", content: "hello" }] });
    const headers = calls.slice(1).map(({ init }) => init.headers as Record<string, string>);
    expect(calls.map(({ url }) => url)).toEqual([`${go}/models`, `${go}/chat/completions`, `${go}/chat/completions`, `${go}/chat/completions`]);
    expect(headers[0]).toMatchObject({ "user-agent": "OpenDual/1.2.3", "x-opencode-session": "chat-1", authorization: "Bearer k" });
    expect(headers[2]!["x-opencode-session"]).toMatch(/^[0-9a-f-]{36}$/); // a call outside any chat is a conversation of its own
    const sent = (JSON.parse(String(calls[2]!.init.body)) as { messages: { role: string; reasoning_content?: string }[] }).messages;
    expect(sent.map((message) => message.reasoning_content)).toEqual([" ", undefined, "think", undefined]);
  });
  it("lists only supported chat and responses models", async () => {
    vi.stubGlobal("fetch", async () => Response.json(catalog));
    expect(await modelsFor("openai-compatible", root)).toEqual([{ id: "chat-test" }, { id: "gpt-test" }]);
  });
});
