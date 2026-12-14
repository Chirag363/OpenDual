import { useEffect, useState, type CSSProperties } from "react";
import { FolderOpen, Plug, SquareTerminal, X } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile, type SavedFact, type Settings } from "@opendual/protocol";
import type { Thread } from "@opendual/conversation";
import type { DesktopApi } from "../shared/bridge.ts";
import { Avatar, colorOf } from "./identity.tsx";
import { Timeline } from "./timeline.tsx";

type Tab = "profile" | "activity" | "memory";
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

export function ProfilePanel({ api, profile, profiles, settings, thread, close }: {
  api: DesktopApi;
  profile: CounterpartProfile | undefined;
  profiles: CounterpartProfile[];
  settings: Settings | undefined;
  thread: Thread;
  close: () => void;
}) {
  const [tab, setTab] = useState<Tab>("profile");
  const [facts, setFacts] = useState<SavedFact[]>();
  const id = profile?.id;
  useEffect(() => {
    if (tab !== "memory" || !id) return;
    let active = true;
    setFacts(undefined);
    void api.facts(id).then((items) => { if (active) setFacts(items); }).catch(() => { if (active) setFacts([]); });
    return () => { active = false; };
  }, [api, id, tab]);

  const scoped = id !== DEFAULT_COUNTERPART_ID;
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
          <div><h2>{profile.name}</h2><span className="role-chip">{profile.role}</span></div>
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
            <Grant icon={FolderOpen} on={!!profile.workspace} name="Project folder"
              detail={profile.workspace?.root ?? "Not granted"} level={profile.workspace ? (profile.workspace.access === "write" ? "Read + write" : "Read") : "Off"} />
            <Grant icon={Plug} on={false} name="Connected apps" detail="Not available to counterparts yet" level="Off" />
            <Grant icon={SquareTerminal} on={false} name="Shell" detail="Not available to counterparts yet" level="Off" />
          </> : <Grant icon={Plug} on name="All of OpenDual's tools" detail="Notes, reminders, memory and the apps you connected" level="Asks before writes" />}
          <p className="panel-note">Model: <span className="mono">{modelOf(profile, settings)}</span></p>
        </section>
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

function Grant({ icon: Icon, on, name, detail, level }: { icon: typeof Plug; on: boolean; name: string; detail: string; level: string }) {
  return <div className="grant">
    <Icon aria-hidden="true" data-on={on ? "" : undefined} />
    <span><strong>{name}</strong><span title={detail}>{detail}</span></span>
    <em>{level}</em>
  </div>;
}
