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
  it("lists only supported chat and responses models", async () => {
    vi.stubGlobal("fetch", async () => Response.json(catalog));
    expect(await modelsFor("openai-compatible", root)).toEqual([{ id: "chat-test" }, { id: "gpt-test" }]);
  });
});
