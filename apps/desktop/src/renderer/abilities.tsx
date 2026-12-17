import { useEffect, useState, type ReactNode } from "react";
import { Blocks, Brain, FolderOpen, Globe, Plug, SquareTerminal, type LucideIcon } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type Abilities, type AppGrant, type CounterpartProfile, type ServerGrant } from "@opendual/protocol";
import type { AppConnection, AppsState, DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { appName } from "./apps.tsx";
import { logoOf } from "./logo.tsx";

/** Everything the owner can let a counterpart use. */
export interface Grants {
  access: "none" | "read" | "write";
  web: boolean;
  apps: AppGrant[];
  servers: ServerGrant[];
}

export function grantsOf(profile: CounterpartProfile | undefined, folder: string | null): Grants {
  return {
    access: profile?.workspace && profile.workspace.root === folder ? profile.workspace.access : "none",
    web: profile?.web ?? false, apps: profile?.apps ?? [], servers: profile?.servers ?? [],
  };
}

const list = (items: string[]) => items.length > 3 ? `${items.slice(0, 2).join(", ")} and ${items.length - 2} more` : items.join(", ").replace(/, ([^,]*)$/, " and $1");

/** What a counterpart may do, in a few plain words, for the composer. */
export function accessSummary(profile: CounterpartProfile | undefined, folder: string | null): string {
  if (!profile || profile.id === DEFAULT_COUNTERPART_ID) return "Writes with your approval";
  const { access, web, apps, servers } = grantsOf(profile, folder);
  const uses = [...new Set([...apps.map((item) => appName(item.app)), ...servers.map((item) => item.name), ...(web ? ["web pages"] : [])])];
  const acts = servers.length > 0 || apps.some((item) => item.access === "write");
  const parts = [
    access !== "none" && "Reads your project",
    uses.length > 0 && `${access === "none" ? "Uses" : "uses"} ${list(uses)}`,
    acts ? "asks before acting" : access === "write" ? "writes with your approval" : access === "read" ? "cannot write" : uses.length > 0 && "cannot change anything",
  ].filter(Boolean);
  return uses.length || access !== "none" ? parts.join(" · ") : "No file access";
}

export interface AppRow {
  key: string;
  app: string;
  name: string;
  /** The account to grant, or undefined when the app still has to be connected. */
  account?: string;
  label?: string;
  connected: boolean;
  access: "none" | "read" | "write";
}

/** One row for each connected account, each grant whose account is gone, and each suggested app not connected yet. */
export function appRows(connections: AppConnection[], grants: AppGrant[], suggested: string[] = []): AppRow[] {
  const live = connections.filter((item) => item.status === "ACTIVE");
  const rows = live.map((item): AppRow => ({
    key: item.id, app: item.app, account: item.id, connected: true, access: grants.find((grant) => grant.account === item.id)?.access ?? "none",
    name: appName(item.app), ...(item.alias && { label: item.alias }),
  }));
  const gone = grants.filter((grant) => !live.some((item) => item.id === grant.account)).map((grant): AppRow => ({
    key: grant.account, app: grant.app, account: grant.account, connected: false, access: grant.access,
    name: appName(grant.app), ...(grant.label && { label: grant.label }),
  }));
  const offered = suggested.filter((app) => ![...rows, ...gone].some((row) => row.app === app))
    .map((app): AppRow => ({ key: app, app, name: appName(app), connected: false, access: "none" }));
  // The apps that suit the role come first.
  return [...rows.sort((left, right) => Number(suggested.includes(right.app)) - Number(suggested.includes(left.app))), ...gone, ...offered];
}

/** Template suggestions are app names; Composio's slugs are the same words run together. */
export const appSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A name the host accepts as a grant's label: one line, at most 80 characters. */
const labelOf = (text: string | undefined) => text?.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 80).trim() || undefined;

export function withApp(grants: AppGrant[], row: AppRow, access: AppRow["access"]): AppGrant[] {
  const others = grants.filter((grant) => grant.account !== row.account);
  if (access === "none" || !row.account) return others;
  const label = labelOf(row.label);
  return [...others, { account: row.account, app: row.app, access, ...(label && { label }) }];
}

const tokens = (count: number) => `about ${count < 1000 ? count : `${(count / 1000).toFixed(1)}k`} tokens per request`;
const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/** A row for everything that can be granted: what it is, what it allows, and a control to change it. */
export function AbilityPicker({ api, name, folder, grants, change, disabled, suggested, others = [], paused = false, openApps }: {
  api: DesktopApi;
  name: string;
  folder: string | null;
  grants: Grants;
  change: (next: Partial<Grants>) => void;
  disabled?: boolean;
  /** Slugs of the apps that suit the role, offered even before they are connected. */
  suggested?: string[];
  /** Counterparts that may share an account, to show who else uses it. */
  others?: CounterpartProfile[];
  /** Settings is open over this; what can be granted is read again when it closes. */
  paused?: boolean;
  openApps?: () => void;
}) {
  const [abilities, setAbilities] = useState<Abilities>();
  const [apps, setApps] = useState<AppsState>();
  const [waiting, setWaiting] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (paused) return;
    let current = true;
    void api.abilities().then((value) => { if (current) setAbilities(value); })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load what can be used.")); });
    void api.apps().then((value) => { if (current) setApps(value); })
      .catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load your apps.")); });
    return () => { current = false; };
  }, [api, paused]);

  // After Connect, watch for the browser sign-in to finish (at most ten minutes).
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 600_000) return setWaiting("");
      void api.apps().then((value) => {
        if (!current) return;
        setApps(value);
        if (value.connections.some((item) => item.app === waiting && item.status === "ACTIVE")) setWaiting("");
      }).catch(() => {});
    }, 3000);
    return () => { current = false; clearInterval(timer); };
  }, [api, waiting]);

  async function connect(app: string) {
    setProblem("");
    try {
      await api.connectApp(app);
      setWaiting(app);
    } catch (error) {
      setProblem(errorText(error, `Could not connect ${appName(app)}.`));
    }
  }

  const hasKey = apps && apps.key.source !== "missing";
  const rows = apps ? appRows(apps.connections, grants.apps, hasKey ? suggested : []) : [];
  const sharing = (account: string | undefined) => others.flatMap((item) => item.status === "active" ? (item.apps ?? [])
    .filter((grant) => grant.account === account).map((grant) => `${item.name} (${grant.access === "write" ? "reads and acts" : "reads"})`) : []);
  const servers = abilities?.servers ?? [];
  const missing = grants.servers.filter((grant) => !servers.some((item) => item.name === grant.name));
  const setServer = (server: ServerGrant, on: boolean) => change({
    servers: [...grants.servers.filter((item) => item.name !== server.name), ...(on ? [{ name: server.name, id: server.id }] : [])],
  });

  return <div className="abilities">
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    <Ability icon={FolderOpen} on={grants.access !== "none"} name="Project folder" title={folder ?? undefined}
      detail={!folder ? "No project folder is set up for OpenDual" : grants.access === "none" ? folder
        : join(grants.access === "write" ? "Reads files; writes ask you unless always allowed below" : "Reads files, cannot change them", abilities?.files ? tokens(abilities.files[grants.access]) : undefined)}>
      {folder ? <select aria-label={`${name}'s access to the project folder`} value={grants.access} disabled={disabled}
        onChange={(event) => change({ access: event.target.value as Grants["access"] })}>
        <option value="none">Off</option><option value="read">Read</option><option value="write">Read + write</option>
      </select> : "Off"}
    </Ability>
    <Ability icon={Globe} on={grants.web} name="Web pages"
      detail={join("Opens pages by address, following your approval rules", grants.web && abilities?.web ? tokens(abilities.web) : undefined)}>
      <Switch label={`Let ${name} open web pages`} on={grants.web} disabled={disabled} change={(web) => change({ web })} />
    </Ability>

    <h4>Apps</h4>
    {!apps && !problem && <p className="panel-note" role="status">Loading apps…</p>}
    {apps && !hasKey && <p className="panel-note">No apps are set up yet. {openApps ? <button type="button" className="link-button" onClick={openApps}>Set up apps</button>
      : "Turn them on later in Settings, Apps."}</p>}
    {apps?.error && <p className="inline-error">{apps.error}</p>}
    {hasKey && !apps.error && rows.length === 0 && <p className="panel-note">Nothing is connected yet. {openApps
      ? <button type="button" className="link-button" onClick={openApps}>Connect an app</button> : "Connect apps later in Settings, Apps."}</p>}
    {rows.map((row) => {
      const also = sharing(row.account);
      return <Ability key={row.key} icon={Blocks} logo={logoOf(row.app)} on={row.connected && row.access !== "none"} name={row.label ? `${row.name} · ${row.label}` : row.name}
        detail={join(
          waiting === row.app && !row.connected ? "Finish signing in in your browser" : !row.account ? "Not connected"
            : !row.connected ? (apps?.error ? "Could not check the connection" : "No longer connected") : row.access === "write" ? "Reads; sending and changing ask you" : row.access === "read" ? "Reads, cannot send or change" : `Connected, ${name} can't use it`,
          also.length > 0 && `also ${also.join(", ")}`,
        )}>
        {row.account ? <select aria-label={`${name}'s access to ${row.name}${row.label ? ` ${row.label}` : ""}`} value={row.access} disabled={disabled}
          onChange={(event) => change({ apps: withApp(grants.apps, row, event.target.value as AppRow["access"]) })}>
          <option value="none">Off</option>
          {(row.connected || row.access === "read") && <option value="read">Read</option>}
          {(row.connected || row.access === "write") && <option value="write">Read + act</option>}
        </select> : <button type="button" className="button button-line" disabled={disabled || waiting === row.app} onClick={() => void connect(row.app)}>Connect</button>}
      </Ability>;
    })}
    {grants.apps.length > 0 && abilities?.apps && <p className="panel-note">Apps add {tokens(abilities.apps[grants.apps.some((item) => item.access === "write") ? "write" : "read"])}, however many are on.</p>}

    {(servers.length > 0 || missing.length > 0) && <h4>MCP servers</h4>}
    {servers.map((server) => {
      const grant = grants.servers.find((item) => item.name === server.name);
      const on = grant?.id === server.id;
      return <Ability key={server.name} icon={Plug} on={on} name={server.name}
        detail={grant && !on ? "Changed since you allowed it. Turn it on to allow it again."
          : join(`${server.tools} ${server.tools === 1 ? "tool" : "tools"}`, server.reads === server.tools ? "only reads" : server.reads ? `${server.reads} only read, the rest ask you` : "every use asks you", tokens(server.tokens))}>
        <Switch label={`Let ${name} use ${server.name}`} on={on} disabled={disabled} change={(next) => setServer(server, next)} />
      </Ability>;
    })}
    {abilities && missing.map((grant) => <Ability key={grant.name} icon={Plug} on={false} name={grant.name} detail="Not running, or removed from Settings">
      <Switch label={`Let ${name} use ${grant.name}`} on disabled={disabled} change={() => setServer(grant, false)} />
    </Ability>)}

    <h4>Built in</h4>
    <Ability icon={Brain} on name="Its own memory" detail="Recalls freely; saving a fact asks you">Always on</Ability>
    <Ability icon={SquareTerminal} on={false} name="Shell commands" detail="Not available to counterparts yet">Off</Ability>
  </div>;
}

function Switch({ label, on, disabled, change }: { label: string; on: boolean; disabled?: boolean; change: (on: boolean) => void }) {
  return <input type="checkbox" role="switch" className="switch" aria-label={label} checked={on} disabled={disabled} onChange={(event) => change(event.target.checked)} />;
}

export function Ability({ icon: Icon, logo, on, name, detail, title, children }: { icon: LucideIcon; logo?: string; on: boolean; name: string; detail: string; title?: string; children: ReactNode }) {
  return <div className="grant">
    {logo ? <span className="app-icon app-logo grant-logo"><img src={logo} alt="" /></span> : <Icon aria-hidden="true" data-on={on ? "" : undefined} />}
    <span><strong>{name}</strong><span title={title ?? detail}>{detail}</span></span>
    <em>{children}</em>
  </div>;
}
