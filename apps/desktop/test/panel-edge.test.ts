import { expect, it } from "vitest";
import { panelWidthOf } from "../src/renderer/panel-edge.tsx";

it("keeps the panel at a usable width whatever was saved", () => {
  expect([null, "", "junk", "700.4", "10", "99999"].map(panelWidthOf)).toEqual([400, 400, 400, 700, 392, 1600]);
});
