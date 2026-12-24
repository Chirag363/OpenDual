// Research in parallel: one helper for each thing, no more than a few at once, and only sources that were really read.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_POLICY } from "@opendual/core/policy";
import { call, say, scriptedProvider } from "@opendual/core/providers/scripted";
import { defineTool } from "@opendual/core/tools";
import { ProviderError, type Provider } from "@opendual/core/types";
import { DEFAULT_COUNTERPART_ID, settingsSchema, type Run } from "@opendual/protocol";
import { afterEach, expect, it } from "vitest";
import { z } from "zod";
import { readAnswer, researchTool } from "../src/research.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

async function fixture(answer: (thing: string) => string, policy: object = DEFAULT_POLICY) {
  const dir = await mkdtemp(join(tmpdir(), "opendual-research-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const store = new SqliteStore(join(dir, "host.sqlite"));
  cleanup.push(() => store.close());
  const conversationId = randomUUID();
  store.createConversation({ id: conversationId, title: "Chat", createdAt: 0, counterpartId: DEFAULT_COUNTERPART_ID });
  store.getRun = () => ({ id: "asked", conversationId, origin: { type: "message" } }) as Run;
  const count = { now: 0, most: 0 };
  const seen: string[] = [];
  const provider: Provider = {
    id: "test",
    turn: async (request) => {
      count.most = Math.max(count.most, ++count.now);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      count.now--;
      const { thing } = JSON.parse(String(request.messages[0]!.content)) as { thing: string };
      seen.push(JSON.stringify(request.messages));
      return scriptedProvider([request.messages.length === 1 ? call({ name: "web_search", input: { query: thing } }) : say(answer(thing))]).turn(request);
    },
  };
  const search = defineTool({ name: "web_search", description: "", actionClass: "external", input: z.object({ query: z.string() }), run: ({ query }) => `Sources:\n- https://${query.toLowerCase()}.example/about` });
  const tool = researchTool({ store, provider: () => provider, tools: [search], redact: (text) => text, now: () => 1_000, settings: () => settingsSchema.parse({ model: "m", effort: "low", policy }) });
  const research = (things: string[], facts = ["City", "Size"]) => tool.run(tool.input.parse({ about: "Where is this company and how big is it?", things, facts }), { signal: new AbortController().signal, runId: "asked" });
  return { research, store, count, seen };
}

it("asks about each thing side by side, and makes one table with the pages that were read", async () => {
  const names = ["Ada", "Bob", "Cyd", "Dee", "Eve", "Fay"];
  const app = await fixture((thing) => thing === "Dee" ? "Sorry, no idea." : JSON.stringify({ facts: { city: `Pune | ${thing}\nIndia`, Size: thing === "Bob" ? null : 40 }, sources: [`https://${thing.toLowerCase()}.example/about`, "https://made-up.example/"] }));
  const text = String(await app.research([...names, "Ada"]));
  expect(text).toContain("1 of 6 could not be finished.");
  expect(text).toContain("|  | City | Size | Sources |\n| --- | --- | --- | --- |\n| Ada | Pune / Ada India | 40 | [1](https://ada.example/about) |\n| Bob | Pune / Bob India | Not found |");
  expect(text).toContain("| Dee | Not finished | Not finished |  |");
  expect(text).not.toContain("made-up");
  expect(app.count.most).toBeGreaterThan(1);
  expect(app.count.most).toBeLessThanOrEqual(4);
  expect(app.seen.some((messages) => messages.includes("Ada") && messages.includes("Bob"))).toBe(false); // each helper sees one thing
  expect(app.store.usage(DEFAULT_COUNTERPART_ID, 0).outputTokens).toBeGreaterThan(0);
});

it("says why when nothing was found, and leaves lookups the owner wants to be asked about alone", async () => {
  await expect((await fixture(() => { throw new ProviderError("The plan is used up.", false); })).research(["Ada", "Bob"])).rejects.toThrow("Nothing could be found. The plan is used up.");
  const asking = await fixture(() => "{}", { ...DEFAULT_POLICY, tools: { web_search: "ask", research_many: "allow" } });
  await expect(asking.research(["Ada", "Bob"])).rejects.toThrow("wants to be asked");
  const off = await fixture(() => "{}", { ...DEFAULT_POLICY, tools: { web_search: "deny" } });
  await expect(off.research(["Ada", "Bob"])).rejects.toThrow("turned off");
  expect([...asking.seen, ...off.seen]).toEqual([]);
});

it("reads an answer with a code fence around it, and refuses anything else", () => {
  const pages = [{ role: "user" as const, content: "https://a.example/x" }];
  expect(readAnswer('```json\n{"facts":{"City ":"Pune"},"sources":["https://a.example/x","javascript:alert(1)"]}\n```', pages)).toEqual({ facts: new Map([["city", "Pune"]]), sources: ["https://a.example/x"] });
  for (const bad of ["", "Pune", '{"facts":"Pune"}']) expect(readAnswer(bad, pages)).toBeUndefined();
});
