import { expect, it } from "vitest";
import type { Approval, CounterpartProfile, StreamEvent } from "@opendual/protocol";
import { traitLines } from "@opendual/protocol";
import { approvalPreview, approvalTitle } from "../src/renderer/approval.tsx";
import { accessSummary } from "../src/renderer/profile-panel.tsx";
import { statusOf, unread } from "../src/renderer/rail.tsx";
import { matching } from "../src/renderer/settings.tsx";
import { workSteps } from "../src/renderer/work-steps.tsx";

const harness = (seq: number, event: Record<string, unknown>): StreamEvent => ({
  seq, runId: "r1", conversationId: "c1", at: seq,
  data: { type: "harness.event", event: { runId: "r1", at: seq, ...event } },
} as StreamEvent);

it("lists a run's tool calls as steps, with outcomes and the one waiting on the owner", () => {
  const events = [
    harness(1, { type: "tool.call", callId: "a", tool: "list_files", step: 1, input: {} }),
    harness(2, { type: "tool.result", callId: "a", tool: "list_files", isError: false, ms: 3, truncated: false }),
    harness(3, { type: "tool.call", callId: "b", tool: "read_file", step: 2, input: { path: "src/app.ts" } }),
    harness(4, { type: "tool.result", callId: "b", tool: "read_file", isError: true, ms: 3, truncated: false }),
    harness(5, { type: "tool.call", callId: "c", tool: "write_file", step: 3, input: { path: "REVIEW.md", content: "x" } }),
    { ...harness(6, { type: "tool.call", callId: "z", tool: "read_file", step: 1, input: { path: "other" } }), runId: "r2" } as StreamEvent,
  ];
  expect(workSteps(events, "r1", true).map(({ label, state }) => [label, state])).toEqual([
    ["Listed project files", "done"], ["Read src/app.ts", "failed"], ["Wrote REVIEW.md", "asking"],
  ]);
  const declined = [...events, harness(7, { type: "policy.decision", callId: "c", tool: "write_file", actionClass: "write", decision: "ask", result: "rejected" })];
  expect(workSteps(declined, "r1").at(-1)).toMatchObject({ state: "declined", detail: "Rejected" });
});

const approval = (tool: string, input: unknown): Approval => ({
  id: "a1", runId: "r1", conversationId: "c1", tool, actionClass: "write", input, status: "pending",
  createdAt: 0, expiresAt: 1, resolvedAt: null, counterpart: { id: "6f1c1c7e-8f0a-4f43-9d55-2f6e3f0f2a10", name: "Atlas" },
} as Approval);

it("names who asks and previews a file write as added lines, with hidden direction marks escaped", () => {
  const write = approval("write_file", { path: "REVIEW.md", content: "# Review\nok \u202e" });
  expect(approvalTitle(write)).toBe("Atlas wants to write REVIEW.md");
  expect(approvalPreview(write)).toEqual({ kind: "diff", lines: ["+++ REVIEW.md", "+ # Review", "+ ok \\u202e"], more: 0 });
  const long = approvalPreview(approval("write_file", { path: "a", content: Array(50).fill("l").join("\n") }));
  expect(long.lines).toHaveLength(41);
  expect(long.more).toBe(10);
  expect(approvalPreview(approval("save", { text: "x" })).kind).toBe("json");
});

it("puts waiting before working before ready in a counterpart's status", () => {
  const id = "c";
  expect(statusOf(id, [])).toEqual({ text: "Ready", tone: "idle" });
  const working = { counterpartId: id, conversationId: "1", title: "Review", state: "working" } as const;
  expect(statusOf(id, [working]).text).toBe("Working on Review");
  expect(statusOf(id, [working, { ...working, conversationId: "2", state: "waiting" }]).tone).toBe("waiting");
});

it("turns the personality dials into instructions", () => {
  expect(traitLines(undefined)).toEqual([]);
  expect(traitLines({ tone: 90, detail: 10, initiative: 50 })).toEqual([
    "Be direct. Lead with the problem.", "Keep answers short.", "Suggest next steps and wait for a yes.",
  ]);
});

it("marks a counterpart unread only for work finished after the owner last looked", () => {
  const recent = [{ counterpartId: "a", conversationId: "1", runId: "r", title: "Review", outcome: "done", finishedAt: 200 }] as const;
  expect(unread("a", [...recent], 100)).toBe(true);
  expect(unread("a", [...recent], 200)).toBe(false);
  expect(unread("b", [...recent], 0)).toBe(false);
});

it("sums up a counterpart's access for the composer in plain words", () => {
  const scoped = { id: "6f1c1c7e-8f0a-4f43-9d55-2f6e3f0f2a10", workspace: { root: "/work", access: "write" } } as CounterpartProfile;
  expect(accessSummary(undefined, null)).toBe("Asks before it writes");
  expect(accessSummary(scoped, "/work")).toBe("Reads your project · asks before writing");
  expect(accessSummary({ ...scoped, workspace: { root: "/work", access: "read" } }, "/work")).toBe("Reads your project · cannot write");
  expect(accessSummary(scoped, "/moved")).toBe("No file access");
});

it("finds settings by name or keyword, within their group", () => {
  expect(matching("").map(({ label }) => label)).toEqual(["This computer", "You", "This app"]);
  expect(matching("theme").flatMap(({ sections }) => sections.map(({ id }) => id))).toEqual(["appearance"]);
  expect(matching("you rules").flatMap(({ sections }) => sections.map(({ id }) => id))).toEqual(["you", "approvals"]);
  expect(matching("nothing like this")).toEqual([]);
});
