import { expect, it } from "vitest";
import { aboutOpenDual, promptSections, promptText, SECTION_CHARS, withRun } from "../src/prompt.ts";

it("builds the sections in a fixed order, leaves out empty ones and cuts an oversized one with a marker", () => {
  const sections = promptSections({ identity: "Be brief.", owner: { name: "Ana", timeZone: "Europe/Ljubljana" }, profile: "", platform: "linux" });
  expect(sections.map(({ id }) => id)).toEqual(["identity", "about", "owner"]);
  expect(promptText(sections)).toBe(`Be brief.\n\n${aboutOpenDual("linux")}\n\nThe owner is Ana. Their time zone is Europe/Ljubljana.`);
  expect(aboutOpenDual("linux")).toContain("own computer (Linux)");

  const long = promptSections({ identity: "x".repeat(SECTION_CHARS + 5), profile: "Metric units." });
  expect(long[0]!.text).toBe(`${"x".repeat(SECTION_CHARS)}\n[5 more characters cut]`);
  expect(long.at(-1)).toEqual({ id: "profile", label: "Owner profile", text: "# Owner profile\nMetric units." });

  const run = withRun(withRun(sections, "First note."), "Scheduled draft.");
  expect(run.filter(({ id }) => id === "run")).toEqual([{ id: "run", label: "This run", text: "Scheduled draft." }]);
  expect(promptText(run).endsWith("\n\nScheduled draft.")).toBe(true);
});
