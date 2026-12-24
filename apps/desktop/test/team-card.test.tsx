import { askedTeam, automatedRequest, stepLabel } from "@opendual/conversation";
import type { StreamEvent, TeamPart } from "@opendual/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TeamParts } from "../src/renderer/team-card.tsx";

const id = "11111111-1111-4111-8111-111111111111";
const part: TeamPart = { runId: id, counterpartId: id, name: "Scout", conversationId: id, title: "Find trains to Pune", state: "waiting" };

it("lists who does what, and says when a part needs the owner", () => {
  const html = renderToStaticMarkup(<TeamParts parts={[part, { ...part, runId: "2", name: "Ledger", state: "failed" }]} profiles={[]} open={() => {}} />);
  expect(html.match(/<button/g)).toHaveLength(2);
  for (const text of ["Scout", "Find trains to Pune", "Needs your answer", "Ledger", "Not finished"]) expect(html).toContain(text);
});

it("puts a shared task in plain words, on both sides", () => {
  const input = { parts: [{ bot: "Scout", task: "a" }, { bot: "Ledger", task: "b" }, { bot: "Scout", task: "c" }] };
  const events = [{ runId: "run", data: { type: "harness.event", event: { type: "tool.call", tool: "ask_team", callId: "1", input } } }] as unknown as StreamEvent[];
  expect([askedTeam(events, "run"), askedTeam(events, "other")]).toEqual([true, false]);
  expect(stepLabel("ask_team", input)).toBe("Asked Scout and Ledger");
  expect(stepLabel("ask_team", { parts: [null] })).toBe("Asked a bot");
  expect(automatedRequest({ type: "team", runId: id, by: "Trips", task: "Find trains" }, "Find trains")).toBe("Trips asked for this: Find trains");
});
