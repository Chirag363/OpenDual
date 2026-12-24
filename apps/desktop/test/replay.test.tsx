import { renderToStaticMarkup } from "react-dom/server";
import type { StreamEvent } from "@opendual/protocol";
import { expect, it } from "vitest";
import { ReplayView } from "../src/renderer/replay.tsx";
import { hasReplay } from "../src/renderer/work-steps.tsx";

it("shows each step with its picture, or why there is none", () => {
  const steps = [{ at: 0, did: "Clicked “Reports”", site: "shop.example", picture: "0.jpg" }, { at: 1, did: "Opened mail.example", site: "mail.example", missing: "private" as const }];
  const view = (index: number, jpeg?: string) => renderToStaticMarkup(<ReplayView steps={steps} index={index} jpeg={jpeg} playing={false} go={() => {}} play={() => {}} />);
  for (const text of ["Clicked “Reports”", "shop.example", "data:image/jpeg;base64,eA==", "1 of 2"]) expect(view(0, "eA==")).toContain(text);
  expect(view(1)).toContain("No picture: the page showed a password");
});

it("offers a replay only for a task that used the browser", () => {
  const event = (tool: string) => ({ runId: "run", data: { type: "harness.event", event: { type: "tool.call", callId: "a", tool, input: {} } } }) as unknown as StreamEvent;
  expect(hasReplay([event("browser_click")], "run")).toBe(true);
  expect(hasReplay([event("browser_click")], "other")).toBe(false);
  expect(hasReplay([event("browser_file"), event("web_search")], "run")).toBe(false);
});
