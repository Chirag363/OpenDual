import { DEFAULT_COUNTERPART_ID } from "@opendual/protocol";
import { expect, it } from "vitest";
import { dualGroups, nearestChoice, voiceChoices } from "../src/index.ts";

const coding = { id: "a1", name: "Coding" };
const people = [{ id: "bot", areaId: coding.id }, { id: DEFAULT_COUNTERPART_ID }, { id: "old" }, { id: "lost", areaId: "gone" }];

it("puts the Dual first, skips empty areas and loses no bot", () => {
  const shown = (dual: Parameters<typeof dualGroups>[1]) => dualGroups(people, dual).map(({ label, items }) => [label, ...items.map(({ id }) => id)]);
  expect(shown({ title: "Engineer", areas: [{ id: "b2", name: "Planning" }, coding] }))
    .toEqual([["Your Dual", DEFAULT_COUNTERPART_ID], ["Coding", "bot"], ["Other bots", "old", "lost"]]);
  expect(shown(null)).toEqual([["Your Dual", DEFAULT_COUNTERPART_ID], ["Bots", "bot", "old", "lost"]]);
});

it("shows any saved dial value as its nearest choice", () => {
  const { options } = voiceChoices[0]!;
  expect([0, 34, 50, 70, 100].map((value) => nearestChoice(options, value))).toEqual([20, 20, 50, 85, 85]);
});
