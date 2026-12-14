import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Archive, FolderOpen, Pencil, Plug, RotateCcw, SquareTerminal, X } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile, type SavedFact, type Settings } from "@opendual/protocol";
import type { Thread } from "@opendual/conversation";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { Avatar, colorOf } from "./identity.tsx";
import { Timeline } from "./timeline.tsx";

export type Tab = "profile" | "activity" | "memory";
const dials = [
  { key: "tone", left: "Gentle", right: "Direct" },
  { key: "detail", left: "Brief", right: "Thorough" },
  { key: "initiative", left: "Asks first", right: "Proposes and acts" },
] as const;

/** The model a counterpart runs on: its own, or the owner's default. */
export function modelOf(profile: CounterpartProfile | undefined, settings: Settings | undefined): string {
  if (profile?.model.kind === "configured") return profile.model.modelId;
  return settings?.provider === "codex" ? "Codex" : settings?.model ?? "Default model";
}

/** What a counterpart may do, in a few plain words, for the composer. */
export function accessSummary(profile: CounterpartProfile | undefined, folder: string | null): string {
  if (!profile || profile.id === DEFAULT_COUNTERPART_ID) return "Asks before it writes";
  const access = profile.workspace?.root === folder ? profile.workspace?.access : undefined;
  return access === "write" ? "Reads your project · asks before writing" : access === "read" ? "Reads your project · cannot write" : "No file access";
}

export function ProfilePanel({ api, profile, profiles, settings, thread, folder, tab, setTab, close, edit, archive, restore, changed, reload }: {
  api: DesktopApi;
  profile: CounterpartProfile | undefined;
  profiles: CounterpartProfile[];
  settings: Settings | undefined;
  thread: Thread;
  /** The project folder OpenDual is set up with, the only one a counterpart can be granted. */
  folder: string | null;
  tab: Tab;
  setTab: (tab: Tab) => void;
  close: () => void;
  edit: () => void;
  archive: () => void;
  restore: () => void;
  changed: (profile: CounterpartProfile) => void;
  reload: () => void;
}) {
  const [facts, setFacts] = useState<SavedFact[]>();
  const [problem, setProblem] = useState("");
  const [granting, setGranting] = useState(false);
  const id = profile?.id;
  useEffect(() => {
    if (tab !== "memory" || !id) return;
    let active = true;
    setFacts(undefined);
    void api.facts(id).then((items) => { if (active) setFacts(items); }).catch(() => { if (active) setFacts([]); });
    return () => { active = false; };
  }, [api, id, tab]);

  const scoped = id !== DEFAULT_COUNTERPART_ID;
  const granted = profile?.workspace && profile.workspace.root === folder ? profile.workspace.access : "none";
  async function grant(access: "none" | "read" | "write") {
    if (!profile || !folder) return;
    setProblem("");
    setGranting(true);
    try {
      changed(await api.updateCounterpart(profile.id, { revision: profile.revision, workspace: access === "none" ? null : { root: folder, access } }));
    } catch (error) {
      setProblem(errorText(error, "Could not change its folder access."));
      reload();
    } finally {
      setGranting(false);
    }
  }
  const nameOf = (owner: string) => profiles.find((item) => item.id === owner)?.name ?? "another counterpart";
  return (
    <aside id="profile-panel" className="profile-panel" aria-label={`${profile?.name ?? "Counterpart"} profile`} style={{ "--cp": colorOf(profile) } as CSSProperties}>
      <header className="panel-tabs">
        <div role="tablist" aria-label="Panel">
          {(["profile", "activity", "memory"] as const).map((name) => (
            <button type="button" role="tab" key={name} aria-selected={tab === name} onClick={() => setTab(name)}>{name[0]!.toUpperCase() + name.slice(1)}</button>
          ))}
        </div>
        <button type="button" className="icon-button" aria-label="Close panel" onClick={close}><X aria-hidden="true" /></button>
      </header>

      {tab === "profile" && profile && <div className="panel-body">
        <div className="panel-identity">
          <Avatar profile={profile} size={52} />
          <div><h2>{profile.name}</h2><span className="role-chip">{profile.role}</span>{profile.status === "archived" && <span className="chip">Archived</span>}</div>
          <button type="button" className="icon-button panel-edit" aria-label={`Edit ${profile.name}`} title="Edit name and personality" onClick={edit}><Pencil aria-hidden="true" /></button>
        </div>
        <p className="panel-voice">{profile.style}</p>

        <section>
          <h3>Personality</h3>
          {profile.traits ? dials.map(({ key, left, right }) => (
            <div className="dial" key={key}>
              <div><span>{left}</span><span>{right}</span></div>
              <div className="dial-track"><span style={{ left: `${profile.traits![key]}%` }} /></div>
            </div>
          )) : <p className="panel-note">Not set. New counterparts get dials in the wizard.</p>}
        </section>

        {profile.responsibilities.length > 0 && <section>
          <h3>Handles</h3>
          <ul className="panel-list">{profile.responsibilities.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>}

        <section>
          <h3>Can use</h3>
          {scoped ? <>
            <Grant icon={FolderOpen} on={granted !== "none"} name="Project folder"
              detail={folder ?? "No project folder is set up for OpenDual"} level={folder ? <select aria-label={`${profile.name}'s access to the project folder`}
                value={granted} disabled={granting} onChange={(event) => void grant(event.target.value as typeof granted)}>
                <option value="none">Off</option><option value="read">Read</option><option value="write">Read + write</option>
              </select> : "Off"} />
            <Grant icon={Plug} on={false} name="Connected apps" detail="Not available to counterparts yet" level="Off" />
            <Grant icon={SquareTerminal} on={false} name="Shell" detail="Not available to counterparts yet" level="Off" />
          </> : <Grant icon={Plug} on name="All of OpenDual's tools" detail="Notes, reminders, memory and the apps you connected" level="Asks before writes" />}
          {problem && <p role="alert" className="inline-error">{problem}</p>}
          <p className="panel-note">{scoped ? "Every file it writes and every fact it saves waits for your approval. " : ""}Model: <span className="mono">{modelOf(profile, settings)}</span></p>
        </section>

        {scoped && <section className="panel-manage">
          {profile.status === "archived"
            ? <button type="button" className="button button-green" onClick={restore}><RotateCcw aria-hidden="true" />Restore {profile.name}</button>
            : <button type="button" className="quiet-button" onClick={archive}><Archive aria-hidden="true" />Archive {profile.name}</button>}
        </section>}
      </div>}

      {tab === "activity" && <Timeline thread={thread} />}

      {tab === "memory" && <div className="panel-body">
        <p className="panel-note">{scoped ? `Private to ${profile?.name} unless you share a fact.` : "Facts the default Dual has saved."} Manage sharing in Settings, Memory.</p>
        {!facts && <p className="panel-note" role="status">Loading…</p>}
        {facts?.length === 0 && <p className="panel-note">Nothing remembered yet.</p>}
        {facts?.map((fact) => <div className="fact" key={fact.id}>
          <span>{fact.text}</span>
          <span className="panel-note">{fact.owner !== id ? `Shared by ${nameOf(fact.owner)}` : fact.recipients.length ? `Shared with ${fact.recipients.map(nameOf).join(", ")}` : "Private"}</span>
        </div>)}
      </div>}
    </aside>
  );
}

function Grant({ icon: Icon, on, name, detail, level }: { icon: typeof Plug; on: boolean; name: string; detail: string; level: ReactNode }) {
  return <div className="grant">
    <Icon aria-hidden="true" data-on={on ? "" : undefined} />
    <span><strong>{name}</strong><span title={detail}>{detail}</span></span>
    <em>{level}</em>
  </div>;
}
