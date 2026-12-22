import { useEffect, useState } from "react";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile } from "@opendual/protocol";
import type { AppConnection, DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { appRows, appSlug, withApp } from "./abilities.tsx";
import { appName } from "./app-name.ts";
import { SkeletonRows } from "./skeleton.tsx";

/** The bots that can be given an app: those whose job suits it first. */
export function botsFor(app: string, profiles: readonly CounterpartProfile[], suits: ReadonlyMap<string, readonly string[]>) {
  return profiles.filter((bot) => bot.id !== DEFAULT_COUNTERPART_ID && bot.status === "active")
    .map((bot) => ({ bot, suited: Boolean(suits.get(bot.templateId)?.some((name) => appSlug(name) === appSlug(app))) }))
    .sort((left, right) => Number(right.suited) - Number(left.suited));
}

/** Which bots may use one connected account, right where it was connected. */
export function AppBots({ api, account, name: which }: { api: DesktopApi; account: AppConnection; /** Set when the app has several accounts. */ name?: string }) {
  const [profiles, setProfiles] = useState<CounterpartProfile[]>();
  const [suits, setSuits] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const [saving, setSaving] = useState("");
  const [problem, setProblem] = useState("");
  const name = appName(account.app);

  useEffect(() => {
    let current = true;
    void api.counterparts().then((value) => { if (current) setProfiles(value); })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load your bots.")); });
    void api.templates().then((value) => { if (current) setSuits(new Map(value.map((item) => [item.id, item.suggestedApps]))); }).catch(() => {});
    return () => { current = false; };
  }, [api, account.id, account.alias]); // naming the account changes the bots that use it

  async function allow(bot: CounterpartProfile, on: boolean) {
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

  const bots = profiles && botsFor(account.app, profiles, suits);
  return <div className="app-bots">
    <h4>Bots that can use {which ?? "it"}</h4>
    <p className="settings-note">They can read, send and delete without asking. Your Dual always can.</p>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    {!bots && !problem && <SkeletonRows rows={2} compact label="Loading bots" />}
    {bots?.length === 0 && <p className="key-state">You have no bots yet. Add one from the sidebar.</p>}
    {bots?.map(({ bot, suited }) => <label className="grant" key={bot.id}>
      <span className="grant-text"><strong>{bot.name}</strong>{suited && <span>Suits this job</span>}</span>
      <input type="checkbox" role="switch" className="switch" aria-label={`Let ${bot.name} use ${name}${which ? ` ${which}` : ""}`} disabled={Boolean(saving)}
        checked={Boolean(bot.apps?.some((grant) => grant.account === account.id))} onChange={(event) => void allow(bot, event.target.checked)} />
    </label>)}
  </div>;
}
