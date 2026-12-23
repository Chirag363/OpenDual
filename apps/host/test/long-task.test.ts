// One long task through the real host: hundreds of steps, a restart partway, and a follow-up afterwards.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { historyChars } from "@opendual/core/attachments";
import { DEFAULT_POLICY } from "@opendual/core/policy";
import { defineTool } from "@opendual/core/tools";
import type { Message, MessageParam, Provider, TurnRequest } from "@opendual/core/types";
import { conversationSchema, runSchema } from "@opendual/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { readToken } from "../src/config.ts";
import { startHost, type OpenDualHost } from "../src/host.ts";
import { HISTORY_CHARS } from "../src/memory.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

const STEPS = 300;
/** The host goes down while this step is running. */
const CUT_OFF_AT = 150;
const blocksOf = (message: MessageParam) => Array.isArray(message.content) ? message.content : [];

/** Every tool call must be answered in the very next message, and nothing else answered: what the real API demands. */
function assertValid(messages: readonly MessageParam[]) {
  expect(messages.at(-1)?.role).toBe("user");
  messages.forEach((message, index) => {
    const asked = message.role === "assistant" ? blocksOf(message).flatMap((block) => block.type === "tool_use" ? [block.id] : []) : [];
    const next = messages[index + 1];
    const answered = next?.role === "user" ? blocksOf(next).flatMap((block) => block.type === "tool_result" ? [block.tool_use_id] : []) : [];
    expect(answered).toEqual(asked);
  });
}

it("finishes a 300-step task across a restart without repeating a step or outgrowing the model", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-long-"));
  cleanup.push(() => rm(dataDir, { recursive: true, force: true, maxRetries: 3 }));
  const ran: number[] = [];
  const requests: TurnRequest[] = [];
  let summaries = 0;
  const tool = defineTool({
    name: "read_page", description: "Read one page", actionClass: "read", input: z.object({ page: z.number() }),
    run: ({ page }) => {
      ran.push(page);
      if (page === CUT_OFF_AT && ran.filter((other) => other === page).length === 1) return new Promise<string>(() => {});
      return `Page ${page}. ${"x".repeat(5_000)}`;
    },
  });
  let ids = 0;
  const reply = (content: unknown[], stop: string): Message => ({
    id: `m${++ids}`, type: "message", role: "assistant", model: "fake", content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 1_000, output_tokens: 50 },
  }) as unknown as Message;
  // Works out the next page only from what it is sent, as a model does: lost history would make it repeat or skip pages.
  const provider: Provider = {
    id: "fake",
    async turn(request) {
      const text = JSON.stringify(request.messages);
      const pages = [...text.matchAll(/Page (\d+)\./g)].map((match) => Number(match[1]));
      const last = Math.max(0, ...pages);
      if (request.system.startsWith("Summarize the supplied conversation")) {
        summaries += 1;
        expect(request.system).toContain("so it is never done twice");
        return reply([{ type: "text", text: `Read so far, up to Page ${last}. Next is the one after.` }], "end_turn");
      }
      if (!request.tools.length) return reply([{ type: "text", text: "None" }], "end_turn");
      requests.push({ ...request, messages: [...request.messages] });
      assertValid(request.messages);
      if (text.includes("What did you read?") || last >= STEPS) return reply([{ type: "text", text: `Finished at ${last}.` }], "end_turn");
      return reply([
        { type: "thinking", thinking: "", signature: `after ${last}` },
        { type: "tool_use", id: `call_${last + 1}_${ids}`, name: "read_page", input: { page: last + 1 } },
      ], "tool_use");
    },
  };
  const boot = async () => {
    const host: OpenDualHost = await startHost({
      dataDir, port: 0, provider, tools: [tool], initialSettings: { model: "test-model", effort: "low", policy: DEFAULT_POLICY },
    });
    cleanup.push(() => host.close());
    const headers = { Authorization: `Bearer ${readToken(dataDir)}`, "Content-Type": "application/json" };
    const ask = async <T>(path: string, schema: z.ZodType<T>, body?: object) => schema.parse(await (await fetch(host.url + path, {
      headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    })).json());
    const send = (conversationId: string, text: string) => ask("/v1/presence/events", runSchema,
      { presence: { kind: "desktop", name: "Test", can: ["text", "owner"] }, event: { type: "owner.message", conversationId, text } });
    const finished = (id: string) => vi.waitFor(async () => {
      const run = await ask(`/v1/runs/${id}`, runSchema);
      expect(run.status).toBe("finished");
      return run;
    }, { timeout: 40_000, interval: 50 });
    return { host, ask, send, finished };
  };

  const first = await boot();
  const chat = await first.ask("/v1/conversations", conversationSchema, { title: "Long" });
  const run = await first.send(chat.id, "Read every page and tell me when you finish.");
  await vi.waitFor(() => expect(ran.at(-1)).toBe(CUT_OFF_AT), { timeout: 20_000, interval: 5 });
  await first.host.close();
  const before = requests.length;

  const second = await boot();
  expect(await second.finished(run.id)).toMatchObject({ outcome: "done", resumes: 1 });
  expect(requests.length).toBeGreaterThan(before);

  // Every page was read, in order. Only the call the restart cut off ran a second time.
  expect([...new Set(ran)]).toEqual(Array.from({ length: STEPS }, (_, index) => index + 1));
  expect(ran).toHaveLength(STEPS + 1);
  expect(summaries).toBeGreaterThan(3);
  for (const request of requests) {
    expect(historyChars(request.messages)).toBeLessThan(HISTORY_CHARS + 20_000);
    expect(JSON.stringify(request.messages)).toContain("Read every page and tell me when you finish.");
  }
  // Reasoning is sent back only while the prompt and conversation before it are unchanged.
  const resumed = requests[before]!.messages;
  expect(resumed.flatMap(blocksOf).some((block) => block.type === "thinking")).toBe(false);

  // The next request starts from the task's summary instead of its hundreds of steps.
  const next = await second.send(chat.id, "What did you read?");
  expect(await second.finished(next.id)).toMatchObject({ outcome: "done" });
  const follow = requests.at(-1)!.messages;
  expect(historyChars(follow)).toBeLessThan(HISTORY_CHARS + 20_000);
  expect(JSON.stringify(follow)).toContain(`Finished at ${STEPS}.`);

  // The full record of the work is still there for the owner.
  await second.host.close();
  const store = new SqliteStore(join(dataDir, "host.sqlite"));
  try {
    expect(store.listMessages(chat.id).filter(({ runId }) => runId === run.id).length).toBeGreaterThan(STEPS * 2);
  } finally {
    store.close();
  }
}, 60_000);
