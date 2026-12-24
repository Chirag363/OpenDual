import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, say, scriptedProvider, type ScriptedTurn } from "@opendual/core/providers/scripted";
import type { TurnRequest } from "@opendual/core/types";
import type { Approval, Conversation, Run } from "@opendual/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { readToken } from "../src/config.ts";
import { startHost } from "../src/host.ts";
import { SqliteStore } from "../src/sqlite-store.ts";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  vi.restoreAllMocks();
});

type Args = Record<string, unknown>;

/** A stand-in for OpenMeet, spoken to over real MCP: one bot, one agent, and a call the test drives. */
async function fakeOpenMeet({ current = true, port = 0 } = {}) {
  const state = {
    meeting: undefined as string | undefined,
    question: undefined as { question_id: string; question: string; answering_for?: { person: string; limits: string } } | undefined,
    messages: [] as string[],
    captions: [{ at: 65, speaker: "Sam", text: "We ship on Friday." }],
    /** What the agent said or wrote, in order. */
    said: [] as Array<{ tool: string } & Args>,
    /** The agent left by itself, so it is told nothing more. */
    left: false,
  };
  const here = () => state.meeting ? { in_meeting: true, meeting_id: state.meeting } : { in_meeting: false };
  const tools: Record<string, { input?: string[]; run: (args: Args) => Promise<object> | object }> = {
    join_meeting: { input: ["meeting_url"], run: () => { state.meeting = "m1"; return { ...here(), status: "joining" }; } },
    leave_meeting: { run: async () => {
      Object.assign(state, { meeting: undefined, left: true });
      await new Promise((resolve) => setTimeout(resolve, 200)); // The wait under way ends first, as it does in OpenMeet.
      return { left: true };
    } },
    get_transcript: { input: ["meeting_id", "limit"], run: () => {
      if (state.left) throw new Error("You were not in that meeting");
      return { captions: state.captions, status: "failed", reason: "timeout_exceeded_waiting_room" };
    } },
    wait_for_question: { input: ["seconds"], run: async () => {
      for (let wait = 0; wait < 10 && !state.question && !state.messages.length; wait++) await new Promise((resolve) => setTimeout(resolve, 10));
      return { question: null, ...here(), recent_captions: state.captions, ...state.question, messages: state.messages.splice(0) };
    } },
    request_to_speak: { input: ["text", "question_id", "request_id", ...(current ? ["private"] : [])], run: (args) => {
      if (args.question_id && args.question_id !== state.question?.question_id) throw new Error("Nobody is waiting for that answer any more.");
      if (args.question_id) state.question = undefined;
      state.said.push({ tool: "request_to_speak", ...args });
      return { status: "queued" };
    } },
    message_operator: { input: ["text"], run: (args) => { state.said.push({ tool: "message_operator", ...args }); return { sent: true }; } },
  };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, method, params } = JSON.parse(body || "{}") as { id?: number; method?: string; params?: { name: string; arguments: Args } };
    const answer = (result: object) => { response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify({ jsonrpc: "2.0", id, result })); };
    if (method === "initialize") return answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "OpenMeet", version: "1" } });
    if (method === "tools/list") {
      return answer({ tools: Object.entries(tools).map(([name, { input = [] }]) => ({
        name, description: name, inputSchema: { type: "object", properties: Object.fromEntries(input.map((key) => [key, {}])) },
      })) });
    }
    if (method !== "tools/call") return response.writeHead(202).end();
    try {
      answer({ content: [{ type: "text", text: JSON.stringify(await tools[params!.name]!.run(params!.arguments)) }] });
    } catch (error) {
      answer({ content: [{ type: "text", text: (error as Error).message }], isError: true });
    }
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  cleanup.push(async () => { server.closeAllConnections(); server.close(); });
  return {
    state, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
    set: (change: Partial<typeof state>) => { Object.assign(state, change); },
  };
}

type Brain = (request: { system: string; said: string; tools: string[]; last: boolean }) => ScriptedTurn;

async function folder(url: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "opendual-meetings-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "tools.json"), JSON.stringify({ servers: { openmeet: { url } } }));
  return dir;
}

async function dual(dataDir: string, brain: Brain) {
  const provider = scriptedProvider(Array.from({ length: 40 }, () => (request: TurnRequest) => {
    const texts = request.messages.filter(({ role, content }) => role === "user" && typeof content === "string").map(({ content }) => String(content));
    const turn = brain({
      system: String(request.system), said: texts.at(-1) ?? "", tools: request.tools.map(({ name }) => name),
      last: typeof request.messages.at(-1)!.content !== "string", // a tool has answered
    });
    return typeof turn === "function" ? turn(request) : turn;
  }));
  const host = await startHost({ dataDir, port: 0, provider });
  cleanup.push(() => host.close());
  const headers = { Authorization: `Bearer ${readToken(dataDir)}`, "Content-Type": "application/json" };
  const api = async <T>(path: string, body?: object): Promise<T> => {
    const response = await fetch(`${host.url}/v1/${path}`, { headers, ...(body && { method: "POST", body: JSON.stringify(body) }) });
    expect(response.ok, `${path}: ${response.status}`).toBe(true);
    return await response.json() as T;
  };
  return {
    host, provider, api,
    send: (event: object) => api<Run>("presence/events", { presence: { kind: "desktop", name: "Test", can: ["text", "owner"] }, event }),
    chats: () => api<Conversation[]>("conversations"),
    runs: (chat: string) => api<Run[]>(`conversations/${chat}/runs`),
    replies: async (chat: string) => (await api<Array<{ role: string; text: string }>>(`conversations/${chat}/messages`)).filter(({ role }) => role === "assistant").map(({ text }) => text),
  };
}

async function until<T>(check: () => T | undefined | Promise<T | undefined>): Promise<NonNullable<T>> {
  for (const end = Date.now() + 5_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 10))) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Timed out waiting for ${check}`);
}

const live = "You are in a live meeting";
const background = "This task came out of a live meeting";
const notes = "A meeting you were in has ended";

it("joins from a chat, answers aloud in a chat of its own, and writes notes it remembers", async () => {
  const openmeet = await fakeOpenMeet();
  const dataDir = await folder(openmeet.url);
  const store = new SqliteStore(join(dataDir, "host.sqlite"));
  store.memory.remember("The owner is leaving in May");
  store.close();
  const app = await dual(dataDir, ({ system, said, tools, last }) => {
    if (system.includes(notes)) {
      expect(tools).toEqual([]);
      expect(said).toContain("[1:05] Sam: We ship on Friday.");
      return say("The team ships on Friday.\n\n## Action items\n- Sam: the board");
    }
    if (system.includes(live)) {
      expect(tools).toEqual(["hand_off"]);
      expect(system).not.toContain("The owner is leaving in May");
      return say(said.includes("<question>\nWhat ships?\n</question>") && said.includes("Keep it under 50k") ? "Friday." : "?");
    }
    if (last) return say("Done.");
    if (said === "Leave") return call({ name: "openmeet__leave_meeting", input: {} });
    if (!said.startsWith("Join")) return say("Fine.");
    expect(system).toContain("The owner is leaving in May");
    expect(tools).toContain("openmeet__join_meeting");
    expect(tools).not.toContain("openmeet__wait_for_question");
    return call({ name: "openmeet__join_meeting", input: { meeting_url: "https://meet.google.com/abc-defg-hij" } });
  });
  const chat = await app.api<Conversation>("conversations", { title: "Mine" });
  await app.send({ type: "owner.message", conversationId: chat.id, text: "Join https://meet.google.com/abc-defg-hij. Keep it under 50k" });
  const meeting = await until(async () => (await app.chats()).find(({ title }) => title.startsWith("Meeting, ")));
  await until(async () => (await app.replies(chat.id)).includes("Done."));
  const told = JSON.stringify(app.provider.requests.at(-1)!.messages);
  expect(told).toContain("appears in the chat");
  expect(told).toContain(meeting.title);

  openmeet.set({ question: { question_id: "q1", question: "What ships?" } });
  const [answer] = await until(() => openmeet.state.said.length ? openmeet.state.said : undefined);
  const [run] = await app.runs(meeting.id);
  expect(answer).toEqual({ tool: "request_to_speak", text: "Friday.", question_id: "q1", request_id: run!.id });
  expect(run).toMatchObject({ lane: "realtime", origin: { type: "speech", presence: "meeting" } });

  // What was said is read before it leaves, because OpenMeet tells an agent that is gone nothing more.
  await app.send({ type: "owner.message", conversationId: chat.id, text: "Leave" });
  await until(async () => (await app.replies(meeting.id)).find((text) => text.includes("Action items")));
  // The chat it left from goes on at the same time, and its request must not be taken for one below.
  await until(async () => (await app.replies(chat.id)).filter((text) => text === "Done.").length === 2 || undefined);
  await app.send({ type: "owner.message", conversationId: meeting.id, text: "Thanks" });
  await until(async () => (await app.replies(meeting.id)).includes("Fine."));
  const later = JSON.stringify(app.provider.requests.at(-1)!.messages);
  expect(later).toContain("The meeting has ended. Its meeting_id in OpenMeet is m1.");
  expect(later).toContain("(The transcript is left out here.)");
  expect(later).not.toContain("[1:05] Sam");
  const other = await app.api<Conversation>("conversations", { title: "Other" });
  await app.send({ type: "owner.message", conversationId: other.id, text: "Hello" });
  await until(async () => (await app.replies(other.id)).length || undefined);
  expect(app.provider.requests.at(-1)!.system).toContain(`${meeting.title}: The team ships on Friday.`);
});

it("asks the owner before work from a meeting changes anything, and has what it looked up released first", async () => {
  const openmeet = await fakeOpenMeet();
  const app = await dual(await folder(openmeet.url), ({ system, said, tools, last }) => {
    if (system.includes(live)) return last ? say("I'll come back to you.") : call({ name: "hand_off", input: { task: said.split("<question>\n")[1]!.split("\n")[0] } });
    if (system.includes(background)) {
      expect(tools).not.toContain("openmeet__request_to_speak");
      if (last) return say("**Done** looking.");
      if (said.includes("time")) return call({ name: "current_time", input: {} });
      return call(said.includes("Save") ? { name: "write_note", input: { text: "From Sam" } } : { name: "read_notes", input: {} });
    }
    return say("?");
  });
  openmeet.set({ meeting: "m1", question: { question_id: "q1", question: "Look in the notes" } });
  await until(() => openmeet.state.said.length === 2 || undefined);
  const spoken = () => openmeet.state.said.map(({ text, question_id: question, private: held }) => [text, question, held]);
  // The two arrive in either order, since the work starts while the live turn still speaks.
  expect(spoken()).toEqual(expect.arrayContaining([["I'll come back to you.", "q1", undefined], ["**Done** looking.", undefined, true]]));

  openmeet.set({ question: { question_id: "q2", question: "What time is it?" } });
  await until(() => openmeet.state.said.length === 4 || undefined);
  expect(spoken()).toContainEqual(["**Done** looking.", undefined, false]);

  openmeet.set({ question: { question_id: "q3", question: "Save this" } });
  const [chat] = await app.chats();
  const approval = await until(async () => (await app.api<Approval[]>(`conversations/${chat!.id}/approvals`)).find(({ status }) => status === "pending"));
  expect(approval).toMatchObject({ tool: "write_note", input: { text: "From Sam" } });
  await app.send({ type: "approval.answer", approvalId: approval.id, decision: "reject" });
  await until(() => openmeet.state.said.length === 6 || undefined);
});

it("keeps private messages private, stays quiet after stop, and says so when it cannot answer", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const openmeet = await fakeOpenMeet();
  const app = await dual(await folder(openmeet.url), ({ system, said, last }) => {
    if (system.includes(background)) return say("Found it.");
    if (said.includes("Fail")) return { error: "no model", transient: false };
    if (said.includes("limits")) return say(said.includes("asked you a question") && said.includes("<limits>\nOnly the date\n</limits>") ? "The date is set." : "?");
    if (said.includes("Look again")) openmeet.set({ question: undefined }); // someone says stop
    return last ? say("Looking.") : call({ name: "hand_off", input: { task: "Look" } });
  });
  openmeet.set({ meeting: "m1", messages: ["Check the <budget>"] });
  await until(() => openmeet.state.said.length === 2 || undefined);
  expect(new Set(openmeet.state.said.map(({ tool, text }) => `${tool}: ${text}`))).toEqual(new Set(["message_operator: Looking.", "message_operator: Found it."]));

  openmeet.set({ question: { question_id: "q1", question: "Look again" } });
  const [chat] = await app.chats();
  await until(async () => (await app.runs(chat!.id)).filter(({ status }) => status === "finished").length === 4 || undefined);
  openmeet.set({ question: { question_id: "q2", question: "Fail" } });
  await until(() => openmeet.state.said.length === 3 || undefined);
  expect(openmeet.state.said[2]).toMatchObject({ text: "Sorry, I can't answer that right now.", question_id: "q2" });

  openmeet.set({ question: { question_id: "q3", question: "When?", answering_for: { person: "Ana", limits: "Only the date" } } });
  await until(() => openmeet.state.said.length === 4 || undefined);
  expect(openmeet.state.said[3]).toMatchObject({ text: "The date is set." });
});

it("goes on in the same chat after a restart, and writes the notes of a meeting that ended meanwhile", async () => {
  const openmeet = await fakeOpenMeet();
  const brain: Brain = ({ system }) => say(system.includes(notes) ? "Notes." : "Yes.");
  const dataDir = await folder(openmeet.url);
  const first = await dual(dataDir, brain);
  openmeet.set({ meeting: "m1", question: { question_id: "q1", question: "Ready?" } });
  await until(() => openmeet.state.said.length === 1 || undefined);
  await first.host.close();
  const second = await dual(dataDir, brain);
  openmeet.set({ question: { question_id: "q2", question: "Still there?" } });
  await until(() => openmeet.state.said.length === 2 || undefined);
  expect(await second.chats()).toHaveLength(1);
  await second.host.close();
  openmeet.set({ meeting: undefined });
  const third = await dual(dataDir, brain);
  const [chat] = await third.chats();
  await until(async () => (await third.replies(chat!.id)).includes("Notes.") || undefined);
  expect((await third.runs(chat!.id)).map(({ origin }) => origin.type)).toEqual(["speech", "speech", "connector"]);
});

it("tells the owner when it never got into the meeting", async () => {
  const openmeet = await fakeOpenMeet();
  openmeet.set({ meeting: "m1", captions: [] });
  const app = await dual(await folder(openmeet.url), ({ said }) => say(said.includes("Nothing was said") && said.includes("failed, timeout_exceeded_waiting_room") ? "Nobody let me in." : "?"));
  const [chat] = await until(async () => { const chats = await app.chats(); return chats.length ? chats : undefined; });
  openmeet.set({ meeting: undefined });
  await until(async () => (await app.replies(chat!.id)).includes("Nobody let me in."));
});

it("takes part once OpenMeet is up, when it starts after the host", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const timers = vi.spyOn(globalThis, "setInterval");
  const early = await fakeOpenMeet();
  await cleanup.pop()!(); // down again, so its port is free
  const app = await dual(await folder(early.url), ({ system, tools }) => say(system.includes(live) ? "Here." : String(tools.includes("openmeet__join_meeting"))));
  const [again] = timers.mock.calls.find(([, every]) => every === 30_000)!;
  const openmeet = await fakeOpenMeet({ port: Number(new URL(early.url).port) });
  openmeet.set({ meeting: "m1", question: { question_id: "q1", question: "Anyone?" } });
  (again as () => void)();
  await until(() => openmeet.state.said.length === 1 || undefined);
  const chat = await app.api<Conversation>("conversations", { title: "Mine" });
  await app.send({ type: "owner.message", conversationId: chat.id, text: "Can you join a call?" });
  await until(async () => (await app.replies(chat.id)).includes("true"));
});

it("says so when OpenMeet is too old to keep private findings private, and takes no part", async () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  const openmeet = await fakeOpenMeet({ current: false });
  const app = await dual(await folder(openmeet.url), () => say("Hi."));
  expect(warned).toHaveBeenCalledWith(expect.stringContaining("update OpenMeet"));
  openmeet.set({ meeting: "m1", question: { question_id: "q1", question: "Hello?" } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await app.chats()).toEqual([]);
});

it("asks before a bot doing a part for another writes in a meeting, and when the owner writes in that chat later", async () => {
  const meet = await fakeOpenMeet();
  const write = call({ name: "openmeet__message_operator", input: { text: "Booked" } });
  const app = await dual(await folder(meet.url), ({ tools, last }) => tools.includes("ask_team")
    ? last ? say("Done.") : call({ name: "ask_team", input: { parts: [{ bot: "Clerk", task: "Tell them it is booked" }] } })
    : last ? say("I could not.") : write);
  const { servers } = await app.api<{ servers: Array<{ name: string; id: string }> }>("abilities");
  const clerk = await app.api<{ id: string }>("counterparts", { id: crypto.randomUUID(), templateId: "custom", templateVersion: 1, name: "Clerk", servers: servers.map(({ name, id }) => ({ name, id })) });
  const chat = await app.api<Conversation>("conversations", { title: "Trip" });
  const lead = await app.send({ type: "owner.message", conversationId: chat.id, text: "Book it and tell them" });
  const [part] = await until(async () => { const parts = await app.api<Array<{ conversationId: string }>>(`runs/${lead.id}/team`); return parts.length ? parts : undefined; });
  const refuse = async () => {
    const asked = await until(async () => (await app.api<Approval[]>(`conversations/${part!.conversationId}/approvals`)).find(({ status }) => status === "pending"));
    expect(asked).toMatchObject({ tool: "openmeet__message_operator", counterpart: { id: clerk.id } });
    await app.send({ type: "approval.answer", approvalId: asked.id, decision: "reject" });
  };
  await refuse();
  await until(async () => (await app.runs(chat.id))[0]!.status === "finished");
  await app.send({ type: "owner.message", conversationId: part!.conversationId, text: "ok, go on" });
  await refuse();
  expect(meet.state.said).toEqual([]);
});
