import type { RunOrigin } from "@opendual/protocol";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { chooseRunner, INTERRUPTED_NOTE, type Runner, type ScheduledKind } from "../src/orchestrator.ts";
import { call, say, scriptedProvider } from "../src/providers/scripted.ts";
import { decide, DEFAULT_POLICY, handOffPolicy } from "../src/policy.ts";
import { agentRunner } from "../src/runners/agent.ts";
import { scheduledRunner } from "../src/runners/scheduled.ts";
import { defineTool } from "../src/tools.ts";
import { done, heldRunner, settings, setup, spoken, typed } from "./orchestrator-fixture.ts";

function saving(...turns: Parameters<typeof scriptedProvider>[0]) {
  const save = vi.fn(({ text }: { text: string }) => `saved:${text}`);
  const tool = defineTool({ name: "save", description: "Save text", actionClass: "write", input: z.object({ text: z.string() }), run: save });
  const agent = agentRunner({
    provider: () => scriptedProvider(turns), memory: { history: async () => [{ role: "user", content: "Save a note." }] },
    tools: [tool], followUpTools: [],
  });
  return { save, agent };
}

it("runs one trigger at a time per conversation, conversations side by side, on the clock it is given", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner });
  const first = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "One" })!;
  const second = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Two" })!;
  app.clock.time = 2_000;
  const other = app.orchestrator.submit({ conversationId: "b", origin: typed, text: "Elsewhere" })!;
  await vi.waitFor(() => expect(held.started).toEqual([first.id, other.id]));
  expect(app.runs.get(second.id)).toMatchObject({ status: "queued" });
  expect([first.createdAt, other.createdAt]).toEqual([1_000, 2_000]);

  held.release(first.id);
  await vi.waitFor(() => expect(held.started).toEqual([first.id, other.id, second.id]));
  expect(await app.finished(first.id)).toMatchObject({ outcome: "done", finishedAt: 2_000 });
  expect(app.messages.map(({ message }) => message.content)).toEqual(["One", "Two", "Elsewhere"]);
  held.release(second.id);
  held.release(other.id);
  await app.finished(second.id);
});

it("stores what the owner attached beside the typed text, and never carries an attachment into a live turn", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner, realtime: held.runner });
  const attachments = [
    { kind: "text", name: "notes.txt", mediaType: "text/plain", text: "SECRET FILE BODY" },
    { kind: "image", name: "photo.png", mediaType: "image/png", data: "iVBORw0KGgo=" },
  ] as const;
  const typedRun = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Look at this", attachments })!;
  await vi.waitFor(() => expect(held.started).toEqual([typedRun.id]));
  expect(app.messages.at(-1)!.message.content).toEqual([
    { type: "text", text: "Look at this" },
    { type: "text", text: "Attached file notes.txt (text/plain):\n\nSECRET FILE BODY" },
    { type: "text", text: "Attached image photo.png (image/png)." },
    { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
  ]);
  // Without typed text the attachments are the whole message.
  app.orchestrator.submit({ conversationId: "c", origin: typed, text: "", attachments: attachments.slice(0, 1) });
  expect(app.messages.at(-1)!.message.content).toEqual([
    { type: "text", text: "Attached file notes.txt (text/plain):\n\nSECRET FILE BODY" },
  ]);
  held.release(typedRun.id);
  await app.finished(typedRun.id);

  const said = app.orchestrator.submit({ conversationId: "b", origin: spoken, text: "First" })!;
  await vi.waitFor(() => expect(held.started).toContain(said.id));
  app.orchestrator.submit({ conversationId: "b", origin: spoken, text: "Second", attachments });
  const latest = app.orchestrator.submit({ conversationId: "b", origin: spoken, text: "Third" })!;
  // The waiting turn's words are carried over; what it attached is not.
  expect(app.messages.filter(({ runId }) => runId === latest.id).at(-1)!.message.content).toBe("Second\nThird");
  expect(JSON.stringify(app.messages)).not.toContain("SECRET FILE BODY\nThird");
});

it("picks the runner from the run's origin", async () => {
  const normal = (origin: RunOrigin) => ({ lane: "normal" as const, origin });
  const schedule = (kind: ScheduledKind) => normal({ type: "schedule", kind });
  expect(chooseRunner(normal(typed))).toBe("agent");
  for (const kind of ["cron", "reminder", "follow_up"] as const) expect(chooseRunner(schedule(kind))).toBe("agent");

  const agent = vi.fn<Runner>(async () => done());
  const app = setup({ agent });
  const origin = { type: "schedule", kind: "reminder", routineId: "r1" } as const;
  const run = app.orchestrator.submit({ conversationId: "a", origin, text: "Stretch" })!;
  expect(run).toMatchObject({ lane: "normal", origin });
  await app.finished(run.id);
  expect(agent).toHaveBeenCalledWith(expect.objectContaining({ kind: "reminder", system: "System prompt" }));
});

it("keeps an approval open when what it should do fails, and saves what it did otherwise", async () => {
  const { save, agent } = saving(call({ name: "save", input: { text: "note" } }), say("Saved."));
  const app = setup({ agent });
  const run = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Save a note." })!;
  const pending = await vi.waitFor(() => {
    const event = app.published.find((next) => next.data.type === "approval.updated");
    if (event?.data.type !== "approval.updated") throw new Error("No approval yet.");
    return event.data.approval;
  });
  expect(() => app.orchestrator.answer(pending, "approve", () => { throw new Error("No room."); })).toThrow("No room.");
  expect(save).not.toHaveBeenCalled();
  const choice = { name: "Ivy", role: "Books" };
  expect(app.orchestrator.answer(pending, "approve", () => ({ choice }))).toMatchObject({ status: "approved", choice });
  await app.finished(run.id);
  const again = vi.fn(() => ({ choice }));
  expect(app.orchestrator.answer(pending, "approve", again)).toBeUndefined();
  expect(again).not.toHaveBeenCalled();
});

it("asks the owner through an approval and continues the run with the answer, once", async () => {
  const { save, agent } = saving(call({ name: "save", input: { text: "note" } }), say("Saved."));
  const app = setup({ agent });
  const run = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Save a note." })!;
  const pending = await vi.waitFor(() => {
    const event = app.published.find((next) => next.data.type === "approval.updated");
    if (event?.data.type !== "approval.updated") throw new Error("No approval yet.");
    return event.data.approval;
  });
  expect(pending).toMatchObject({ tool: "save", status: "pending", input: { text: "note" }, expiresAt: 1_000 + settings.policy.approvalTimeoutMs });
  expect(save).not.toHaveBeenCalled();

  expect(app.orchestrator.answer(pending, "approve")).toMatchObject({ status: "approved" });
  expect(await app.finished(run.id)).toMatchObject({ outcome: "done" });
  expect(save).toHaveBeenCalledOnce();
  expect(app.orchestrator.answer(pending, "reject")).toBeUndefined();
  const texts = app.published.flatMap((event) => event.data.type === "text.delta" ? [event.data.delta] : []);
  expect(texts.join("")).toBe("Saved.");
});

it("asks before every change in handed-off work, even where the owner allows it", async () => {
  const lenient = { ...settings, policy: { ...settings.policy, classes: { ...settings.policy.classes, write: "allow" as const } } };
  const { save, agent } = saving(call({ name: "save", input: { text: "note" } }), say("Saved."));
  const app = setup({ agent }, { settings: lenient });
  const typedRun = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Save a note." })!;
  expect(await app.finished(typedRun.id)).toMatchObject({ outcome: "done" });
  expect(app.approvals.size).toBe(0);

  const handed = app.orchestrator.submit({ conversationId: "a", origin: { type: "hand_off", runId: typedRun.id }, text: "Save a note." })!;
  await vi.waitFor(() => expect([...app.approvals.values()]).toMatchObject([{ runId: handed.id, tool: "save", status: "pending" }]));
  expect(save).toHaveBeenCalledOnce();
  app.orchestrator.stop(app.runs.get(handed.id)!);
  expect(await app.finished(handed.id)).toMatchObject({ outcome: "stopped" });
  expect(save).toHaveBeenCalledOnce();
});

it("stops asking in a chat where the owner allowed everything, until they press Stop, forbid it or a day passes", async () => {
  const { save, agent } = saving(call({ name: "save", input: { text: "note" } }), say("Saved."));
  let policy = settings.policy;
  const app = setup({ agent }, { settings: () => ({ ...settings, policy }) });
  const start = (conversationId = "a", origin: RunOrigin = typed) => app.orchestrator.submit({ conversationId, origin, text: "Save a note." })!;
  const asked = (runId: string) => vi.waitFor(() => {
    const found = [...app.approvals.values()].find((approval) => approval.runId === runId && approval.status === "pending");
    if (!found) throw new Error("No approval yet.");
    return found;
  });
  const first = start();
  const question = await asked(first.id);
  expect(question.forChat).toBe(true);
  app.orchestrator.answer(question, "approve_chat");
  await app.finished(first.id);
  await app.finished(start().id);
  expect(save).toHaveBeenCalledTimes(2);
  expect(app.approvals.size).toBe(1);
  expect(app.published.some(({ data }) => data.type === "harness.event" && data.event.type === "policy.decision" && data.event.grant === "chat")).toBe(true);

  // Another chat, an automation and work others started still ask, and only the first can be answered for its whole chat.
  for (const [chat, origin, offered] of [["b", typed, true], ["a", { type: "schedule", kind: "cron" }, undefined], ["a", { type: "connector", app: "gmail", event: "new_email" }, undefined]] as const) {
    const run = start(chat, origin as RunOrigin);
    const other = await asked(run.id);
    expect(other.forChat).toBe(offered);
    if (!offered) expect(app.orchestrator.answer(other, "approve_chat")).toBeUndefined();
    app.orchestrator.answer(other, "reject");
    await app.finished(run.id);
  }
  // What the owner forbids meanwhile is not run, a day later it asks again, and so it does after Stop.
  policy = { ...policy, tools: { save: "deny" } };
  await app.finished(start().id);
  policy = settings.policy;
  expect(save).toHaveBeenCalledTimes(2);
  app.clock.time += 25 * 60 * 60_000;
  const later = start();
  app.orchestrator.answer(await asked(later.id), "approve_chat");
  await app.finished(later.id);
  app.orchestrator.stop(app.runs.get(later.id)!);
  await asked(start().id);
  expect(save).toHaveBeenCalledTimes(3);
});

it("lets a standing permission answer for the owner, but never for work they did not ask for or for commitments", async () => {
  const standingGrant = vi.fn(() => "grant-1");
  const turns = () => [call({ name: "save", input: { text: "note" } }), say("Saved.")];
  const { save, agent } = saving(...turns(), ...turns(), ...turns());
  const app = setup({ agent }, { standingGrant });
  const own = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Save a note." })!;
  expect(await app.finished(own.id)).toMatchObject({ outcome: "done" });
  expect(app.approvals.size).toBe(0);
  expect(save).toHaveBeenCalledOnce();
  for (const [index, origin] of ([{ type: "hand_off" }, { type: "connector", app: "gmail", event: "new_email" }] as const).entries()) {
    const run = app.orchestrator.submit({ conversationId: "a", origin, text: "Save a note." })!;
    await vi.waitFor(() => expect(app.approvals.size).toBe(index + 1));
    app.orchestrator.stop(app.runs.get(run.id)!);
    await app.finished(run.id);
  }
  expect(save).toHaveBeenCalledOnce();

  const promise = defineTool({ name: "promise", description: "Promise", actionClass: "commitment", input: z.object({}), run: () => "promised" });
  const promising = setup({ agent: agentRunner({
    provider: () => scriptedProvider([call({ name: "promise", input: {} })]), memory: { history: async () => [] }, tools: [promise], followUpTools: [],
  }) }, { standingGrant });
  promising.orchestrator.submit({ conversationId: "a", origin: typed, text: "Promise it." });
  await vi.waitFor(() => expect([...promising.approvals.values()]).toMatchObject([{ tool: "promise", status: "pending" }]));
  expect(standingGrant).toHaveBeenCalledOnce();
  await promising.orchestrator.close();
});

it("makes every change ask in the hand-off policy, keeps reads and denials as the owner set them", () => {
  const policy = handOffPolicy({
    ...DEFAULT_POLICY,
    classes: { read: "deny", write: "allow", external: "deny", commitment: "allow" },
    tools: { send_email: "allow", delete_all: "deny", web_search: "allow" },
  });
  expect(decide(policy, "save", "write")).toBe("ask");
  expect(decide(policy, "promise", "commitment")).toBe("ask");
  expect(decide(policy, "send_email", "external")).toBe("ask");
  expect(decide(policy, "delete_all", "write")).toBe("deny");
  expect(decide(policy, "post", "external")).toBe("deny");
  expect(decide(policy, "web_search", "read")).toBe("allow");
  expect(decide(policy, "read_file", "read")).toBe("deny");
});

it("fails one run, not the host, when the settings cannot be read", async () => {
  const app = setup({ agent: async () => done() }, { settings: () => { throw new Error("SQLITE_BUSY"); } });
  const run = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Hi" })!;
  expect(await app.finished(run.id)).toMatchObject({ outcome: "host_error", error: "The host could not complete this run." });
  expect(app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Again" })).toBeDefined();
});

it("treats a run started by an app event like a hand-off: every change asks", async () => {
  const origin = { type: "connector", app: "gmail", event: "new_email" } as const;
  const lenient = { ...settings, policy: { ...settings.policy, classes: { ...settings.policy.classes, write: "allow" as const } } };
  const { save, agent } = saving(call({ name: "save", input: { text: "note" } }), say("Saved."));
  const app = setup({ agent }, { settings: lenient });
  const run = app.orchestrator.submit({ conversationId: "a", origin, text: "A new email arrived." })!;
  await vi.waitFor(() => expect([...app.approvals.values()]).toMatchObject([{ runId: run.id, tool: "save", status: "pending" }]));
  expect(save).not.toHaveBeenCalled();
  app.orchestrator.stop(app.runs.get(run.id)!);
  expect(await app.finished(run.id)).toMatchObject({ outcome: "stopped" });

});

it("expires an unanswered approval, and cancels one whose run is stopped, without running the tool", async () => {
  const quick = { ...settings, policy: { ...settings.policy, approvalTimeoutMs: 20 } };
  const expiring = saving(call({ name: "save", input: { text: "note" } }), say("Skipped it."));
  const app = setup({ agent: expiring.agent }, { settings: quick });
  const run = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Save a note." })!;
  expect(await app.finished(run.id)).toMatchObject({ outcome: "done" });
  expect([...app.approvals.values()]).toMatchObject([{ status: "expired" }]);
  expect(expiring.save).not.toHaveBeenCalled();

  const stopping = saving(call({ name: "save", input: { text: "note" } }), say("Unreachable."));
  const other = setup({ agent: stopping.agent });
  const stopped = other.orchestrator.submit({ conversationId: "a", origin: typed, text: "Save a note." })!;
  await vi.waitFor(() => expect(other.approvals.size).toBe(1));
  other.orchestrator.stop(other.runs.get(stopped.id)!);
  expect(await other.finished(stopped.id)).toMatchObject({ outcome: "stopped" });
  expect([...other.approvals.values()]).toMatchObject([{ status: "cancelled" }]);
  expect(stopping.save).not.toHaveBeenCalled();
});

it("stops a queued run before it starts and an active run through its signal", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner });
  const first = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "One" })!;
  const second = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Two" })!;
  await vi.waitFor(() => expect(held.started).toEqual([first.id]));
  app.orchestrator.stop(app.runs.get(second.id)!);
  expect(app.runs.get(second.id)).toMatchObject({ status: "finished", outcome: "stopped" });
  app.orchestrator.stop(app.runs.get(first.id)!);
  expect(await app.finished(first.id)).toMatchObject({ outcome: "stopped" });
  expect(held.started).toEqual([first.id]);
});

it("takes up a task a previous host left running, ahead of the run queued behind it", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner });
  const base = { conversationId: "a", lane: "normal" as const, origin: typed, startedAt: null, finishedAt: null, outcome: null, error: null };
  app.store.saveRun({ ...base, id: "left", status: "running", createdAt: 1 });
  app.store.saveRun({ ...base, id: "next", status: "queued", createdAt: 2 });
  app.store.appendMessage("left", 1, { role: "user", content: "Look it up." });
  app.store.appendMessage("left", 1, { role: "assistant", content: [{ type: "tool_use", id: "call1", name: "search", input: {} }] });

  app.orchestrator.start();
  // The call that was cut off is not repeated: the model is told it may have run.
  expect(app.messages.slice(2).map(({ message }) => message)).toEqual([
    { role: "user", content: [expect.objectContaining({ type: "tool_result", tool_use_id: "call1", is_error: true, content: expect.stringContaining("may or may not have run") })] },
  ]);
  await vi.waitFor(() => expect(held.started).toEqual(["left"]));
  expect(app.runs.get("left")).toMatchObject({ status: "running", resumes: 1 });
  held.release("left");
  await vi.waitFor(() => expect(held.started).toEqual(["left", "next"]));
  held.release("next");
  await app.finished("next");
});

it("ends an old, worn-out or already answered task instead of taking it up", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner });
  const day = 24 * 60 * 60_000;
  app.clock.time = 2 * day;
  const base = { lane: "normal" as const, origin: typed, status: "running" as const, createdAt: 1, startedAt: 1, finishedAt: null, outcome: null, error: null };
  app.store.saveRun({ ...base, id: "old", conversationId: "a" });
  app.store.appendMessage("old", day - 1, { role: "user", content: "Email them today." });
  app.store.saveRun({ ...base, id: "worn", conversationId: "b", resumes: 10 });
  app.store.appendMessage("worn", 2 * day, { role: "user", content: "Try." });
  app.store.saveRun({ ...base, id: "answered", conversationId: "c" });
  app.store.appendMessage("answered", 2 * day, { role: "user", content: "Hi" });
  app.store.appendMessage("answered", 2 * day, { role: "assistant", content: [{ type: "text", text: "Hello.", citations: null }] });

  app.orchestrator.start();
  expect(["old", "worn", "answered"].map((id) => app.runs.get(id)?.outcome)).toEqual(["interrupted", "interrupted", "done"]);
  expect(app.messages.filter(({ runId }) => runId === "old").at(-1)?.message.content).toBe(INTERRUPTED_NOTE);
  await app.orchestrator.close();
  expect(held.started).toEqual([]);
});

it("takes up a task that waited a day on its parts, and stops the parts of one it cannot take up", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner }, {
    // As the host does: a task that ends stops its parts.
    onPublish: ({ data }) => { if (data.type === "run.updated" && data.run.id === "worn" && data.run.status === "finished") app.orchestrator.stop(app.runs.get("orphan")!); },
  });
  const day = 24 * 60 * 60_000;
  app.clock.time = 3 * day;
  const base = { lane: "normal" as const, status: "running" as const, createdAt: 1, startedAt: 1, finishedAt: null, outcome: null, error: null };
  const add = (id: string, at: number, lead?: string, resumes = 0) => {
    app.store.saveRun({ ...base, id, conversationId: id, resumes, origin: lead ? { type: "team", runId: lead, by: "Trips", task: "Go" } : typed });
    app.store.appendMessage(id, at, { role: "user", content: "Go." });
  };
  add("lead", day);
  add("part", 3 * day - 1, "lead");
  add("worn", 3 * day, undefined, 10);
  add("orphan", 3 * day - 1, "worn");
  app.store.appendMessage("orphan", 3 * day - 1, { role: "assistant", content: [{ type: "tool_use", id: "open", name: "save", input: {} } as never] });
  app.orchestrator.start();
  expect(["worn", "orphan"].map((id) => app.runs.get(id)?.outcome)).toEqual(["interrupted", "interrupted"]);
  // The call it left open has a result, so the next request in that chat is valid.
  expect(app.messages.filter(({ runId }) => runId === "orphan").map(({ message }) => message.content)).toEqual(expect.arrayContaining([[expect.objectContaining({ type: "tool_result", tool_use_id: "open" })]]));
  await vi.waitFor(() => expect([...held.started].sort()).toEqual(["lead", "part"]));
  for (const id of ["lead", "part"]) held.release(id);
  await Promise.all(["lead", "part"].map((id) => app.finished(id)));
});

it("says how a task really ended when the host closed right after its last words", async () => {
  const app = setup({});
  const end = (id: string, events: object[]) => {
    app.store.saveRun({ id, conversationId: id, lane: "normal", origin: typed, status: "running", createdAt: 1, startedAt: 1, finishedAt: null, outcome: null, error: null });
    app.store.appendMessage(id, 1_000, { role: "user", content: "Go." });
    app.store.appendMessage(id, 1_000, { role: "assistant", content: [{ type: "text", text: "Half done.", citations: null }] });
    for (const event of events) app.store.appendEvent({ runId: id, conversationId: id, at: 1, data: { type: "harness.event", event: { runId: id, at: 1, ...event } as never } });
  };
  const answered = (stopReason: string) => ({ type: "model.response", step: 1, stopReason, outputTokens: 1, inputTokens: 1 });
  end("paused", [{ type: "guard.tripped", guard: "budget", detail: "" }, answered("end_turn")]);
  end("cut", [answered("max_tokens")]);
  end("whole", [{ type: "guard.tripped", guard: "budget", detail: "" }, { type: "run.started", provider: "p" }, answered("end_turn")]);
  app.orchestrator.start();
  expect(["paused", "cut", "whole"].map((id) => app.runs.get(id)?.outcome)).toEqual(["budget", "truncated", "done"]);
});

it("turns a runner crash or a broken system prompt into a host error that says why", async () => {
  const crashing = setup({ agent: async () => { throw new Error("boom"); } });
  const crashed = crashing.orchestrator.submit({ conversationId: "a", origin: typed, text: "Hi" })!;
  expect(await crashing.finished(crashed.id)).toMatchObject({ outcome: "host_error", error: "The host could not complete this run." });

  const agent = vi.fn<Runner>(async () => done());
  const broken = setup({ agent }, { system: () => { throw new Error("owner.md is not valid UTF-8."); } });
  const run = broken.orchestrator.submit({ conversationId: "a", origin: typed, text: "Hi" })!;
  expect(await broken.finished(run.id)).toMatchObject({ outcome: "host_error", error: "owner.md is not valid UTF-8." });
  expect(agent).not.toHaveBeenCalled();
});

it("leaves active runs to be taken up after close, except one the owner stopped, and takes no new triggers", async () => {
  const held = heldRunner();
  const app = setup({ agent: held.runner });
  const run = app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Hi" })!;
  const stopped = app.orchestrator.submit({ conversationId: "b", origin: typed, text: "Never mind" })!;
  await vi.waitFor(() => expect(held.started).toEqual([run.id, stopped.id]));
  app.orchestrator.stop(app.runs.get(stopped.id)!);
  await app.orchestrator.close();
  expect(app.runs.get(run.id)).toMatchObject({ status: "running", outcome: null });
  expect(app.runs.get(stopped.id)).toMatchObject({ status: "finished", outcome: "stopped" });
  expect(app.orchestrator.submit({ conversationId: "a", origin: typed, text: "Again" })).toBeUndefined();
});

it("prepares a scheduled meeting without a model, under any provider", async () => {
  const meeting = { title: "Weekly sync", startsAt: 5_000, participants: ["Sam"] };
  const origin = { type: "schedule", kind: "meeting", meeting } as const;
  expect(chooseRunner({ lane: "normal", origin })).toBe("scheduled");
  const app = setup({ scheduled: scheduledRunner({ memory: { prepareMeeting: (id, details, signal) => app.memory.prepareMeeting(id, details, signal) }, now: () => 1 }) });
  const run = app.orchestrator.submit({ conversationId: "a", origin, text: "Prepare memory for the meeting." })!;
  expect(await app.finished(run.id)).toMatchObject({ outcome: "done" });
  expect(app.preps.get("a")).toBe("Notes for Weekly sync");
  expect(app.messages.at(-1)?.message).toEqual({ role: "assistant", content: [{ type: "text", text: "Prepared for Weekly sync.", citations: null }] });
});
