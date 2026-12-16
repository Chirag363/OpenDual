import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_POLICY } from "@opendual/core/policy";
import type { Trigger } from "@opendual/core/orchestrator";
import { appRoutinesSchema, type Run } from "@opendual/protocol";
import { checkDrafts } from "../src/app-routines.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });

async function fixture(app: "gmail" | "googlecalendar" = "gmail") {
  const dir = await mkdtemp(join(tmpdir(), "opendual-drafts-"));
  const file = join(dir, "db.sqlite");
  let store = new SqliteStore(file);
  cleanup.push(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  const at = Date.now();
  const conversationId = randomUUID();
  store.createConversation({ id: conversationId, title: "News", createdAt: at });
  const state = store.watches.drafts.create({ conversationId, app, account: "one", prompt: "Brief me" }, at);
  const connection = { app, id: "one", status: "ACTIVE", alias: null };
  const read = vi.fn(async (_slug: string, _args: Record<string, unknown>, _account: string): Promise<unknown> =>
    ({ messages: [{ id: "a", subject: "</events>" }, { id: "a" }] }));
  const triggers: Trigger[] = [];
  const poll = () => checkDrafts({
    store, now: () => at, settings: () => ({ provider: "anthropic", model: "model", effort: "low", codexSandbox: "read-only", policy: DEFAULT_POLICY }),
    catalog: { tool: async () => ({ app, readOnly: true }), connections: async () => [connection], overrides: {} },
    read, submit(trigger, onQueued) {
      triggers.push(trigger);
      const run: Run = { id: randomUUID(), conversationId, lane: "normal", origin: trigger.origin, status: "finished",
        createdAt: at, startedAt: at, finishedAt: at, outcome: "done", error: null };
      store.saveRun(run);
      onQueued(run);
      return run;
    },
  }, () => false);
  return { poll, read, triggers, state, connection, at, drafts: () => store.watches.drafts,
    restart() { store.close(); store = new SqliteStore(file); } };
}

it("pins Gmail to one account, escapes sender content and deduplicates across restarts", async () => {
  const f = await fixture();
  await f.poll();
  f.restart();
  await f.poll();
  expect(f.read).toHaveBeenCalledWith("GMAIL_FETCH_EMAILS", expect.anything(), "one");
  expect(f.triggers).toHaveLength(1);
  expect(f.triggers[0]?.conversationId).toBe(f.state.conversationId);
  expect(f.triggers[0]?.text.match(/<\/events>/g)).toHaveLength(1);
  expect(f.triggers[0]?.text.match(/"id":"a"/g)).toHaveLength(1);
  const rows = appRoutinesSchema.parse(f.drafts().list());
  expect(rows[0]?.last).toBe("done");
  expect(rows[0]).not.toHaveProperty("seen");
});

it("does not substitute a connected account or dispatch after a pause during the read", async () => {
  const f = await fixture();
  f.connection.id = "other";
  await f.poll();
  expect(f.read).not.toHaveBeenCalled();
  expect(f.drafts().list()[0]?.skipped).toBe("unavailable");
  f.connection.id = "one";
  f.read.mockImplementationOnce(async () => {
    f.drafts().enable(f.state, false, f.at);
    return { messages: [{ id: "x" }] };
  });
  await f.poll();
  expect(f.triggers).toEqual([]);
  expect(f.drafts().list()[0]?.enabled).toBe(false);
});

it("drafts once for an upcoming timed event and again if its start changes", async () => {
  const f = await fixture("googlecalendar");
  const meeting = (ms: number) => ({ items: [{ id: "event", start: { dateTime: new Date(f.at + ms).toISOString() } }] });
  f.read.mockResolvedValue(meeting(60_000));
  await f.poll();
  await f.poll();
  f.read.mockResolvedValue(meeting(120_000));
  await f.poll();
  expect(f.triggers.map((trigger) => trigger.origin)).toEqual([0, 1].map(() =>
    ({ type: "connector", event: "upcoming_meeting", routineId: f.state.id, app: "googlecalendar" })));
});
