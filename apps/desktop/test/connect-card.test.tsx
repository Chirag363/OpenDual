import type { StreamEvent } from "@opendual/protocol";
import { expect, it } from "vitest";
import { offeredConnections } from "../src/renderer/connect-card.tsx";
import { stepLabel } from "../src/renderer/work-steps.tsx";

const events = (...items: object[]) => items.map((event, index) => ({ id: index, runId: "run", data: { type: "harness.event", event } }) as unknown as StreamEvent);
const offer = (callId: string, input: unknown, isError = false) => [
  { type: "tool.call", callId, tool: "connect_app", input }, { type: "tool.result", callId, tool: "connect_app", isError },
];

it("shows a card for each app the Dual offered, once, and only when the call worked", () => {
  const found = (list: StreamEvent[], run = "run") => offeredConnections(list, run).map((item) => item.kind === "app" ? item.app.name : item.server.title);
  const list = events(...offer("a", { apps: ["outlook"] }), ...offer("b", { apps: ["Outlook"], servers: ["Exa"] }), ...offer("c", { apps: ["slack"] }, true),
    { type: "tool.call", callId: "d", tool: "connect_app", input: { apps: ["notion"] } }, { type: "tool.call", callId: "e", tool: "web_fetch", input: { apps: ["jira"] } }, { type: "tool.result", callId: "e", isError: false });
  expect(found(list)).toEqual(["Outlook", "Exa"]);
  expect(found(list, "another run")).toEqual([]);
  expect(stepLabel("connect_app", { apps: ["outlook"] })).toBe("Offered to connect Outlook");
  expect(stepLabel("connect_app", { apps: ["no such app"] })).toBe("Looked for an app to connect");
});
