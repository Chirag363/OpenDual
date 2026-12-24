import { useEffect, useState } from "react";
import { keepLimits, limitName, resetText, tokensText, usageDetail, usageLow, usageNow } from "@opendual/conversation";
import type { ServiceUsage } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { totalOf } from "../shared/spending.ts";
import { Logo } from "./logo.tsx";
import { SkeletonRows } from "./skeleton.tsx";
import { costText } from "./spending.tsx";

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

/** What is left of the service this chat uses, beside the message box. The full page is one press away. */
export function UsageNow({ usage, cost, open }: { usage: ServiceUsage; cost?: string; open: () => void }) {
  return <button type="button" className={`composer-usage ${usageLow(usage) ? "composer-usage-low" : ""}`} title={`${usage.name}\n${usageDetail(usage, Date.now(), cost)}`}
    aria-label={`${usage.name}: ${usageNow(usage, cost)}. Open usage`} onClick={open}>{usageNow(usage, cost)}</button>;
}

const USAGE_MS = 5 * 60_000;
/** Reads one service's usage when a chat opens, when its work starts or ends, and every few minutes in between. */
export function ComposerUsage({ api, service, working, open }: { api: DesktopApi; service: string; working: boolean; open: () => void }) {
  const [shown, setShown] = useState<{ usage: ServiceUsage; cost?: string }>();
  useEffect(() => {
    let current = true;
    const read = async () => {
      const usage = (await api.serviceUsage(service))?.find(({ id }) => id === service);
      if (!usage) return;
      const { days, rows } = usage.limits.length ? { days: [], rows: [] } : await api.spending();
      const today = totalOf(rows.filter((row) => row.day === days.at(-1) && (row.service ?? row.provider) === service));
      if (current) setShown((last) => ({ usage: keepLimits(last?.usage, usage), ...(today.cost > 0 && { cost: costText(today) }) }));
    };
    // A read that fails keeps the last numbers for this service; the Usage page says what went wrong.
    const attempt = () => void read().catch(() => {});
    attempt();
    const timer = setInterval(attempt, USAGE_MS);
    return () => { current = false; clearInterval(timer); };
  }, [api, service, working]);
  return shown?.usage.id === service ? <UsageNow {...shown} open={open} /> : null;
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
