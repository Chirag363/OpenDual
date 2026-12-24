import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { conversationSchema, counterpartProfileSchema, DEFAULT_COUNTERPART_ID, runSchema, type Conversation, type Settings } from "@opendual/protocol";
import { nativeSettings } from "../src/counterpart-run.ts";
import { counterpartTemplates } from "../src/counterpart-templates.ts";
import { counterpartMigration } from "../src/counterpart-migration.ts";
import { migrations } from "../src/migrations.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

test("a chat on another provider leaves the default provider's fast model behind", () => {
  const store = new SqliteStore(":memory:");
  try {
    const profile = store.getCounterpart(DEFAULT_COUNTERPART_ID)!;
    const settings = { provider: "anthropic", model: "big", fastModel: "small" } as Settings;
    const chat = (provider: "anthropic" | "codex") =>
      ({ id: "c", title: "", createdAt: 1, model: { kind: "configured", provider, modelId: "own" } }) as Conversation;
    expect(nativeSettings(profile, settings, chat("anthropic")).fastModel).toBe("small");
    expect(nativeSettings(profile, settings, chat("codex"))).toMatchObject({ provider: "codex", model: "own", fastModel: undefined });
    // Two services with the same protocol: the chat's own address wins, and only the main one has a fast model.
    const router = { provider: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", model: "big", fastModel: "small" } as Settings;
    const at = (baseUrl?: string) => ({ ...chat("anthropic"), model: { kind: "configured", provider: "openai-compatible", modelId: "own", baseUrl } }) as Conversation;
    expect(nativeSettings(profile, router, at("https://api.deepseek.com/v1"))).toMatchObject({ baseUrl: "https://api.deepseek.com/v1", fastModel: undefined });
    expect(nativeSettings(profile, router, at())).toMatchObject({ baseUrl: router.baseUrl, fastModel: "small" });
    expect(nativeSettings(profile, { ...router, baseUrl: undefined }, at("https://api.openai.com/v1")).fastModel).toBe("small");
  } finally {
    store.close();
  }
});

test("a fresh host has one default profile and accepts legacy conversation input", () => {
  const store = new SqliteStore(":memory:");
  try {
    const profile = store.getCounterpart(DEFAULT_COUNTERPART_ID);
    expect(profile).toMatchObject({ name: "Personal Dual", templateId: "personal", templateVersion: 1 });
    expect(counterpartProfileSchema.safeParse({ ...profile, grants: ["*"] }).success).toBe(false);
    expect(counterpartTemplates.map(({ id }) => id).slice(0, 4)).toEqual(["personal", "senior-developer", "researcher", "custom"]);
    expect(store.listConversations()).toEqual([]);
    const chat = conversationSchema.parse({ id: randomUUID(), title: "Legacy", createdAt: 1 });
    const created = store.createConversation(chat);
    expect(created).toEqual({ ...chat, counterpartId: DEFAULT_COUNTERPART_ID });
    expect(store.listConversations()).toEqual([created]);
    expect(() => store.createConversation({ ...chat, id: randomUUID(), counterpartId: randomUUID() }))
      .toThrow(/FOREIGN KEY/);
  } finally {
    store.close();
  }
});

test("upgrade and reopen preserve chat history under one Personal Dual", () => {
  const directory = mkdtempSync(join(tmpdir(), "opendual-upgrade-"));
  const path = join(directory, "host.db");
  const chat = { id: randomUUID(), title: "Original", createdAt: 12 };
  const runId = randomUUID();
  try {
    const db = new DatabaseSync(path);
    try {
      const version = migrations.indexOf(counterpartMigration);
      for (const migration of migrations.slice(0, version)) db.exec(migration);
      db.exec(`PRAGMA user_version = ${version}`);
      db.prepare("INSERT INTO conversations (id, body) VALUES (?, ?)").run(chat.id, JSON.stringify(chat));
      db.prepare("INSERT INTO codex_threads VALUES (?, ?)").run(chat.id, "original-thread");
      db.prepare("INSERT INTO settings (id, body) VALUES (1, ?)").run(JSON.stringify({ provider: "codex", model: "default", codexSandbox: "workspace-write" }));
      db.prepare("INSERT INTO runs (id, conversation_id, status, lane, body) VALUES (?, ?, 'finished', 'normal', '{}')")
        .run(runId, chat.id);
      db.prepare("INSERT INTO messages (run_id, role, created_at, body) VALUES (?, 'user', 13, ?)")
        .run(runId, JSON.stringify({ role: "user", content: "Hello" }));
    } finally {
      db.close();
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const store = new SqliteStore(path);
      try {
        expect(store.listConversations()).toEqual([{ ...chat, counterpartId: DEFAULT_COUNTERPART_ID }]);
        expect(store.listMessages(chat.id)[0]?.message.content).toBe("Hello");
        // Codex is only a model now, so the file access it once had is gone and the settings still load.
        expect(store.getSettings()).toEqual({ provider: "codex", model: "default" });
      } finally {
        store.close();
      }
    }
    const upgraded = new DatabaseSync(path);
    try {
      expect(upgraded.prepare("SELECT id FROM counterparts").all()).toEqual([{ id: DEFAULT_COUNTERPART_ID }]);
      expect(upgraded.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("usage counts a counterpart's own messages and tokens within the window", () => {
  const store = new SqliteStore(":memory:");
  try {
    const other = { ...store.getCounterpart(DEFAULT_COUNTERPART_ID)!, id: randomUUID(), name: "Other" };
    store.createCounterpart(other);
    const add = (counterpartId: string, createdAt: number, origin: object, tokens: number) => {
      const chat = store.createConversation({ id: randomUUID(), title: "Chat", createdAt, counterpartId });
      const run = runSchema.parse({
        id: randomUUID(), conversationId: chat.id, lane: "normal", origin, status: "finished",
        createdAt, startedAt: createdAt, finishedAt: createdAt, outcome: "done", error: null,
      });
      store.saveRun(run);
      for (const step of [1, 2]) {
        store.appendEvent({ runId: run.id, conversationId: chat.id, at: createdAt, data: { type: "harness.event", event: {
          runId: run.id, at: createdAt, type: "model.response", step, stopReason: null, inputTokens: tokens, outputTokens: 1,
        } } });
      }
      store.appendEvent({ runId: run.id, conversationId: chat.id, at: createdAt, data: { type: "text.delta", delta: "hi" } });
    };
    expect(store.usage(DEFAULT_COUNTERPART_ID, 0)).toEqual({ messages: 0, inputTokens: 0, outputTokens: 0 });
    add(DEFAULT_COUNTERPART_ID, 100, { type: "message" }, 10);
    add(DEFAULT_COUNTERPART_ID, 100, { type: "schedule", kind: "cron" }, 5);
    add(DEFAULT_COUNTERPART_ID, 1, { type: "message" }, 1000);
    add(other.id, 100, { type: "message" }, 7);
    expect(store.usage(DEFAULT_COUNTERPART_ID, 50)).toEqual({ messages: 1, inputTokens: 30, outputTokens: 4 });
    expect(store.usage(other.id, 50)).toEqual({ messages: 1, inputTokens: 14, outputTokens: 2 });
    // A task that began before the window still counts for what it uses inside it.
    const chat = store.createConversation({ id: randomUUID(), title: "Long", createdAt: 1, counterpartId: other.id });
    const long = runSchema.parse({ id: randomUUID(), conversationId: chat.id, lane: "normal", origin: { type: "message" }, status: "running",
      createdAt: 1, startedAt: 1, finishedAt: null, outcome: null, error: null });
    store.saveRun(long);
    for (const at of [1, 60]) store.appendEvent({ runId: long.id, conversationId: chat.id, at, data: { type: "harness.event", event: {
      runId: long.id, at, type: "model.response", step: 1, stopReason: null, inputTokens: 100, outputTokens: 0 } } });
    expect(store.usage(other.id, 50)).toEqual({ messages: 1, inputTokens: 114, outputTokens: 2 });
  } finally {
    store.close();
  }
});

test("the Inbox lists finished work by when it finished, not when it started", () => {
  const store = new SqliteStore(":memory:");
  try {
    const chat = store.createConversation({ id: randomUUID(), title: "Chat", createdAt: 1 });
    const run = (createdAt: number, finishedAt: number) => ({
      id: randomUUID(), conversationId: chat.id, lane: "normal", origin: { type: "message" }, status: "finished",
      createdAt, startedAt: createdAt, finishedAt, outcome: "done", error: null,
    } as const);
    const long = run(1, 50), short = run(2, 10);
    store.saveRun(long);
    store.saveRun(short);
    expect(store.recentRuns(10).map(({ run: item }) => item.id)).toEqual([long.id, short.id]);
    expect(store.recentRuns(1)).toHaveLength(1);
  } finally {
    store.close();
  }
});
