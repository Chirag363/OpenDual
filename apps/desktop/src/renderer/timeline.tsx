import { useState } from "react";
import { X } from "lucide-react";
import type { Run } from "@opendual/protocol";
import { describeEvent, words, type Thread } from "@opendual/conversation";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const isDetailEvent = (row: { title: string; detail?: string }) =>
  row.title === "Message queued"
  || row.title === "Run started"
  || row.title === "Allowed"
  || row.title === "Finished"
  || row.detail === "Tool requested"
  || row.detail === "Tool finished";

function EventItems({ rows }: { rows: { seq: number; at: number; title: string; detail?: string; tone?: string }[] }) {
  return <ol className="timeline-list">
    {rows.map((row) => <li key={row.seq} data-tone={row.tone}>
      <span className="track-dot" aria-hidden="true" />
      <div><h3>{row.title}</h3>{row.detail && <p>{row.detail}</p>}<time dateTime={new Date(row.at).toISOString()}>{timeFormat.format(row.at)}</time></div>
    </li>)}
  </ol>;
}

export function Timeline({ thread, close }: { thread: Thread; close?: () => void }) {
  const [selection, select] = useState<string | null>(null);
  const run = thread.runs.find(({ id }) => id === selection) ?? thread.runs.at(-1);
  const rows = thread.events.flatMap((event) => {
    if (event.runId !== run?.id) return [];
    const row = describeEvent(event);
    return row ? [{ ...row, seq: event.seq, at: event.at }] : [];
  });
  const mainRows = rows.filter((row) => !isDetailEvent(row));
  const detailRows = rows.filter((row) => isDetailEvent(row));
  return (
    <div className="timeline">
      {close && <header className="timeline-heading"><h2>Run timeline</h2><button type="button" className="icon-button" aria-label="Hide run timeline" onClick={close}><X aria-hidden="true" /></button></header>}
      {run ? <>
        {thread.runs.length > 1 && <label className="run-select"><span className="sr-only">Run</span>
          <select value={selection ?? ""} onChange={(event) => select(event.target.value || null)}>
            <option value="">Latest run</option>
            {[...thread.runs].reverse().map((item) => <option key={item.id} value={item.id}>{runLabel(item)}</option>)}
          </select>
        </label>}
        <div className="run-summary"><span aria-hidden="true" className={`dot ${run.outcome === "done" || run.status === "running" ? "dot-green" : ""}`} />{words(run.outcome ?? run.status)}</div>
        <div className="timeline-scroll">
          {mainRows.length > 0 && <EventItems rows={mainRows} />}
          {!rows.length && <p className="timeline-empty">Nothing recorded for this run</p>}
          {detailRows.length > 0 && <details className="timeline-details" key={`${run.id} ${mainRows.length > 0}`} open={!mainRows.length}>
            <summary>{mainRows.length ? "More steps" : "Steps"} ({detailRows.length})</summary>
            <EventItems rows={detailRows} />
          </details>}
        </div>
      </> : <p className="timeline-empty">No runs yet</p>}
    </div>
  );
}

function runLabel(run: Run): string {
  return `${timeFormat.format(run.createdAt)} · ${words(run.outcome ?? run.status)}`;
}
