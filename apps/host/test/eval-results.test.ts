import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evalRunsSchema } from "@opendual/protocol";
import { expect, it } from "vitest";
import { evalRecorder, readEvalRuns } from "../src/eval-results.ts";

it("keeps every run and reads them back newest first", async () => {
  const dir = await mkdtemp(join(tmpdir(), "opendual-evals-"));
  try {
    const path = join(dir, "evals.sqlite");
    expect(readEvalRuns(path)).toEqual([]);
    const attempt = { scenario: "vps", attempt: 1, passed: false, score: 0.5, tokens: 5000, failures: ["reply asks 3 questions"], reasons: ["Menu of options."], reply: "Two options…" };
    for (const [id, at, label] of [["a", 1, null], ["b", 2, "prompt v2"]] as const) {
      const recorder = evalRecorder(path, { id, at, model: "codex:default", judge: null, rubric: "reply-v1", label });
      recorder.record(attempt);
      recorder.record({ ...attempt, attempt: 2, passed: true, score: null, failures: [], reasons: [] });
      recorder.close();
    }
    const runs = evalRunsSchema.parse(readEvalRuns(path));
    expect(runs.map(({ id, label }) => [id, label])).toEqual([["b", "prompt v2"], ["a", null]]);
    expect(runs[1]!.results).toEqual([attempt, { ...attempt, attempt: 2, passed: true, score: null, failures: [], reasons: [] }]);
    expect(readEvalRuns(path, 1)).toHaveLength(1);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
