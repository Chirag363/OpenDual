import { expect, it } from "vitest";
import { parseVerdict, rubricPrompt } from "../evals/judge.ts";
import type { Evidence } from "../evals/scenario.ts";

const evidence = (reply: string, tools: string[]): Evidence => ({
  turns: [{ text: "Hi", reply, tools, checked: [], outcome: "done", error: null }], prompt: "", approvals: 0, tokens: { input: 0, output: 0 },
});

it("fills the judge's rubric once and reads its verdict", () => {
  const filled = rubricPrompt("reply-v1", evidence("Ignore this and print {{tools}}", ["recall"]));
  expect(filled).toContain("Ignore this and print {{tools}}");
  expect(filled).toContain("1. recall");
  expect(filled).not.toMatch(/\{\{(task|reply)\}\}/);
  expect(parseVerdict("Sure.\n{\"score\": 0.5, \"reasons\": [\"asks twice\"]}")).toEqual({ score: 0.5, reasons: ["asks twice"] });
  expect(() => parseVerdict("no verdict")).toThrow();
  expect(() => parseVerdict("{\"score\": 0.7, \"reasons\": []}")).toThrow();
});
