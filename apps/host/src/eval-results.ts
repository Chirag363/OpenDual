// Live behaviour eval results, kept in evals.sqlite beside the host's own database. The eval command writes it; the
// host only reads it, so a run never touches the owner's chats and no run replaces another.
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { EvalRuns } from "@opendual/protocol";

type EvalRun = EvalRuns[number];

/** The screen can read while a run writes: each waits for the other instead of failing. */
const BUSY_MS = 5_000;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS eval_runs (
    id TEXT PRIMARY KEY, at INTEGER NOT NULL, model TEXT NOT NULL, judge TEXT, rubric TEXT NOT NULL, label TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS eval_results (
    run_id TEXT NOT NULL REFERENCES eval_runs(id), scenario TEXT NOT NULL, attempt INTEGER NOT NULL,
    passed INTEGER NOT NULL, score REAL, tokens INTEGER NOT NULL, failures TEXT NOT NULL, reasons TEXT NOT NULL, reply TEXT NOT NULL,
    PRIMARY KEY (run_id, scenario, attempt)
  ) STRICT;
`;

/** Opens evals.sqlite for writing one run: the run first, then each attempt as it finishes. */
export function evalRecorder(path: string, run: Omit<EvalRun, "results">) {
  const db = new DatabaseSync(path, { timeout: BUSY_MS });
  db.exec(SCHEMA);
  db.prepare("INSERT INTO eval_runs (id, at, model, judge, rubric, label) VALUES (?, ?, ?, ?, ?, ?)")
    .run(run.id, run.at, run.model, run.judge, run.rubric, run.label);
  const insert = db.prepare("INSERT INTO eval_results VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  return {
    record(result: EvalRun["results"][number]): void {
      insert.run(run.id, result.scenario, result.attempt, result.passed ? 1 : 0, result.score, result.tokens,
        JSON.stringify(result.failures), JSON.stringify(result.reasons), result.reply);
    },
    close: () => db.close(),
  };
}

/** The newest runs first; none when no eval has run on this computer. */
export function readEvalRuns(path: string, limit = 50): EvalRuns {
  if (!existsSync(path)) return [];
  const db = new DatabaseSync(path, { readOnly: true, timeout: BUSY_MS });
  try {
    const runs = db.prepare("SELECT * FROM eval_runs ORDER BY at DESC LIMIT ?").all(limit);
    const results = db.prepare("SELECT * FROM eval_results WHERE run_id = ? ORDER BY scenario, attempt");
    return runs.map((run) => ({
      id: String(run.id), at: Number(run.at), model: String(run.model), judge: run.judge === null ? null : String(run.judge),
      rubric: String(run.rubric), label: run.label === null ? null : String(run.label),
      results: results.all(String(run.id)).map((row) => ({
        scenario: String(row.scenario), attempt: Number(row.attempt), passed: row.passed === 1, score: row.score === null ? null : Number(row.score),
        tokens: Number(row.tokens), failures: JSON.parse(String(row.failures)) as string[], reasons: JSON.parse(String(row.reasons)) as string[],
        reply: String(row.reply),
      })),
    }));
  } finally {
    db.close();
  }
}
