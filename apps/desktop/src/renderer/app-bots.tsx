import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile } from "@opendual/protocol";
import type { AppConnection, DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { appRows, appSlug, withApp } from "./abilities.tsx";
import { accountName, appName } from "./app-name.ts";
import { SkeletonRows } from "./skeleton.tsx";

/** The bots that can be given an app: those whose job suits it first. */
export function botsFor(app: string, profiles: readonly CounterpartProfile[], suits: ReadonlyMap<string, readonly string[]>) {
  return profiles.filter((bot) => bot.id !== DEFAULT_COUNTERPART_ID && bot.status === "active")
    .map((bot) => ({ bot, suited: Boolean(suits.get(bot.templateId)?.some((name) => appSlug(name) === appSlug(app))) }))
    .sort((left, right) => Number(right.suited) - Number(left.suited));
}

/** Which bots may use a connected app, right where it was connected: a switch each, or one button per account when there are several. */
export function AppBots({ api, app, accounts, moves }: { api: DesktopApi; app: string; accounts: AppConnection[]; /** Changes when bots were given another account. */ moves: number }) {
  const [profiles, setProfiles] = useState<CounterpartProfile[]>();
  const [suits, setSuits] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const [saving, setSaving] = useState("");
  const [problem, setProblem] = useState("");
  const name = appName(app);
  const known = accounts.map(({ id, alias }) => `${id} ${alias}`).join("\n");

  useEffect(() => {
    let current = true;
    void api.counterparts().then((value) => { if (current) setProfiles(value); })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load your bots.")); });
    void api.templates().then((value) => { if (current) setSuits(new Map(value.map((item) => [item.id, item.suggestedApps]))); }).catch(() => {});
    return () => { current = false; };
  }, [api, known, moves]); // naming an account changes the bots that use it, too

  async function allow(bot: CounterpartProfile, account: AppConnection, on: boolean) {
    if (saving) return; // the controls stay focusable meanwhile, so the keyboard keeps its place
    setSaving(bot.id);
    setProblem("");
    try {
      const row = appRows([account], [])[0]!;
      const saved = await api.updateCounterpart(bot.id, { revision: bot.revision, apps: withApp(bot.apps ?? [], row, on ? "write" : "none") });
      setProfiles((list) => list?.map((item) => item.id === saved.id ? saved : item));
    } catch (error) {
      setProblem(errorText(error, `Could not change ${bot.name}.`));
      await api.counterparts().then(setProfiles, () => {}); // it may have changed elsewhere
    } finally {
      setSaving("");
    }
  }

  const bots = profiles && botsFor(app, profiles, suits);
  const uses = (bot: CounterpartProfile, account: AppConnection) => Boolean(bot.apps?.some((grant) => grant.account === account.id));
  const only = accounts.length === 1 ? accounts[0] : undefined;
  return <div className="app-bots">
    <h4>Bots</h4>
    <p className="settings-note">{only ? "Bots you turn on" : "Pick the accounts each bot can use. They"} can read, send and delete without asking. Your Dual always can.</p>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    {!bots && !problem && <SkeletonRows rows={2} compact label="Loading bots" />}
    {bots?.length === 0 && <p className="key-state">You have no bots yet. Add one from the sidebar.</p>}
    {bots?.map(({ bot, suited }) => {
      const text = <span className="grant-text"><strong>{bot.name}</strong>{suited && <span>Suits this job</span>}</span>;
      return only ? <label className="grant" key={bot.id}>{text}
        <input type="checkbox" role="switch" className="switch" aria-label={`Let ${bot.name} use ${name}`} aria-disabled={Boolean(saving)}
          checked={uses(bot, only)} onChange={(event) => void allow(bot, only, event.target.checked)} />
      </label> : <div className="grant" role="group" aria-label={bot.name} key={bot.id}>{text}
        <span className="account-picks">{accounts.map((account) => {
          const on = uses(bot, account);
          return <button type="button" key={account.id} className="account-pick" aria-pressed={on} aria-label={`Let ${bot.name} use ${name}, ${accountName(account)}`}
            title={accountName(account)} aria-disabled={Boolean(saving)} onClick={() => void allow(bot, account, !on)}><Check aria-hidden="true" /><span>{accountName(account)}</span></button>;
        })}</span>
      </div>;
    })}
  </div>;
}
