import { CONTINUE_TEXT, DAILY_LIMIT, type Run } from "@opendual/protocol";
import { expect, it } from "vitest";
import { canContinue, endingText, timeLeft } from "../src/index.ts";

const run: Run = {
  id: "r", conversationId: "c", status: "finished", lane: "normal", origin: { type: "message" }, createdAt: 1, startedAt: 1, finishedAt: 2,
  outcome: "budget", error: null,
};
const worked = { messages: [{ id: 1, conversationId: "c", runId: "r", role: "assistant" as const, text: "Half done.", createdAt: 1 }], events: [] };

it("offers to continue only unfinished work the owner asked for", () => {
  expect(canContinue(worked, run)).toBe(true);
  expect(canContinue(worked, { ...run, outcome: "interrupted" })).toBe(true);
  expect(canContinue({ messages: [], events: [] }, run)).toBe(false);
  expect(canContinue(worked, { ...run, outcome: "done" })).toBe(false);
  expect(canContinue(worked, { ...run, outcome: "stopped" })).toBe(false);
  const scheduled = (origin: object) => canContinue(worked, { ...run, origin: { type: "schedule", kind: "cron", ...origin } as Run["origin"] });
  expect([scheduled({ actions: true }), scheduled({}), scheduled({ actions: true, saves: true }), scheduled({ kind: "follow_up" })]).toEqual([true, false, false, false]);
  expect(canContinue(worked, { ...run, error: DAILY_LIMIT })).toBe(false);
  // Pressed again after an attempt that never reached the model.
  expect(canContinue({ messages: [{ ...worked.messages[0]!, role: "user", text: CONTINUE_TEXT }], events: [] }, { ...run, outcome: "provider_error" })).toBe(true);
  expect(canContinue(worked, { ...run, origin: { type: "connector", app: "gmail", event: "new_email" } })).toBe(false);
});

it("says how a request ended and how long is left in plain words", () => {
  expect([endingText("budget"), endingText("stopped"), endingText("host_error"), endingText(null)]).toEqual(["Paused", "Stopped by you", "Host error", "Finished"]);
  expect([timeLeft(65), timeLeft(3599), timeLeft(86_399)]).toEqual(["1:05", "59:59", "23 h"]);
});
