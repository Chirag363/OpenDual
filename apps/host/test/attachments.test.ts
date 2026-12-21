// Attachments on the host: they reach the model, they come back in the transcript, and nothing that must not see a
// file's contents or an image's data ever does.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { messageContent } from "@opendual/core/attachments";
import { say, scriptedProvider } from "@opendual/core/providers/scripted";
import type { MessageParam, TurnRequest } from "@opendual/core/types";
import { conversationSchema, DEFAULT_COUNTERPART_ID, evalCaseSchema, messagesSchema, runSchema } from "@opendual/protocol";
import { afterEach, expect, it } from "vitest";
import type { ZodType } from "zod";
import { fixtureFromRun } from "../evals/redact.ts";
import { readToken } from "../src/config.ts";
import { startHost, type HostOptions, type OpenDualHost } from "../src/host.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

const FILE_BODY = "SECRET FILE BODY";
const IMAGE_DATA = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const attachments = [
  { kind: "text", name: "notes.txt", mediaType: "text/plain", text: FILE_BODY },
  { kind: "image", name: "photo.png", mediaType: "image/png", data: IMAGE_DATA },
] as const;

const presence = { kind: "desktop", name: "Test", can: ["text", "owner"] } as const;

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function fixture(options: Omit<HostOptions, "port" | "dataDir">) {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-attachments-"));
  const host: OpenDualHost = await startHost({ ...options, dataDir, port: 0 });
  cleanup.push(async () => {
    await host.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const auth = { Authorization: `Bearer ${readToken(dataDir)}` };
  async function raw(path: string, method = "GET", body?: object): Promise<Response> {
    return fetch(host.url + path, {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000),
      headers: body ? { ...auth, "Content-Type": "application/json" } : auth,
    });
  }
  async function json<T>(path: string, schema: ZodType<T>, method = "GET", body?: object): Promise<T> {
    const response = await raw(path, method, body);
    const data: unknown = await response.json();
    expect(response.ok, JSON.stringify(data)).toBe(true);
    return schema.parse(data);
  }
  const send = (conversationId: string, event: object) => raw("/v1/presence/events", "POST", { presence, event: { type: "owner.message", conversationId, ...event } });
  return { host, dataDir, raw, json, send };
}

it("sends attachments to the model and returns them in the transcript", async () => {
  const provider = scriptedProvider([say("Seen.")]);
  const app = await fixture({ provider, allowRealApps: false });
  const chat = await app.json("/v1/conversations", conversationSchema, "POST", { title: "Attachments" });
  const run = runSchema.parse(await (await app.send(chat.id, { text: "What is this?", attachments })).json());
  await expect.poll(async () => (await app.json(`/v1/runs/${run.id}`, runSchema)).status).toBe("finished");

  const sent = provider.requests[0]!.messages.at(-1)!.content as unknown as Array<Record<string, unknown>>;
  expect(sent).toEqual([
    { type: "text", text: "What is this?" },
    { type: "text", text: `Attached file notes.txt (text/plain):\n\n${FILE_BODY}` },
    { type: "text", text: "Attached image photo.png (image/png)." },
    { type: "image", source: { type: "base64", media_type: "image/png", data: IMAGE_DATA } },
  ]);

  const messages = await app.json(`/v1/conversations/${chat.id}/messages`, messagesSchema);
  expect(messages[0]).toMatchObject({ role: "user", text: "What is this?", attachments });
  expect(messages[1]).toMatchObject({ role: "assistant", text: "Seen." });
  expect(messages[1]).not.toHaveProperty("attachments");
}, 20_000);

it("keeps a file's contents and an image's data out of learning and summaries", async () => {
  const background: string[] = [];
  const answered = scriptedProvider([say("[]"), say("A summary of the chat.")]);
  const app = await fixture({
    provider: scriptedProvider([say("Seen.")]), allowRealApps: false,
    backgroundProvider: () => ({
      id: "background",
      turn(request: TurnRequest) {
        background.push(JSON.stringify(request.messages));
        return answered.turn(request);
      },
    }),
  });
  const chat = await app.json("/v1/conversations", conversationSchema, "POST", { title: "Attachments" });
  const run = runSchema.parse(await (await app.send(chat.id, { text: "I prefer short answers.", attachments })).json());
  await expect.poll(async () => (await app.json(`/v1/runs/${run.id}`, runSchema)).status).toBe("finished");
  // The learner reads the finished run; opening a new chat summarizes this one.
  await expect.poll(() => background.length).toBeGreaterThanOrEqual(1);
  await app.json("/v1/conversations", conversationSchema, "POST", { title: "Another chat" });
  await expect.poll(() => background.length).toBeGreaterThanOrEqual(2);

  expect(background[0]).toContain("I prefer short answers.");
  // What the learner was given names nothing and quotes nothing.
  expect(background[0]).not.toContain("notes.txt");
  for (const seen of background) {
    expect(seen).not.toContain(FILE_BODY);
    expect(seen).not.toContain(IMAGE_DATA);
  }
  expect(background.at(-1)).toContain("[attached file: notes.txt]");
}, 20_000);

it("never lets an attachment into an eval case", async () => {
  const app = await fixture({ provider: scriptedProvider([say("Seen.")]), allowRealApps: false });
  const chat = await app.json("/v1/conversations", conversationSchema, "POST", { title: "Attachments" });
  const run = runSchema.parse(await (await app.send(chat.id, { text: "What is this?", attachments })).json());
  await expect.poll(async () => (await app.json(`/v1/runs/${run.id}`, runSchema)).status).toBe("finished");
  const saved = await app.json(`/v1/runs/${run.id}/eval-case`, evalCaseSchema, "POST", {});
  const scenario = await readFile(join(app.dataDir, "evals", "scenarios", `${saved.id}.json`), "utf8");
  expect(scenario).toContain("What is this?");
  expect(scenario).not.toContain(FILE_BODY);
  expect(scenario).not.toContain(IMAGE_DATA);

  // A run that starts with nothing but an attachment has no owner text to build a case from.
  const only = await fixture({ provider: scriptedProvider([say("Seen.")]), allowRealApps: false });
  const other = await only.json("/v1/conversations", conversationSchema, "POST", { title: "Only a file" });
  const fileOnly = runSchema.parse(await (await only.send(other.id, { text: "", attachments: [attachments[0]] })).json());
  await expect.poll(async () => (await only.json(`/v1/runs/${fileOnly.id}`, runSchema)).status).toBe("finished");
  expect((await only.raw(`/v1/runs/${fileOnly.id}/eval-case`, "POST", {})).status).toBe(409);

  const messages: MessageParam[] = [{ role: "user", content: [{ type: "text", text: "Attached image photo.png (image/png)." },
    { type: "image", source: { type: "base64", media_type: "image/png", data: IMAGE_DATA } }] }];
  expect(() => fixtureFromRun(messages, { id: "x", about: "y", timeZone: "UTC", redact: (text) => text }))
    .toThrow("This run starts with an attachment, so it cannot become an eval case.");
}, 40_000);

it("searches what the owner typed, never what they attached", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-attachments-search-"));
  const store = new SqliteStore(join(dataDir, "host.sqlite"));
  cleanup.push(async () => {
    store.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const conversationId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  store.createConversation({ id: conversationId, title: "Search", createdAt: 1, counterpartId: DEFAULT_COUNTERPART_ID } as never);
  store.saveRun({ id: runId, conversationId, status: "finished", lane: "normal", origin: { type: "message" }, createdAt: 1, startedAt: 1, finishedAt: 2, outcome: "done", error: null } as never);
  store.appendMessage(runId, 1, { role: "user", content: messageContent("findable typed words", attachments) });
  store.appendMessage(runId, 2, { role: "assistant", content: "Seen." });

  expect(store.chats.search(DEFAULT_COUNTERPART_ID, "findable")).toHaveLength(1);
  expect(store.chats.search(DEFAULT_COUNTERPART_ID, "SECRET")).toHaveLength(0);
  expect(store.chats.search(DEFAULT_COUNTERPART_ID, "notes")).toHaveLength(0);
  expect(store.chats.search(DEFAULT_COUNTERPART_ID, "photo")).toHaveLength(0);
});

it("refuses more attachments than a message may carry, and a body over the presence limit", async () => {
  const app = await fixture({ provider: scriptedProvider([]), allowRealApps: false });
  const chat = await app.json("/v1/conversations", conversationSchema, "POST", { title: "Attachments" });
  const many = Array.from({ length: 5 }, (_, index) => ({ kind: "text", name: `file-${index}.txt`, mediaType: "text/plain", text: "x" }));
  expect((await app.send(chat.id, { text: "hi", attachments: many })).status).toBe(400);
  expect((await app.send(chat.id, { text: "" })).status).toBe(400);
  const huge = await fetch(`${app.host.url}/v1/presence/events`, {
    method: "POST", headers: { Authorization: `Bearer ${readToken(app.dataDir)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ presence, event: { type: "owner.message", conversationId: chat.id, text: "x".repeat(1_300_000) } }),
  });
  expect(huge.status).toBe(413);
}, 20_000);
