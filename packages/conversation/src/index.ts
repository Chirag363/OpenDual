// What a client knows about one conversation: a snapshot from the host, merged with the live event stream.
// Shared by the desktop and the phone app, so both show runs, approvals and streamed text the same way.
import { DEFAULT_COUNTERPART_ID, type Approval, type Conversation, type Run, type RunOrigin, type StreamEvent } from "@opendual/protocol";
import type { ConversationState } from "@opendual/protocol/companion";
import { words } from "./text.ts";

export * from "./avatar.ts";
export * from "./counterpart.ts";
export * from "./dual-setup.ts";
export * from "./text.ts";

export interface Thread extends ConversationState {
  id: string | null;
  cursor: number;
  events: StreamEvent[];
  drafts: Record<string, string>;
}

const appEvents = { new_email: "A new email arrived", upcoming_meeting: "An upcoming meeting", meeting_ended: "The meeting ended" } as const;

/**
 * How to show a run's request when the owner neither typed nor said it, or undefined when they did. A routine's
 * prompt is the owner's own words; the other prompts are host notes meant for the model, which end with the part to show.
 */
export function automatedRequest(origin: RunOrigin, text: string): string | undefined {
  const part = (name: string) => {
    const found = new RegExp(`<${name}>\\n([\\s\\S]*)\\n</${name}>$`).exec(text)?.[1]?.replaceAll("&lt;", "<");
    return found ? `: ${found}` : "";
  };
  // The owner sees the model-written task, since it is what any approval in the run comes from.
  if (origin.type === "hand_off") return `Background work handed off from a live reply${part("task")}`;
  if (origin.type === "speech" && origin.presence === "meeting") {
    return part("message") ? `Written to you privately in the meeting${part("message")}` : `Asked in the meeting${part("question")}`;
  }
  if (origin.type === "connector") return appEvents[origin.event];
  if (origin.type !== "schedule") return undefined;
  if (origin.kind === "cron") return `Scheduled routine: ${text}`;
  if (origin.kind === "meeting") return `Preparing for ${origin.meeting ? `"${origin.meeting.title}"` : "a scheduled meeting"}`;
  return origin.kind === "reminder" ? "A reminder you set is due" : "A follow-up is due";
}

export function emptyThread(id: string | null): Thread {
  return { id, messages: [], runs: [], approvals: [], cursor: 0, events: [], drafts: {} };
}

export function mergeConversations(existing: Conversation[], incoming: Conversation[]): Conversation[] {
  const byId = new Map([...existing, ...incoming].map((item) => [item.id, item]));
  return [...byId.values()].sort((left, right) => right.createdAt - left.createdAt);
}

/** One counterpart's chats. A list that arrives late, after the owner switched counterparts, cannot leak into another's. */
export function chatsFor(counterpartId: string, existing: Conversation[], incoming: Conversation[]): Conversation[] {
  const mine = (item: Conversation) => (item.counterpartId ?? DEFAULT_COUNTERPART_ID) === counterpartId;
  return mergeConversations(existing.filter(mine), incoming.filter(mine));
}

const rank = { queued: 0, running: 1, finished: 2 } as const;

export function recordRun(thread: Thread, run: Run): Thread {
  if (run.conversationId !== thread.id) return thread;
  const last = thread.runs.find((item) => item.id === run.id);
  if (last && rank[last.status] > rank[run.status]) return thread;
  return { ...thread, runs: last ? thread.runs.map((item) => item.id === run.id ? run : item) : [...thread.runs, run] };
}

export function recordApproval(thread: Thread, approval: Approval): Thread {
  if (approval.conversationId !== thread.id) return thread;
  const last = thread.approvals.find((item) => item.id === approval.id);
  if (last && last.status !== "pending" && approval.status === "pending") return thread;
  const approvals = last
    ? thread.approvals.map((item) => item.id === approval.id ? approval : item)
    : [...thread.approvals, approval];
  return { ...thread, approvals };
}

export function mergeThread(thread: Thread, id: string, snapshot: ConversationState): Thread {
  if (thread.id !== id) return thread;
  let withMessages = thread;
  if (snapshot.messages.length >= thread.messages.length) {
    // A running run's saved messages are partial; its live draft stays until the run finishes.
    const finished = new Set(snapshot.runs.filter(({ status }) => status === "finished").map(({ id }) => id));
    const answered = new Set(snapshot.messages.filter((message) => message.role === "assistant" && finished.has(message.runId)).map(({ runId }) => runId));
    const drafts = Object.fromEntries(Object.entries(thread.drafts).filter(([runId]) => !answered.has(runId)));
    withMessages = { ...thread, messages: snapshot.messages, drafts };
  }
  return snapshot.approvals.reduce(recordApproval, snapshot.runs.reduce(recordRun, withMessages));
}

export function receiveEvent(thread: Thread, event: StreamEvent): Thread {
  if (thread.id !== event.conversationId || event.seq <= thread.cursor) return thread;
  const { data } = event;
  const next: Thread = { ...thread, cursor: event.seq };
  if (data.type === "text.delta") {
    const done = thread.runs.some((run) => run.id === event.runId && run.status === "finished");
    if (done && thread.messages.some((message) => message.runId === event.runId && message.role === "assistant")) return next;
    return { ...next, drafts: { ...next.drafts, [event.runId]: (next.drafts[event.runId] ?? "") + data.delta } };
  }
  next.events = [...thread.events, event];
  if (data.type === "run.updated") return recordRun(next, data.run);
  if (data.type === "approval.updated") return recordApproval(next, data.approval);
  // A held-back reply is being written again, so what streamed of it goes.
  if (data.type === "harness.event" && data.event.type === "reply.checked" && data.event.corrected) {
    const { [event.runId]: _held, ...drafts } = next.drafts;
    return { ...next, drafts };
  }
  return next;
}

export interface EventLine {
  title: string;
  detail?: string;
  tone?: "good" | "warn";
}

/** One line of a run timeline, or undefined for events a timeline does not show. */
export function describeEvent(event: StreamEvent): EventLine | undefined {
  const { data } = event;
  if (data.type === "run.updated") {
    if (data.run.status === "queued") return { title: "Message queued" };
    if (data.run.status === "finished") return { title: words(data.run.outcome ?? "Finished"), detail: data.run.error ?? undefined, tone: data.run.outcome === "done" ? "good" : "warn" };
  }
  if (data.type !== "harness.event") return;
  const item = data.event;
  switch (item.type) {
    case "run.started": return { title: "Run started", detail: item.provider };
    case "tool.call": return { title: words(item.tool), detail: "Tool requested" };
    case "tool.result": return { title: words(item.tool), detail: item.isError ? "Tool returned an error" : "Tool finished", tone: item.isError ? "warn" : undefined };
    case "policy.decision": return { title: words(item.result), detail: `${words(item.tool)} · ${words(item.actionClass)}`, tone: item.result === "approved" || item.result === "allowed" ? "good" : "warn" };
    case "guard.tripped": return { title: words(item.guard), detail: item.detail, tone: "warn" };
    default: return;
  }
}
