// Who gets the browser, and the routes behind the Computer tab. No browser starts here.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { call, say, scriptedProvider, type ScriptedTurn } from "@opendual/core/providers/scripted";
import { approvalsSchema, browserStateSchema, conversationSchema, counterpartProfileSchema, DEFAULT_COUNTERPART_ID } from "@opendual/protocol";
import { afterEach, expect, it } from "vitest";
import { hostClient } from "../../../packages/host-client/src/index.ts";
import { readToken } from "../src/config.ts";
import { startHost, type HostOptions } from "../src/host.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

async function fixture(script: ScriptedTurn[], options: Partial<HostOptions> = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-browser-access-"));
  cleanup.push(() => rm(dataDir, { recursive: true, force: true, maxRetries: 3 }));
  const provider = scriptedProvider(script);
  const host = await startHost({ dataDir, port: 0, provider, browser: { path: join(dataDir, "no-such-browser") }, ...options });
  cleanup.push(() => host.close());
  const client = hostClient(Number(new URL(host.url).port), readToken(dataDir));
  const chats: string[] = [];
  const ask = async (counterpartId: string = DEFAULT_COUNTERPART_ID) => {
    const until = provider.requests.length + 1;
    const chat = await client.request("/v1/conversations", conversationSchema, { title: "Chat", counterpartId });
    chats.push(chat.id);
    await client.send({ kind: "desktop", name: "Test", can: ["text", "owner"] }, { type: "owner.message", conversationId: chat.id, text: "Hi" });
    await expect.poll(() => provider.requests.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(until);
    return provider.requests[until - 1]!;
  };
  const offered = async (id?: string) => (await ask(id)).tools.some(({ name }) => name.startsWith("browser_"));
  const set = async (id: string, computer: string) => {
    const { revision } = await client.request(`/v1/counterparts/${id}`, counterpartProfileSchema);
    return client.request(`/v1/counterparts/${id}`, counterpartProfileSchema, { revision, computer }, "PUT");
  };
  return { client, chats, ask, offered, set };
}

it("is on for the main Dual and off for another bot until the owner turns it on", async () => {
  const app = await fixture(Array.from({ length: 5 }, () => say("Hi.")));
  const bot = await app.client.request("/v1/counterparts", counterpartProfileSchema, { id: randomUUID(), name: "Dev", templateId: "custom", templateVersion: 1 });
  expect(await app.offered()).toBe(true);
  expect(await app.offered(bot.id)).toBe(false);
  await app.set(bot.id, "auto");
  expect(await app.offered(bot.id)).toBe(true);
  await app.set(DEFAULT_COUNTERPART_ID, "off");
  expect(await app.offered()).toBe(false);
  await expect(app.client.request(`/v1/browser/${DEFAULT_COUNTERPART_ID}`, browserStateSchema, { type: "take" }, "POST")).rejects.toThrow("Turn the browser on first");
});

it("is not offered without a browser, or in a run on stand-in apps", async () => {
  const without = await fixture([say("Hi.")], { browser: false });
  expect(await without.offered()).toBe(false);
  expect(await without.client.request(`/v1/browser/${DEFAULT_COUNTERPART_ID}`, browserStateSchema)).toMatchObject({ available: false, open: false });
  expect(await (await fixture([say("Hi.")], { allowRealApps: false })).offered()).toBe(false);
});

it("asks the owner before a button that commits them, whatever the settings", async () => {
  const input = { ref: "e1", button: "Pay", site: "shop.example", summary: "Pays 20 dollars" };
  const app = await fixture([call({ name: "browser_confirm", input }), say("Not done.")]);
  await app.ask();
  const approvals = () => app.client.request(`/v1/conversations/${app.chats.at(-1)}/approvals`, approvalsSchema);
  await expect.poll(async () => (await approvals()).length, { timeout: 4_000 }).toBe(1);
  expect((await approvals())[0]).toMatchObject({ tool: "browser_confirm", status: "pending", input });
});

it("refuses keys, addresses and sites it does not understand", async () => {
  const app = await fixture([]);
  const path = `/v1/browser/${DEFAULT_COUNTERPART_ID}`;
  for (const body of [{ type: "input", events: [{ kind: "down", x: -1, y: 0 }] }, { type: "input", events: [{ kind: "key", key: "Control+Control+Control+Control+a" }] }, { type: "signOut", site: "../x" }, { type: "run" }]) {
    await expect(app.client.request(path, browserStateSchema, body, "POST"), JSON.stringify(body)).rejects.toThrow();
  }
  await expect(app.client.request(path, browserStateSchema, { type: "reload" }, "POST")).rejects.toThrow("Take control first");
});
