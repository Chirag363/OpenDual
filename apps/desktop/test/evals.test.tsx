import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { EvalRuns } from "@opendual/protocol";
import { caseSummary, EvalTable } from "../src/renderer/evals.tsx";

const attempt = { scenario: "vps", attempt: 1, passed: true, score: 1, tokens: 10, failures: [], reasons: [], reply: "" };
const runs: EvalRuns = [
  { id: "new", at: Date.UTC(2026, 11, 18), model: "codex:default", judge: "codex:default", rubric: "reply-v1", label: "prompt v2",
    results: [attempt, { ...attempt, attempt: 2, passed: false, score: 0 }, { ...attempt, scenario: "mail", score: null }] },
  { id: "old", at: Date.UTC(2026, 11, 17), model: "codex:default", judge: null, rubric: "reply-v1", label: null, results: [{ ...attempt, passed: false, score: null }] },
];

it("sums each case's attempts per run", () => {
  expect(caseSummary(runs[0]!, "vps")).toMatchObject({ passed: 1, score: 0.5 });
  expect(caseSummary(runs[0]!, "mail")).toMatchObject({ passed: 1, score: null });
  expect(caseSummary(runs[1]!, "mail").attempts).toEqual([]);
});

it("puts runs side by side, one row a case", () => {
  const html = renderToStaticMarkup(<EvalTable runs={runs} picked="new/vps" pick={() => {}} />);
  expect(html.match(/<tr>/g)).toHaveLength(3);
  expect(html).toContain("prompt v2");
  expect(html).toMatch(/data-tone="some" aria-pressed="true">1\/2<small>judge 0.50<\/small>/);
  expect(html).toMatch(/data-tone="fail" aria-pressed="false">0\/1</);
  expect(html).toContain("<td>–</td>");
});
