// Web search through the owner's model: who is offered it, what leaves the chat, and what it counts toward.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { call, say, scriptedProvider, type ScriptedTurn } from "@opendual/core/providers/scripted";
import { SearchFailed, type SearchRequest, type SearchResult } from "@opendual/core/types";
import { hostClient } from "../../../packages/host-client/src/index.ts";
import { conversationSchema, counterpartProfileSchema, DEFAULT_COUNTERPART_ID, runsSchema, settingsSchema } from "@opendual/protocol";
import { afterEach, expect, it } from "vitest";
import { readToken } from "../src/config.ts";
import { startHost } from "../src/host.ts";
import { migrations } from "../src/migrations.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function directory() {
  const dir = await mkdtemp(join(tmpdir(), "opendual-search-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

const found: SearchResult = {
  text: "Ada won.", inputTokens: 300, outputTokens: 40,
  sources: [{ url: "https://a.example/", title: "Final\nresult" }, { url: "https://a.example/", title: "Final result" }, { url: "javascript:alert(1)" }],
};

async function fixture(script: ScriptedTurn[], search: ((request: SearchRequest) => Promise<SearchResult>) | undefined) {
  const dataDir = await directory();
  const provider = Object.assign(scriptedProvider(script), search && { search });
  const host = await startHost({ dataDir, port: 0, provider });
  cleanup.push(() => host.close());
  const client = hostClient(Number(new URL(host.url).port), readToken(dataDir));
  const presence = { kind: "desktop", name: "Test", can: ["text", "owner"] } as const;
  const chats: string[] = [];
  /** Sends a message in a new chat and waits for `turns` more model calls. */
  const ask = async (text: string, turns: number, counterpartId?: string) => {
    const until = provider.requests.length + turns;
    const chat = await client.request("/v1/conversations", conversationSchema, { title: "Chat", ...(counterpartId && { counterpartId }) });
    chats.push(chat.id);
    await client.send({ ...presence, can: [...presence.can] }, { type: "owner.message", conversationId: chat.id, text });
    await expect.poll(() => provider.requests.length, { timeout: 5_000 }).toBe(until);
    return provider.requests.at(-1)!;
  };
  const offers = async (counterpartId?: string) => {
    const { tools } = await ask("Hi", 1, counterpartId);
    const [search, research] = ["web_search", "research_many"].map((name) => tools.some((tool) => tool.name === name));
    expect(research).toBe(search); // helpers that cannot search are no use
    return search;
  };
  return { client, chats, ask, offers, host, dataDir };
}

it("searches with only the question, gives the model the pages, and counts the tokens", async () => {
  const asked: SearchRequest[] = [];
  const app = await fixture([call({ name: "web_search", input: { query: "Who won the final?" } }), say("Ada.")], async (request) => { asked.push(request); return found; });
  const last = await app.ask("My secret is 1234. Who won?", 2);
  const result = JSON.stringify(last.messages.at(-1));
  expect(result).toContain("Sources:\\n- Final result: https://a.example/\\n\\nAda won.");
  expect(result).not.toContain("javascript:");
  expect(asked).toHaveLength(1);
  expect(asked[0]!.query).toBe("Who won the final?");
  expect(asked[0]!.system).toMatch(/Today is \d{4}-\d{2}-\d{2}\./);
  expect(JSON.stringify(asked[0])).not.toContain("1234");
  await app.host.close();
  const db = new DatabaseSync(join(app.dataDir, "host.sqlite"));
  cleanup.push(() => db.close());
  expect({ ...db.prepare("SELECT counterpart_id, kind, input_tokens, output_tokens FROM background_usage WHERE kind = 'search'").get() })
    .toEqual({ counterpart_id: DEFAULT_COUNTERPART_ID, kind: "search", input_tokens: 300, output_tokens: 40 });
});

it("counts a search that failed toward the day's limit", async () => {
  let searches = 0;
  const app = await fixture([call({ name: "web_search", input: { query: "First?" } }), say("Sorry.")], async () => {
    searches++;
    throw new SearchFailed("The model declined this search.", { inputTokens: 900_000, outputTokens: 0 });
  });
  const bot = await app.client.request("/v1/counterparts", counterpartProfileSchema, { id: randomUUID(), templateId: "custom", templateVersion: 1, name: "Web", web: true });
  await app.client.request(`/v1/counterparts/${bot.id}`, counterpartProfileSchema, { revision: bot.revision, dailyTokens: 100_000 }, "PUT");
  await app.ask("Search", 1, bot.id);
  await expect.poll(async () => (await app.client.request(`/v1/conversations/${app.chats.at(-1)}/runs`, runsSchema))[0]?.status).toBe("finished");
  expect(searches).toBe(1);
  await app.host.close();
  const store = new SqliteStore(join(app.dataDir, "host.sqlite"));
  cleanup.push(() => store.close());
  expect(store.usage(bot.id, 0).inputTokens).toBeGreaterThanOrEqual(900_000);
  expect(store.blocked(bot.id)).toBe("daily-limit");
});

it("offers search only with web access, a model that has one, and no block on web pages", async () => {
  const app = await fixture([say("a"), say("b"), say("c"), say("d")], async () => found);
  const make = (web: boolean) => app.client.request("/v1/counterparts", counterpartProfileSchema, { id: randomUUID(), templateId: "custom", templateVersion: 1, name: web ? "Web" : "Plain", ...(web && { web }) });
  const [web, plain] = [await make(true), await make(false)];
  expect(await app.offers()).toBe(true);
  expect(await app.offers(web.id)).toBe(true);
  expect(await app.offers(plain.id)).toBe(false);
  const settings = await app.client.request("/v1/settings", settingsSchema);
  await app.client.request("/v1/settings", settingsSchema, { ...settings, policy: { ...settings.policy, tools: { web_fetch: "deny" } } }, "PUT");
  expect(await app.offers(web.id)).toBe(false);

  expect(await (await fixture([say("a")], undefined)).offers()).toBe(false);
});

it("keeps earlier usage when the database learns about searches", async () => {
  const path = join(await directory(), "host.db");
  const db = new DatabaseSync(path);
  const before = migrations.findIndex((migration) => migration.includes("usage_with_search"));
  for (const migration of migrations.slice(0, before)) db.exec(migration);
  db.exec(`PRAGMA user_version = ${before}`);
  db.prepare("INSERT INTO background_usage (counterpart_id, provider, model, kind, input_tokens, output_tokens, created_at) VALUES (?, 'codex', 'm', 'summary', 5, 6, 7)").run(DEFAULT_COUNTERPART_ID);
  db.close();
  const store = new SqliteStore(path);
  cleanup.push(() => store.close());
  store.recordBackgroundUsage({ counterpartId: DEFAULT_COUNTERPART_ID, settings: { provider: "codex", model: "m" }, kind: "search", inputTokens: 10, outputTokens: 20, createdAt: 8 });
  expect(store.usage(DEFAULT_COUNTERPART_ID, 0)).toMatchObject({ inputTokens: 15, outputTokens: 26 });
});
