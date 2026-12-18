import { Fragment, useEffect, useState } from "react";
import type { EvalRuns } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";

type Run = EvalRuns[number];
/** The newest runs shown side by side. */
const COLUMNS = 6;
const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** How one case did in one run: attempts passed, and the judge's mean score when it judged. */
export function caseSummary(run: Run, scenario: string) {
  const attempts = run.results.filter((result) => result.scenario === scenario);
  const scores = attempts.flatMap(({ score }) => score === null ? [] : [score]);
  return {
    attempts, passed: attempts.filter(({ passed }) => passed).length,
    score: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
  };
}

/** Rows: every case, columns: the newest runs, so a change in a prompt or model shows as a change across a row. */
export function EvalTable({ runs, picked, pick }: { runs: EvalRuns; picked?: string; pick(key: string): void }) {
  const shown = runs.slice(0, COLUMNS);
  const scenarios = [...new Set(shown.flatMap(({ results }) => results.map(({ scenario }) => scenario)))].sort();
  return <table className="spend-table eval-table">
    <thead><tr><th scope="col">Case</th>{shown.map((run) => <th key={run.id} scope="col">
      {run.label ?? when.format(run.at)}<small>{run.model}{run.label ? ` · ${when.format(run.at)}` : ""}</small>
    </th>)}</tr></thead>
    <tbody>{scenarios.map((scenario) => <tr key={scenario}><th scope="row">{scenario}</th>{shown.map((run) => {
      const { attempts, passed, score } = caseSummary(run, scenario);
      const key = `${run.id}/${scenario}`;
      if (!attempts.length) return <td key={key}>–</td>;
      const tone = passed === attempts.length ? "pass" : passed ? "some" : "fail";
      return <td key={key}><button type="button" className="eval-cell" data-tone={tone} aria-pressed={picked === key} onClick={() => pick(key)}>
        {passed}/{attempts.length}{score === null ? "" : <small>judge {score.toFixed(2)}</small>}
      </button></td>;
    })}</tr>)}</tbody>
  </table>;
}

export function EvalsSection({ api }: { api: DesktopApi }) {
  const [runs, setRuns] = useState<EvalRuns>();
  const [problem, setProblem] = useState("");
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    let current = true;
    void api.evals().then((value) => { if (current) setRuns(value); }, (error: unknown) => { if (current) setProblem(errorText(error, "Could not load eval runs.")); });
    return () => { current = false; };
  }, [api]);
  const [runId, scenario] = picked?.split("/") ?? [];
  const run = runs?.find(({ id }) => id === runId);
  const detail = run && scenario ? caseSummary(run, scenario).attempts : [];
  return <fieldset>
    <legend>Evals</legend>
    <p className="settings-note">How your Dual did on the behaviour cases, newest run first. Every run is kept; pick a cell to see its replies and why it passed or failed.</p>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    {!runs && !problem && <p className="settings-note" role="status">Loading…</p>}
    {runs?.length === 0 && <p className="settings-note">No eval runs yet. In the OpenDual folder, run <code>OPENDUAL_EVAL_LIVE=1 pnpm eval:host --live</code>.</p>}
    {runs && runs.length > 0 && <EvalTable runs={runs} picked={picked} pick={(key) => setPicked(key === picked ? undefined : key)} />}
    {runs && runs.length > COLUMNS && <p className="settings-note">Showing the newest {COLUMNS} of {runs.length} runs.</p>}
    {detail.map((attempt) => <Fragment key={attempt.attempt}>
      <h4 className="eval-attempt">{scenario}, attempt {attempt.attempt}: {attempt.passed ? "passed" : "failed"}{attempt.score === null ? "" : `, judge ${attempt.score}`}</h4>
      {[...attempt.failures, ...attempt.reasons].length > 0 && <ul className="eval-notes">{[...attempt.failures, ...attempt.reasons].map((note) => <li key={note}>{note}</li>)}</ul>}
      {attempt.reply && <pre className="status-report">{attempt.reply}</pre>}
    </Fragment>)}
  </fieldset>;
}
