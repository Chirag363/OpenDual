import { useEffect, useState, type ReactNode } from "react";
import { Check, Plug } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type Abilities, type CounterpartProfile, type StreamEvent, type UpdateCounterpart } from "@opendual/protocol";
import type { CatalogApp } from "@opendual/protocol/app-catalog";
import { CONNECT_APP, connectChoices, type Connectable } from "@opendual/protocol/connect";
import { presetLogo, presetOf, type McpPreset } from "@opendual/protocol/mcp-catalog";
import type { AppsState, DesktopApi, McpServerInfo } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { appRows, withApp } from "./abilities.tsx";
import { accountName } from "./app-name.ts";
import { needsSignIn, useAppSignIn } from "./app-sign-in.ts";
import { Logo } from "./logo.tsx";

const keyOf = (item: Connectable) => item.kind === "app" ? `app ${item.app.slug}` : `server ${item.server.name}`;

/** What the Dual offered to connect in one run, each once. A call that was refused or failed offers nothing. */
export function offeredConnections(events: readonly StreamEvent[], runId: string): Connectable[] {
  const calls = new Map<string, unknown>();
  const offered = new Map<string, Connectable>();
  for (const { runId: owner, data } of events) {
    if (owner !== runId || data.type !== "harness.event") continue;
    const item = data.event;
    if (item.type === "tool.call" && item.tool === CONNECT_APP) calls.set(item.callId, item.input);
    if (item.type === "tool.result" && !item.isError && calls.has(item.callId)) {
      for (const choice of connectChoices(calls.get(item.callId)).found) offered.set(keyOf(choice), choice);
    }
  }
  return [...offered.values()];
}

interface CardProps {
  api: DesktopApi;
  /** The Dual that offered it, which may then be allowed to use it. */
  bot?: CounterpartProfile;
  /** A reply is going on, which adding a server or changing what the Dual may use would cut off. */
  busy: boolean;
  /** Settings is open over this; what is connected is read again when it closes. */
  paused: boolean;
  saved: (profile: CounterpartProfile) => void;
  /** Reads the Duals again: one changed elsewhere, or uses a new sign-in now. */
  reload: () => void;
  openSettings: (tab: "apps" | "mcp") => void;
}

export function ConnectCards({ choices, ...props }: CardProps & { choices: readonly Connectable[] }) {
  if (!choices.length) return null;
  return <ul className="connect-cards" aria-label="Connect">
    {choices.map((item) => item.kind === "app" ? <ConnectAppCard key={keyOf(item)} app={item.app} {...props} /> : <ConnectServerCard key={keyOf(item)} server={item.server} {...props} />)}
  </ul>;
}

function Card({ logo, name, detail, problem, children, more }: { logo: string; name: string; detail: string; problem?: string; children?: ReactNode; more?: ReactNode }) {
  return <li className="connect-card">
    <div className="connect-row">
      <Logo id={logo} name={name} icon={Plug} />
      <span className="app-text"><strong>{name}</strong><small role="status">{detail}</small></span>
      {children}
    </div>
    {more}
    {problem && <p className="inline-error" role="alert">{problem}</p>}
  </li>;
}

const later = "Ready when this reply is done";
const Connected = () => <span className="connect-done"><Check aria-hidden="true" />Connected</span>;

/** Gives the Dual in this chat what was just connected. The default Dual can always use everything. */
function useAllow({ api, bot, busy, saved, reload }: CardProps) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  async function allow(change: () => Promise<Partial<UpdateCounterpart>>) {
    if (!bot || saving || busy) return;
    setSaving(true);
    setProblem("");
    try {
      saved(await api.updateCounterpart(bot.id, { revision: bot.revision, ...await change() }));
    } catch (error) {
      setProblem(errorText(error, `Could not change ${bot.name}.`));
      reload(); // an old copy of it is refused
    } finally {
      setSaving(false);
    }
  }
  return { allow, saving, problem, asks: bot !== undefined && bot.id !== DEFAULT_COUNTERPART_ID };
}

export function ConnectAppCard({ app, ...props }: CardProps & { app: CatalogApp }) {
  const { api, bot, busy, paused, reload, openSettings } = props;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AppsState>();
  const [problem, setProblem] = useState("");
  const signIn = useAppSignIn(api, setState);
  const { allow, saving, problem: refused, asks } = useAllow(props);
  useEffect(() => {
    if (paused) return;
    let current = true;
    void api.apps().then((value) => { if (current) { setState(value); setProblem(""); } })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not read your apps.")); });
    return () => { current = false; };
  }, [api, paused, attempt]);
  const again = signIn.done?.again;
  useEffect(() => { if (again) reload(); // the parent passes a new function on every render
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [again]);

  const hasKey = state && state.key.source !== "missing";
  const mine = state?.connections.filter((item) => item.app === app.slug) ?? [];
  const active = mine.filter((item) => item.status === "ACTIVE");
  const expired = mine.find(needsSignIn);
  const uses = (account: string) => Boolean(bot?.apps?.some((grant) => grant.account === account));
  const open = asks && !active.some(({ id }) => uses(id)) ? active : [];
  const waiting = signIn.waiting === app.slug;
  const working = Boolean(signIn.starting || signIn.waiting) || signIn.changing(app.slug);

  const detail = waiting ? "Finish signing in in your browser" : signIn.starting ? "Opening your browser" : !state ? (problem ? app.about : "Checking")
    : !hasKey ? "Apps need a free Composio key first. You add it once." : open.length ? (busy ? later : `Connected. If you let it, ${bot!.name} can read, send and delete here without asking. This stops anything else it is doing now.`)
      : active.length ? expired ? "One account needs you to sign in again" : (asks ? `${bot!.name} can use it` : app.about) : expired ? "Your sign-in expired" : app.about;
  const failed = problem || state?.error;
  return <Card logo={app.slug} name={app.name} detail={detail} problem={failed || signIn.problem || refused}
    more={signIn.done?.again && <p className="settings-note">{signIn.done.text}</p>}>
    {failed ? <button type="button" className="button button-line" onClick={() => setAttempt((count) => count + 1)}>Try again</button> : !state ? null : !hasKey ? <button type="button" className="button button-primary" onClick={() => openSettings("apps")}>Set up apps</button>
      : open.length ? open.map((account) => <button type="button" className="button button-primary" key={account.id} aria-label={`Let ${bot!.name} use ${app.name}${open.length > 1 ? `, ${accountName(account)}` : ""}`} disabled={saving || working || busy}
        onClick={() => void allow(async () => ({ apps: withApp(bot!.apps ?? [], appRows([account], [])[0]!, "write") }))}>
        Let {bot!.name} use {open.length > 1 ? accountName(account) : "it"}</button>)
        : active.length ? <><Connected /><button type="button" className="quiet-button" aria-label={`Manage ${app.name}`} onClick={() => openSettings("apps")}>Manage</button></>
          : <button type="button" className="button button-primary" aria-label={`${expired ? "Sign in again to" : "Connect"} ${app.name}`} disabled={working}
            onClick={() => void signIn.start(app.slug, expired?.id)}>{waiting ? "Waiting" : expired ? "Sign in again" : "Connect"}</button>}
  </Card>;
}

export function ConnectServerCard({ server, ...props }: CardProps & { server: McpPreset }) {
  const { api, bot, busy, paused } = props;
  const [running, setRunning] = useState<Abilities["servers"]>();
  const [servers, setServers] = useState<McpServerInfo[]>();
  const [asking, setAsking] = useState(false);
  const [token, setToken] = useState("");
  const [address, setAddress] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState("");
  const { allow, saving, problem: refused, asks } = useAllow(props);
  useEffect(() => {
    if (paused) return;
    let current = true;
    void api.mcpServers().then((value) => { if (current) { setServers(value); setProblem(""); } })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not read your MCP servers.")); });
    return () => { current = false; };
  }, [api, paused]);
  useEffect(() => {
    if (paused || !servers) return;
    let current = true;
    void api.abilities().then((value) => { if (current) setRunning(value.servers); }, () => {});
    return () => { current = false; };
  }, [api, paused, servers]);

  async function add() {
    if (adding || busy) return;
    setAdding(true);
    setProblem("");
    try {
      setServers((await api.addMcpServer({ name: server.name, url: server.url ?? address.trim(), ...(token.trim() && { token: token.trim() }) })).servers);
      setAsking(false);
    } catch (error) {
      setProblem(errorText(error, "Could not add the server."));
    } finally {
      setToken(""); // it is saved encrypted by now, or was wrong
      setAdding(false);
    }
  }

  const added = servers?.find((item) => presetOf(item.target, item.name) === server);
  // Its name may be taken by a server of the owner's own, which must not be replaced.
  const taken = !added && servers?.some((item) => item.name === server.name);
  // A server that was removed and added again is a new one, which the Dual is not allowed to use yet.
  const live = running?.find((item) => item.name === added?.name);
  const allowed = Boolean(bot?.servers?.some((grant) => grant.name === added?.name && (!live || grant.id === live.id)));
  const detail = adding ? "Checking" : added ? (!asks ? server.about : allowed ? `${bot!.name} can use it` : busy ? later : `Added. If you let it, ${bot!.name} can use its tools without asking. This stops anything else it is doing now.`)
    : taken ? `You already have another server called ${server.name}` : busy ? later : `${server.about}. Connecting it restarts OpenDual, which stops work in progress.`;
  return <Card logo={presetLogo(server)} name={server.title} detail={detail} problem={problem || refused}
    more={asking && !added && <form className="connect-token" onSubmit={(event) => { event.preventDefault(); void add(); }}>
      {!server.url && <input type="url" autoFocus required maxLength={2048} aria-label={`${server.title} address`} placeholder={`Paste your ${server.title} address`} value={address} disabled={adding}
        onChange={(event) => setAddress(event.target.value)} />}
      <input type="password" autoFocus={Boolean(server.url)} required autoComplete="off" maxLength={4096} aria-label={`${server.title} token`} placeholder={`Paste your ${server.title} token`} value={token} disabled={adding}
        onChange={(event) => setToken(event.target.value)} />
      <button type="submit" className="button button-primary" disabled={adding || busy || !token.trim() || !(server.url ?? address.trim())}>Add</button>
      {server.tokenUrl && <button type="button" className="quiet-button" onClick={() => void api.openLink(server.tokenUrl!)}>{server.url ? "Get a token" : "Where to find these"}</button>}
    </form>}>
    {!servers || taken ? null : added ? (asks && !allowed ? <button type="button" className="button button-primary" aria-label={`Let ${bot!.name} use ${server.title}`} disabled={saving || busy} onClick={() => void allow(async () => {
      const now = (await api.abilities()).servers.find((item) => item.name === added.name);
      if (!now) throw new Error(`${server.title} is not running yet. Try again in a moment.`);
      return { servers: [...(bot!.servers ?? []).filter((item) => item.name !== now.name), { name: now.name, id: now.id }] };
    })}>Let {bot!.name} use it</button> : <Connected />)
      : !asking && <button type="button" className="button button-primary" aria-label={`Connect ${server.title}`} disabled={adding || busy}
        onClick={() => server.token === "required" ? setAsking(true) : void add()}>Connect</button>}
  </Card>;
}
