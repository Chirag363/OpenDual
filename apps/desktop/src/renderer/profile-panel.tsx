import { useEffect, useState, type CSSProperties } from "react";
import { Archive, Pencil, Plug, RotateCcw, X } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type Conversation, type CounterpartProfile, type SavedFact, type Settings, type Usage } from "@opendual/protocol";
import type { Thread } from "@opendual/conversation";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { Ability, AbilityPicker, grantsOf, type Grants } from "./abilities.tsx";
import { colorOf } from "@opendual/conversation";
import { Avatar } from "./identity.tsx";
import { Timeline } from "./timeline.tsx";

export type Tab = "profile" | "abilities" | "activity" | "memory";
const dials = [
  { key: "tone", left: "Gentle", right: "Direct" },
  { key: "detail", left: "Brief", right: "Thorough" },
  { key: "initiative", left: "Asks first", right: "Proposes and acts" },
] as const;

const count = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export function usageText({ messages, inputTokens, outputTokens }: Usage): string {
  if (!messages && !inputTokens && !outputTokens) return "Not used yet.";
  return `${count.format(messages)} ${messages === 1 ? "message" : "messages"} · ${count.format(inputTokens)} tokens read · ${count.format(outputTokens)} written`;
}

/** The model a chat runs on: its own, else the counterpart's, else the owner's default. */
export function modelOf(profile: CounterpartProfile | undefined, settings: Settings | undefined, chat?: Conversation): string {
  if (chat?.model) return chat.model.modelId;
  if (profile?.model.kind === "configured") return profile.model.modelId;
  return settings?.provider === "codex" ? "Codex" : settings?.model ?? "Default model";
}

export function ProfilePanel({ api, profile, profiles, settings, thread, folder, tab, setTab, close, edit, archive, restore, changed, reload, working, paused, openApps }: {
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
  /** It has work in progress, which changing what it may use stops. */
  working: boolean;
  /** Settings is open over the panel. */
  paused: boolean;
  openApps: () => void;
}) {
  const [facts, setFacts] = useState<SavedFact[]>();
  const [problem, setProblem] = useState("");
  const [granting, setGranting] = useState(false);
  const [usage, setUsage] = useState<Usage | "failed">();
  const id = profile?.id;
  useEffect(() => {
    if (tab !== "profile" || !id) return;
    let active = true;
    void api.usage(id).then((value) => { if (active) setUsage(value); }).catch(() => { if (active) setUsage("failed"); });
    return () => { active = false; };
  }, [api, id, tab]);
  useEffect(() => {
    if (tab !== "memory" || !id) return;
    let active = true;
    setFacts(undefined);
    void api.facts(id).then((items) => { if (active) setFacts(items); }).catch(() => { if (active) setFacts([]); });
    return () => { active = false; };
  }, [api, id, tab]);

  const scoped = id !== DEFAULT_COUNTERPART_ID;
  async function grant({ access, ...rest }: Partial<Grants>) {
    if (!profile) return;
    setProblem("");
    setGranting(true);
    try {
      changed(await api.updateCounterpart(profile.id, {
        revision: profile.revision, ...rest,
        ...(access && { workspace: access === "none" || !folder ? null : { root: folder, access } }),
      }));
    } catch (error) {
      setProblem(errorText(error, "Could not change what it can use."));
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
          {(["profile", "abilities", "activity", "memory"] as const).map((name) => (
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
          <h3>Last {typeof usage === "object" ? usage.days : 30} days</h3>
          <p className="panel-note">{!usage ? "Loading…" : usage === "failed" ? "Could not load usage." : usageText(usage)}</p>
          <p className="panel-note">Model: <span className="mono">{modelOf(profile, settings)}</span></p>
        </section>

        {scoped && <section className="panel-manage">
          {profile.status === "archived"
            ? <button type="button" className="button button-green" onClick={restore}><RotateCcw aria-hidden="true" />Restore {profile.name}</button>
            : <button type="button" className="quiet-button" onClick={archive}><Archive aria-hidden="true" />Archive {profile.name}</button>}
        </section>}
      </div>}

      {tab === "abilities" && profile && <div className="panel-body">
        {scoped ? <>
          <p className="panel-note">What {profile.name} can use. Anything that writes, sends or changes something waits for your approval.
            {working && ` Changing this stops what ${profile.name} is working on now.`}</p>
          {problem && <p role="alert" className="inline-error">{problem}</p>}
          <AbilityPicker api={api} name={profile.name} folder={folder} grants={grantsOf(profile, folder)} change={(next) => void grant(next)}
            disabled={granting || profile.status === "archived"} others={profiles.filter((item) => item.id !== id)} paused={paused} openApps={openApps} />
        </> : <Ability icon={Plug} on name="All of OpenDual's tools" detail="Notes, reminders, memory and everything you connected">Asks before writes</Ability>}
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
