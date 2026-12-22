// The Claude provider against a local fake API: no network, no key, real SDK errors.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, expect, it } from "vitest";
import { anthropicProvider } from "../src/providers/anthropic.ts";
import { ProviderError, type CompactionBlock, type TurnRequest } from "../src/types.ts";

let server: Server | undefined;
afterEach(() => server?.close());

async function providerAnswering(status: number) {
  server = createServer((_, res) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "nope" } }));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return anthropicProvider({ client: new Anthropic({ apiKey: "test", baseURL: `http://127.0.0.1:${port}`, maxRetries: 0 }) });
}

const request: TurnRequest = { system: "", messages: [{ role: "user", content: "hi" }], tools: [], maxTokens: 100, signal: new AbortController().signal };

it("marks a 400 as not transient", async () => {
  const error = await (await providerAnswering(400)).turn(request).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ProviderError);
  expect((error as ProviderError).transient).toBe(false);
});

it("leaves a 503 transient", async () => {
  const error = await (await providerAnswering(503)).turn(request).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Anthropic.APIError);
  expect(error).not.toBeInstanceOf(ProviderError);
});

it("requests native compaction, sends the signed block back with the same beta, and falls back to its summary if refused", async () => {
  const block: CompactionBlock = { type: "compaction", content: "Summary", encrypted_content: "opaque", signature: "signed" };
  const requests: { beta: string | null; body: unknown }[] = [];
  const client = new Anthropic({
    apiKey: "test", maxRetries: 0,
    fetch: async (input, init) => {
      const sent = new Request(input, init);
      requests.push({ beta: sent.headers.get("anthropic-beta"), body: await sent.json() });
      if (requests.length === 1) return Response.json({ content: [block], stop_reason: "compaction", usage: { input_tokens: 90, output_tokens: 12 } });
      return Response.json({ type: "error", error: { type: "invalid_request_error", message: "test turn" } }, { status: 400 });
    },
  });
  const provider = anthropicProvider({ client });
  const result = await provider.compact!(request);
  expect(result).toEqual({ block, outputTokens: 12 });
  const history = [{ role: "assistant" as const, content: [result!.block] }, ...request.messages];
  await expect(provider.turn({ ...request, messages: history })).rejects.toThrow("test turn");
  expect(requests).toMatchObject([
    { beta: expect.stringContaining("compact-2026-09-04"), body: { compaction: { type: "summarize" }, messages: request.messages } },
    { beta: expect.stringContaining("compact-2026-09-04"), body: { messages: history } },
    // Refused once: the same turn again, with the block's summary as a host note and without the compaction beta.
    { body: { messages: [{ role: "user", content: expect.stringContaining("<summary>\nSummary\n</summary>") }, ...request.messages] } },
  ]);
  expect(requests[2]!.beta).not.toContain("compact-2026-09-04");
});

it("searches the web, takes up a paused search, and keeps the pages the answer cites", async () => {
  const usage = { input_tokens: 10, output_tokens: 5 };
  const found = { type: "web_search_tool_result", tool_use_id: "s", content: [{ type: "web_search_result", url: "https://a.example/", title: "A", encrypted_content: "x", page_age: null }] };
  const cited = { type: "text", text: "Ada won.", citations: [{ type: "web_search_result_location", url: "https://a.example/", title: "A", encrypted_index: "i", cited_text: "Ada" }] };
  const using = { type: "server_tool_use", id: "s", name: "web_search", input: { query: "who won" } };
  const ask = { system: "Search.", query: "Who won?", signal: new AbortController().signal };
  const answering = (...answers: { content: { type: string }[]; stop_reason: string }[]) => {
    const bodies: { messages: unknown[]; tools: unknown[] }[] = [];
    const client = new Anthropic({ apiKey: "test", maxRetries: 0, fetch: async (input, init) => {
      bodies.push(await new Request(input, init).json() as typeof bodies[number]);
      const { content, stop_reason } = answers.shift()!;
      const events = [
        { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage } },
        ...content.flatMap((content_block, index) => [{ type: "content_block_start", index, content_block }, { type: "content_block_stop", index }]),
        { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } }, { type: "message_stop" },
      ];
      return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    } });
    return { bodies, search: () => anthropicProvider({ client }).search!(ask) };
  };

  const paused = answering({ content: [{ type: "text", text: "Let me look." } as { type: string }, using], stop_reason: "pause_turn" }, { content: [found, cited], stop_reason: "end_turn" });
  expect(await paused.search()).toEqual({ text: "Ada won.", sources: [{ url: "https://a.example/", title: "A" }], inputTokens: 20, outputTokens: 10 });
  expect(paused.bodies[0]!.tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 3 }]);
  expect(paused.bodies[1]!.messages).toHaveLength(2);

  await expect(answering({ content: [cited], stop_reason: "end_turn" }).search()).rejects.toThrow("did not search");
  await expect(answering({ content: [], stop_reason: "refusal" }).search()).rejects.toMatchObject({ message: "The model declined this search.", inputTokens: 10, outputTokens: 5 });
  const limited = { ...found, content: { type: "web_search_tool_result_error", error_code: "too_many_requests" } };
  await expect(answering({ content: [using, limited, cited], stop_reason: "end_turn" }).search()).rejects.toThrow("too_many_requests");
  await expect(answering({ content: [], stop_reason: "refusal" }).search()).rejects.toThrow("declined");
});
