import { useEffect, useState } from "react";
import { SkeletonRows } from "./skeleton.tsx";
import { presets, type CounterpartProfile, type Spending } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { byModel, roundUp, spendingCsv, totalOf, type Total } from "../shared/spending.ts";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("en", { style: "currency", currency: "USD" });
const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const dayName = (day: string) => date.format(new Date(`${day}T12:00:00`));
const providers: Record<string, string> = { anthropic: "Anthropic", "openai-compatible": "OpenAI-compatible", codex: "ChatGPT subscription" };

/** "About $1.20", "Under $0.01", and "No price" when none of it has a known price. */
export function costText({ cost, unpriced, tokens }: Total): string {
  if (!tokens) return "$0.00";
  if (unpriced && !cost) return "No price";
  return `${cost > 0 && cost < 0.01 ? "Under $0.01" : `About ${money.format(cost)}`}${unpriced ? " + unpriced" : ""}`;
}

/** Tokens for each day: one bar a day, with the day under the pointer named above the chart. */
export function DailyChart({ spending }: { spending: Spending }) {
  const [shown, show] = useState<string>();
  const days = spending.days.map((day) => ({ day, total: totalOf(spending.rows.filter((row) => row.day === day)) }));
  const busiest = days.reduce((best, item) => item.total.tokens > best.total.tokens ? item : best);
  const top = roundUp(busiest.total.tokens);
  const named = days.find(({ day }) => day === shown) ?? busiest;
  return <div className="spend-chart">
    <p className="spend-readout"><strong>{dayName(named.day)}</strong>{shown ? "" : " (busiest day)"} · {compact.format(named.total.tokens)} tokens · {costText(named.total)}</p>
    <div className="spend-plot" role="img" onMouseLeave={() => show(undefined)}
      aria-label={`Tokens a day for ${days.length} days. The busiest was ${dayName(busiest.day)} with ${compact.format(busiest.total.tokens)}. The table below has every day.`}>
      <span className="spend-top">{compact.format(top)}</span>
      {days.map(({ day, total }) => <span key={day} className="spend-day" data-shown={day === named.day ? "" : undefined} onMouseEnter={() => show(day)}>
        <span style={{ height: `${total.tokens / top * 100}%` }} />
      </span>)}
    </div>
    <p className="spend-axis" aria-hidden="true"><span>{dayName(days[0]!.day)}</span><span>{dayName(days.at(-1)!.day)}</span></p>
    <details><summary>Every day as a table</summary>
      <table className="spend-table"><thead><tr><th scope="col">Day</th><th scope="col">Tokens</th><th scope="col">Estimated cost</th></tr></thead>
        <tbody>{days.filter(({ total }) => total.tokens).map(({ day, total }) => <tr key={day}><th scope="row">{dayName(day)}</th><td>{total.tokens.toLocaleString()}</td><td>{costText(total)}</td></tr>)}</tbody></table>
    </details>
  </div>;
}

/** What every counterpart used over the last month, and roughly what it cost. */
export function SpendingSection({ api }: { api: DesktopApi }) {
  const [spending, setSpending] = useState<Spending>();
  const [profiles, setProfiles] = useState<CounterpartProfile[]>([]);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    void Promise.all([api.spending(), api.counterparts()]).then(([used, people]) => {
      if (current) { setProfiles(people); setSpending(used); }
    }).catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load spending.")); });
    return () => { current = false; };
  }, [api]);
  const nameOf = (id: string) => profiles.find((profile) => profile.id === id)?.name ?? "A bot";

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([spendingCsv(spending!.rows, nameOf)], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `opendual-spending-${spending!.days.at(-1)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // the save window may stay open a while
  }

  const total = spending && totalOf(spending.rows);
  return <fieldset>
    <legend>Spending in the last 30 days</legend>
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    {!spending && !problem && <SkeletonRows rows={3} label="Loading spending" />}
    {total && !total.tokens && <p className="key-state">Nothing used yet. Tokens show here after your first message.</p>}
    {spending && total && total.tokens > 0 && <>
      <p className="spend-total"><strong>{total.cost ? costText(total) : `${compact.format(total.tokens)} tokens`}</strong><span>{compact.format(total.inputTokens)} tokens read · {compact.format(total.outputTokens)} written</span></p>
      <DailyChart spending={spending} />
      <table className="spend-table">
        <thead><tr><th scope="col">Bot</th><th scope="col">Model</th><th scope="col">Tokens</th><th scope="col">Estimated cost</th></tr></thead>
        <tbody>{byModel(spending.rows).map((row) => <tr key={`${row.counterpartId} ${row.service ?? row.provider} ${row.model}`}>
          <th scope="row">{nameOf(row.counterpartId)}</th><td>{row.model || "Not recorded"}<small>{presets.find(({ id }) => id === row.service)?.name ?? providers[row.provider] ?? row.provider}</small></td><td>{compact.format(row.tokens)}</td><td>{costText(row)}</td>
        </tr>)}</tbody>
      </table>
      <p className="settings-note">Estimated from Anthropic's list prices in December 2026, so your bill can differ. Shortening a long chat is not counted. Other providers and a ChatGPT subscription show tokens only.</p>
      <button type="button" className="button button-line" onClick={exportCsv}>Export as CSV</button>
    </>}
    <p className="settings-note">To cap one bot, set a daily limit in its profile.</p>
  </fieldset>;
}
