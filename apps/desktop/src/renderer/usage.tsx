import { useEffect, useState } from "react";
import { limitName, resetText, tokensText } from "@opendual/conversation";
import type { ServiceUsage } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { Logo } from "./logo.tsx";
import { SkeletonRows } from "./skeleton.tsx";

/** One service: its limits as bars, its credits, and what OpenDual used of it. */
export function UsageCard({ usage, now }: { usage: ServiceUsage; now: number }) {
  return <article className="usage-card">
    <div className="usage-head"><Logo id={usage.id} name={usage.name} /><strong>{usage.name}</strong></div>
    {usage.limits.map((limit, index) => {
      const name = limitName(limit.minutes);
      return <div className="usage-limit" key={index}>
        <p><span>{name}</span><span>{Math.round(limit.usedPercent)}% used</span></p>
        <meter min={0} max={100} high={80} value={limit.usedPercent} aria-label={name} />
        {limit.resetsAt !== null && <small>{resetText(limit.resetsAt, now)}</small>}
      </div>;
    })}
    {usage.amounts.length > 0 && <dl className="usage-amounts">{usage.amounts.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {usage.note && <p className="settings-note">{usage.note}</p>}
    <p className="settings-note">OpenDual: {tokensText(usage.tokens)}</p>
  </article>;
}

/** What is left of every AI service that is set up, read when the page opens and on Refresh. */
export function UsageSection({ api }: { api: DesktopApi }) {
  const [usage, setUsage] = useState<ServiceUsage[] | null>();
  const [problem, setProblem] = useState("");
  const [asked, setAsked] = useState(0);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let current = true;
    setBusy(true);
    setProblem("");
    void api.serviceUsage().then((items) => { if (current) setUsage(items); })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load usage.")); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [api, asked]);
  return <fieldset>
    <legend>What is left</legend>
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    {usage === undefined && !problem && <SkeletonRows rows={2} label="Loading usage" />}
    {usage === null && <p className="key-state">This server is older than the app, so it cannot show usage. Update OpenDual there.</p>}
    {usage?.map((item) => <UsageCard key={item.id} usage={item} now={Date.now()} />)}
    {usage?.some(({ limits }) => limits.length) && <p className="settings-note">A plan's limits count everything you use it for, not only OpenDual.</p>}
    {usage !== null && <button type="button" className="button button-line" disabled={busy} onClick={() => setAsked((times) => times + 1)}>{busy ? "Checking…" : "Refresh"}</button>}
  </fieldset>;
}
