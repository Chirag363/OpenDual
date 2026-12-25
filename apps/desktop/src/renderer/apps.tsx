import { useEffect, useId, useRef, useState } from "react";
import { SkeletonRows } from "./skeleton.tsx";
import { ChevronDown, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Logo } from "./logo.tsx";
import { AppBots } from "./app-bots.tsx";
import { appGroups, catalogApps, findApps, popularApps, type CatalogApp } from "@opendual/protocol/app-catalog";
import { accountName, appName } from "./app-name.ts";
import { needsSignIn, useAppSignIn } from "./app-sign-in.ts";
import { sameLogin } from "@opendual/protocol";
import type { AppConnection, AppsState, AppToolClass, AppToolSetting, DesktopApi } from "../shared/bridge.ts";
import { errorText as message } from "../shared/model-setup.ts";

const POPULAR = "Popular";

/** Apps the Dual can use: pick one, sign in through the browser, done. */
export function AppsSection({ api, server }: { api: DesktopApi; server?: string }) {
  const [state, setState] = useState<AppsState>();
  const [key, setKey] = useState("");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(POPULAR);
  /** What Composio's own search answered, and to which words. No apps: it could not be asked. */
  const [looked, setLooked] = useState<{ query: string; apps?: CatalogApp[] }>();
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [askedFor, setAskedFor] = useState("");
  const keyInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let current = true;
    void api.apps().then((value) => { if (current) setState(value); }).catch((error: unknown) => {
      if (current) setProblem(message(error, "Could not read your apps."));
    });
    return () => { current = false; };
  }, [api]);

  const signIn = useAppSignIn(api, setState);

  async function act(id: string, action: () => Promise<void>, fallback: string) {
    setBusy(id);
    setProblem("");
    try {
      await action();
      return true;
    } catch (error) {
      setProblem(message(error, fallback));
      return false;
    } finally {
      setBusy("");
    }
  }

  const hasKey = Boolean(state && state.key.source !== "missing");
  const ready = hasKey && !state?.error;
  const live = state?.connections.filter((item) => item.status === "ACTIVE" || needsSignIn(item)) ?? [];
  const wanted = query.trim();

  // Composio's own search adds apps that are newer than the list here.
  useEffect(() => {
    if (!ready || wanted.length < 2) return;
    let current = true;
    const timer = setTimeout(() => void api.searchApps(wanted).then((found) => {
      if (current) setLooked({ query: wanted, apps: found.filter(({ slug }) => !catalogApps.has(slug)).map(({ slug, name, description }) => ({ slug, name, about: description })) });
    }).catch(() => { if (current) setLooked({ query: wanted }); }), 400); // the list here still answers
    return () => { current = false; clearTimeout(timer); };
  }, [api, ready, wanted]);

  function connect(app: CatalogApp, name?: string) {
    if (!ready) {
      setAskedFor(app.name);
      keyInput.current?.focus();
      return;
    }
    void signIn.start(app.slug, undefined, name);
  }

  const saveKey = () => void act("key", async () => {
    setState(await api.saveAppsKey(key));
    setKey("");
    setAskedFor("");
  }, "Could not save the key.");

  const connected = [...new Set(live.map((item) => item.app))].map((slug): CatalogApp => catalogApps.get(slug) ?? { slug, name: appName(slug), about: "" });
  const answer = looked?.query === wanted ? looked : undefined;
  const searching = ready && wanted.length >= 2 && !answer;
  const found = [...findApps(wanted), ...answer?.apps ?? []];
  const others = (wanted ? found : group === POPULAR ? popularApps.map((slug) => catalogApps.get(slug)!) : appGroups.find(({ label }) => label === group)!.apps)
    .filter(({ slug }) => !live.some((item) => item.app === slug));
  const mine = wanted ? connected.filter(({ slug, name }) => found.some((app) => app.slug === slug) || name.toLowerCase().includes(wanted.toLowerCase())) : connected;

  const card = (app: CatalogApp) => <AppCard key={app.slug} app={app} busy={busy === app.slug || signIn.starting === app.slug} waiting={signIn.waiting === app.slug}
    blocked={!state || (hasKey && !ready)} connect={() => connect(app)} />;
  const row = (app: CatalogApp) => <ConnectedApp key={app.slug} api={api} app={app} connections={live.filter((item) => item.app === app.slug)}
    busy={busy === app.slug || signIn.starting === app.slug || signIn.changing(app.slug) || !ready} waiting={signIn.waiting === app.slug} moves={signIn.moves}
    fresh={signIn.done && !signIn.done.again && signIn.done.account.app === app.slug ? signIn.done.account.id : undefined}
    connect={(name) => connect(app, name)} rename={(account, name) => act(app.slug, async () => setState(await api.nameAppAccount({ account: account.id, name })), "Could not save the name.")}
    again={(from) => void signIn.start(app.slug, from)} move={(to, from) => void act(app.slug, async () => { await signIn.move(to, from); }, `Could not move your bots to ${app.name}.`)}
    join={(keep, spares) => void act(app.slug, async () => { await signIn.merge(keep, spares, `${keep.identity} is one account now. Your bots keep their access.`); }, `Could not join the ${app.name} accounts.`)}
    remove={(account) => void act(app.slug, async () => setState(await signIn.remove(account)), `Could not remove ${app.name}.`)} />;

  return (
    <div className="apps">
      <fieldset>
        <legend>Apps</legend>
        {server && <p className="settings-note">These are {server}'s own apps{!api.signOut && ", separate from this computer's"}.</p>}
        <p className="settings-note">Sign in once, then choose which bots can use it.</p>
        <label className="settings-search catalog-search"><Search aria-hidden="true" />
          <input type="search" aria-label="Search apps" placeholder={`Search ${catalogApps.size} apps, for example Dropbox`} maxLength={100} value={query}
            onChange={(event) => setQuery(event.target.value)} /></label>

        {state && !hasKey && <div className={`setup-card ${askedFor ? "setup-card-asked" : ""}`}>
          <h4>{askedFor ? `One step before connecting ${askedFor}` : "Turn on apps"}</h4>
          <p>Apps connect through Composio, which keeps your sign-ins so the model never sees them. Paste your Composio API key once.</p>
          <div className="key-row">
            <input ref={keyInput} type="password" aria-label="Composio API key" autoComplete="off" placeholder="Composio API key" value={key}
              maxLength={4096} disabled={!state.key.available || busy === "key"} onChange={(event) => setKey(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && key.trim()) saveKey(); }} />
            <button type="button" className="button button-primary" disabled={!key.trim() || !state.key.available || busy === "key"} onClick={saveKey}>
              {busy === "key" ? "Checking" : "Turn on"}
            </button>
          </div>
          <button type="button" className="quiet-button" onClick={() => void api.openLink("https://platform.composio.dev")}>Get a free key at composio.dev</button>
          {!state.key.available && <p className="inline-error">Secure storage is unavailable on this device.</p>}
        </div>}
        {state?.error && <p className="inline-error">{state.error}</p>}
        {problem && <p className="inline-error" role="alert">{problem}</p>}
        {signIn.problem && <p className="inline-error" role="alert">{signIn.problem}</p>}
        {signIn.waiting && <p className="key-state" role="status">Finish signing in to {appName(signIn.waiting)} in your browser{signIn.again && ", with the same account as before"}.{signIn.naming && ` Keep Settings open until then, so it can be named ${signIn.naming}.`}</p>}
        {signIn.done && <p className="key-state" role="status">{signIn.done.text}</p>}

        {mine.length > 0 && <>
          <h4 className="apps-heading">Connected</h4>
          <ul className="connected-list">{mine.map(row)}</ul>
        </>}
        {wanted ? others.length > 0 && <h4 className="apps-heading">Add an app</h4> : <div className="catalog-heading">
          <h4>Add an app</h4>
          <select aria-label="Kind of app" value={group} onChange={(event) => setGroup(event.target.value)}>
            {[POPULAR, ...appGroups.map(({ label }) => label)].map((label) => <option key={label}>{label}</option>)}
          </select>
        </div>}
        {others.length > 0 && <ul className="app-grid">{others.map(card)}</ul>}
        {wanted && !others.length && !mine.length && <p className="key-state" role="status">{searching ? "Searching" : !hasKey ? `“${wanted}” is not in this list. Turn on apps to search for newer ones too.`
          : answer && !answer.apps ? `“${wanted}” is not in this list, and the search for newer apps did not answer. Try again.`
            : `No app matches “${wanted}”. If it has an MCP server, add it under MCP servers.`}</p>}
        {!wanted && !others.length && <p className="key-state">You connected all of these.</p>}
        <p className="settings-note">Logos belong to their owners.</p>
        {!state && !problem && <SkeletonRows rows={3} label="Loading apps" />}

        {state && hasKey && <details className="apps-advanced">
          <summary>Composio key</summary>
          <p className="key-state">{state.key.source === "stored" ? (server ? `Saved on ${server}, where only OpenDual can read it.` : "Encrypted on this device.") : "Using COMPOSIO_API_KEY from the environment."}</p>
          <p className="settings-note">Saving or removing the key restarts OpenDual{server ? ` on ${server}` : ""} and stops active runs.</p>
          <div className="key-row">
            <input type="password" aria-label="New Composio API key" autoComplete="off" placeholder="Replace with a new key" value={key}
              maxLength={4096} disabled={!state.key.available} onChange={(event) => setKey(event.target.value)} />
            <button type="button" className="button button-line" disabled={!key.trim() || !state.key.available || busy === "key"} onClick={saveKey}>Save key</button>
          </div>
          {state.key.source === "stored" && <button type="button" className="quiet-button" onClick={() => void act("key", async () => {
            setState(await api.saveAppsKey(null));
          }, "Could not remove the key.")}>Remove saved key</button>}
        </details>}
      </fieldset>
    </div>
  );
}

/** An app that can be added. The whole card is the button. */
export function AppCard({ app, busy, waiting, blocked = false, connect }: {
  app: CatalogApp; busy: boolean; waiting: boolean;
  /** The accounts are not known, so no new one can be added. */
  blocked?: boolean;
  connect: () => void;
}) {
  return <li className="app-card">
    <Logo id={app.slug} name={app.name} />
    <span className="app-text"><strong>{app.name}</strong><small>{waiting ? "Waiting for sign-in" : busy ? "Opening" : app.about}</small></span>
    <button type="button" className="icon-button app-add" aria-label={`Connect ${app.name}`} disabled={busy || waiting || blocked} onClick={connect}><Plus aria-hidden="true" /></button>
  </li>;
}

/** Asks what to call an account. Two accounts of one app cannot share a name. */
function AccountNameForm({ label, action, value = "", taken, busy, save, cancel }: {
  label: string; action: string; value?: string; busy: boolean; taken: readonly string[]; save: (name: string) => void; cancel: () => void;
}) {
  const [name, setName] = useState(value);
  const clashId = useId();
  const wanted = name.trim();
  const clash = taken.some((other) => other.toLowerCase() === wanted.toLowerCase());
  const submit = () => { if (wanted && !clash && !busy) save(wanted); };
  return <div className="account-name">
    <label>{label}
      <input autoFocus maxLength={80} placeholder="Work or Personal" value={name} aria-invalid={clash} aria-describedby={clash ? clashId : undefined} onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") { event.preventDefault(); submit(); }
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
        }} /></label>
    <button type="button" className="button button-line" disabled={!wanted || clash || busy} onClick={submit}>{action}</button>
    <button type="button" className="quiet-button" onClick={cancel}>Cancel</button>
    {clash && <p id={clashId} className="inline-error" role="alert">Another account already has this name.</p>}
  </div>;
}

/** A connected app: its name, and a word only when something needs the owner. The rest opens on a click. */
export function ConnectedApp({ api, app, connections, busy, waiting = false, moves = 0, fresh, connect, rename, again, move, join, remove }: {
  api: DesktopApi; app: CatalogApp; connections: AppConnection[]; busy: boolean;
  /** A sign-in is open in the browser, so another cannot start. */
  waiting?: boolean;
  /** Changes when bots were given another account. */
  moves?: number;
  /** The account just connected: its bots are asked for at once. */
  fresh?: string;
  /** Signs in to one more account, with the owner's name for it. */
  connect: (name: string) => void; rename: (account: AppConnection, name: string) => Promise<boolean>; again: (account: string) => void; move: (to: AppConnection, from: string) => void; join: (keep: AppConnection, spares: AppConnection[]) => void; remove: (account: AppConnection) => void;
}) {
  const active = connections.filter((item) => item.status === "ACTIVE");
  const expired = connections.filter(needsSignIn);
  const [open, setOpen] = useState(Boolean(fresh));
  const [tools, setTools] = useState(false);
  /** The account being named, or "new" for one still to connect. */
  const [naming, setNaming] = useState("");
  const row = useRef<HTMLLIElement>(null);
  /** Closes the name form and gives the keyboard back to the button that opened it. */
  const named = (id: string) => {
    setNaming("");
    requestAnimationFrame(() => row.current?.querySelector<HTMLButtonElement>(`[data-names="${id}"]`)?.focus());
  };
  const taken = (except?: string) => connections.flatMap((item) => item.id !== except && item.alias ? [item.alias] : []);
  useEffect(() => { if (fresh) setOpen(true); }, [fresh]);
  const signInAgain = (item: AppConnection) => <button type="button" className="button button-line app-connect"
    aria-label={`Sign in again to ${app.name}${connections.length > 1 ? `, ${accountName(item)}` : ""}`} disabled={busy || waiting} onClick={() => again(item.id)}>Sign in again</button>;
  const only = !active.length && expired.length === 1 ? expired[0] : undefined;
  // One login connected twice. The copy with a name is the one to keep.
  const copy = active.find((item) => active.some((other) => sameLogin(item, other)));
  const keep = copy && (active.find((item) => item.alias && (item === copy || sameLogin(item, copy))) ?? copy);
  const spares = keep ? active.filter((item) => sameLogin(item, keep)) : [];
  return <li ref={row}>
    <div className="connected-row">
      <Logo id={app.slug} name={app.name} />
      <button type="button" className="connected-name" aria-expanded={open} onClick={() => setOpen(!open)}>{app.name}</button>
      {only ? signInAgain(only) : expired.length ? <small><span className="dot" aria-hidden="true" />Sign-in expired</small>
        : active.length > 1 && <small>{active.length} accounts</small>}
      <ChevronDown aria-hidden="true" />
    </div>
    {open && <div className="connected-panel">
      {connections.length > 1 && <div><h4>Accounts</h4><ul className="app-accounts">{[...expired, ...active].map((item) => {
        const old = needsSignIn(item);
        if (naming === item.id) return <li key={item.id}><AccountNameForm label="Account name" action="Save" value={item.alias ?? ""} taken={taken(item.id)}
          busy={busy} save={(name) => void rename(item, name).then((saved) => { if (saved) named(item.id); })} cancel={() => named(item.id)} /></li>;
        return <li key={item.id}><span>{accountName(item)}{item.alias && item.identity && <small>{item.identity}</small>}{old && <small>Expired</small>}</span>
          <button type="button" className="icon-button" aria-label={`Rename ${app.name}, ${accountName(item)}`} title="Rename" data-names={item.id} disabled={busy} onClick={() => setNaming(item.id)}><Pencil aria-hidden="true" /></button>
          <button type="button" className="icon-button" aria-label={`Remove ${app.name}, ${accountName(item)}`} title="Remove" disabled={busy} onClick={() => remove(item)}><Trash2 aria-hidden="true" /></button>
          {old && <div className="account-fix">{signInAgain(item)}
            {active.map((next) => <button type="button" key={next.id} className="button button-line app-connect" disabled={busy}
              title="Bots and automations that used the expired account use this one instead" onClick={() => move(next, item.id)}>Switch to {accountName(next)}</button>)}</div>}</li>;
      })}</ul></div>}
      {keep && <div className="same-login"><p className="settings-note">{keep.identity} is connected {spares.length > 1 ? `${spares.length + 1} times` : "twice"}.</p>
        <button type="button" className="button button-line" disabled={busy} onClick={() => join(keep, spares)}>Keep one</button></div>}
      {naming === "new" && <AccountNameForm label="Name for the new account" action="Continue to sign in" taken={taken()}
        busy={busy} save={(name) => { setNaming(""); connect(name); }} cancel={() => named("new")} />}
      {active.length > 0 && <AppBots api={api} app={app.slug} accounts={active} moves={moves} />}
      <div className="connected-actions">
        {active.length > 0 && <button type="button" className="quiet-button" data-names="new" disabled={busy || waiting || naming === "new"} onClick={() => setNaming("new")}>Add account</button>}
        {active.length > 0 && <button type="button" className="quiet-button" aria-expanded={tools} onClick={() => setTools(!tools)}>Actions</button>}
        {connections.length === 1 && <button type="button" className="quiet-button connected-remove" aria-label={`Remove ${app.name}`} disabled={busy} onClick={() => remove(connections[0]!)}>Remove</button>}
      </div>
      {tools && active.length > 0 && <AppTools api={api} app={app} />}
    </div>}
  </li>;
}

const toolClasses: Record<AppToolClass, string> = { read: "Reading", write: "Writing", external: "Acting outside this computer" };

/** An app's tools and the class each runs under, which the Approvals tab turns into run or ask. */
function AppTools({ api, app }: { api: DesktopApi; app: CatalogApp }) {
  const [tools, setTools] = useState<AppToolSetting[]>();
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    void api.appTools(app.slug).then((value) => { if (current) setTools(value); }).catch((error: unknown) => {
      if (current) setProblem(message(error, `Could not list the tools of ${app.name}.`));
    });
    return () => { current = false; };
    // The parent rebuilds `app` on every render, so the list reloads only when the app itself changes.
  }, [api, app.slug, app.name]);

  async function choose(tool: AppToolSetting, value: string) {
    // Choosing the class Composio suggests clears the owner's choice, so a later fix from Composio still applies.
    const suggested: AppToolClass = tool.readOnly ? "read" : "external";
    const chosen = value === suggested ? null : value as AppToolClass;
    setSaving(tool.slug);
    setProblem("");
    try {
      await api.setAppToolClass(tool.slug, chosen);
      setTools((list) => list?.map((item) => item.slug === tool.slug ? { ...item, class: value as AppToolClass, chosen: chosen !== null } : item));
    } catch (error) {
      setProblem(message(error, "Could not save the class."));
    } finally {
      setSaving("");
    }
  }

  const needle = filter.trim().toLowerCase();
  const shown = tools?.filter((tool) => !needle || `${tool.name} ${tool.slug}`.toLowerCase().includes(needle));
  return <div className="app-tools">
    <p className="settings-note">Actions run without asking. Changing one restarts OpenDual, which stops work in progress.</p>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    {!tools && !problem && <SkeletonRows rows={2} compact label="Loading tools" />}
    {tools && <>
      <input type="search" aria-label={`Filter ${app.name} tools`} placeholder={`Filter ${tools.length} tools`} maxLength={100}
        value={filter} onChange={(event) => setFilter(event.target.value)} />
      <ul className="app-tool-list">{shown!.map((tool) => <li key={tool.slug}>
        <span className="app-text"><strong>{tool.name}</strong><small title={tool.description}>{tool.description || tool.slug}</small></span>
        <select aria-label={`Class for ${tool.name}`} value={tool.class} disabled={saving === tool.slug}
          onChange={(event) => void choose(tool, event.target.value)}>
          {(Object.keys(toolClasses) as AppToolClass[]).map((value) => <option key={value} value={value}>
            {toolClasses[value]}{value === (tool.readOnly ? "read" : "external") ? " (suggested)" : ""}
          </option>)}
        </select>
      </li>)}</ul>
    </>}
  </div>;
}
