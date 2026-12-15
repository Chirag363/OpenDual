import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type Activity, type CounterpartProfile, type Settings } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { colorKey } from "@opendual/conversation";
import { lines, PersonaFields, type Persona } from "./persona.tsx";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function Frame({ title, dismiss, footer, wide, children }: { title: string; dismiss: () => void; footer: ReactNode; wide?: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className={`settings ${wide ? "counterpart-wizard" : "confirm-dialog"}`} aria-labelledby={id} onCancel={dismiss}>
    <header className="settings-heading">
      <h2 id={id}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close" onClick={dismiss}><X aria-hidden="true" /></button>
    </header>
    <div className="settings-body">{children}</div>
    <footer className="settings-footer">{footer}</footer>
  </dialog>;
}

/** Change a counterpart's name, role and personality. A request in progress stops, since it started under the old profile. */
export function EditCounterpart({ api, profile, settings, working, dismiss, saved, reload }: {
  api: DesktopApi;
  profile: CounterpartProfile;
  settings: Settings | undefined;
  working: boolean;
  dismiss: () => void;
  saved: (profile: CounterpartProfile) => void;
  /** Loads the profiles again, so a retry after a refused change uses the latest revision. */
  reload: () => void;
}) {
  const [persona, setPersona] = useState<Persona>(() => ({
    name: profile.name, style: profile.style, responsibilities: profile.responsibilities.join("\n"),
    color: colorKey(profile), traits: profile.traits ?? { tone: 50, detail: 50, initiative: 30 },
  }));
  const [role, setRole] = useState(profile.role);
  // Codex cannot ask before it acts, so under a Codex default a counterpart names its own API model.
  const isDefault = profile.id === DEFAULT_COUNTERPART_ID;
  const codex = settings?.provider === "codex" && !isDefault;
  const [model, setModel] = useState(() => profile.model.kind === "configured"
    ? { provider: profile.model.provider ?? "anthropic", modelId: profile.model.modelId } : { provider: "anthropic" as const, modelId: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const valid = !!persona.name.trim() && !!persona.style.trim() && !!role.trim() && (!codex || !!model.modelId.trim());

  async function save() {
    setBusy(true);
    setProblem("");
    try {
      saved(await api.updateCounterpart(profile.id, isDefault ? { revision: profile.revision, name: persona.name.trim(), color: persona.color } : {
        revision: profile.revision, name: persona.name.trim(), role: role.trim(), style: persona.style.trim(),
        responsibilities: lines(persona.responsibilities), color: persona.color, traits: persona.traits,
        ...(codex && { model: { kind: "configured", provider: model.provider, modelId: model.modelId.trim() } }),
      }));
    } catch (error) {
      setProblem(errorText(error, "Could not save the changes."));
      setBusy(false);
      reload();
    }
  }

  return <Frame title={`Edit ${profile.name}`} dismiss={dismiss} wide={!isDefault} footer={<>
    {problem ? <p role="alert" className="inline-error">{problem}</p> : working && <p>Saving stops what {profile.name} is working on now.</p>}
    <button type="button" className="quiet-button" onClick={dismiss}>Cancel</button>
    <button type="button" className="button button-green" disabled={!valid || busy} onClick={() => void save()}>{busy ? "Saving" : "Save changes"}</button>
  </>}>
    <PersonaFields persona={persona} set={(change) => setPersona((current) => ({ ...current, ...change }))} role={role.trim()} templateId={profile.templateId}
      nameOnly={isDefault}>
      <label className="wizard-wide">Role<input value={role} maxLength={80} onChange={(event) => setRole(event.target.value)} /></label>
    </PersonaFields>
    {codex && <fieldset className="edit-model">
      <legend>Its model</legend>
      <p className="settings-note">Codex cannot ask before it acts, so {profile.name} uses an API model. Save that provider's key in Settings, Model.</p>
      <div className="settings-grid">
        <label>Provider<select value={model.provider} onChange={(event) => setModel({ ...model, provider: event.target.value as typeof model.provider })}>
          <option value="anthropic">Anthropic</option>
          <option value="openai-compatible">OpenAI-compatible</option>
        </select></label>
        <label>Model ID<input value={model.modelId} maxLength={200} placeholder="claude-sonnet-5-5" onChange={(event) => setModel({ ...model, modelId: event.target.value })} /></label>
      </div>
    </fieldset>}
  </Frame>;
}

/** Says what archiving stops before it happens. Everything it keeps comes back on restore. */
export function ArchiveCounterpart({ api, profile, activity, dismiss, saved, reload }: {
  api: DesktopApi;
  profile: CounterpartProfile;
  activity: Activity[];
  dismiss: () => void;
  saved: (profile: CounterpartProfile) => void;
  /** Loads the profiles again, so a retry after a refused change uses the latest revision. */
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const mine = activity.filter((item) => item.counterpartId === profile.id);
  const working = mine.filter((item) => item.state === "working").length;
  const waiting = mine.length - working;

  async function archive() {
    setBusy(true);
    setProblem("");
    try {
      saved(await api.updateCounterpart(profile.id, { revision: profile.revision, status: "archived" }));
    } catch (error) {
      setProblem(errorText(error, "Could not archive it."));
      setBusy(false);
      reload();
    }
  }

  return <Frame title={`Archive ${profile.name}?`} dismiss={dismiss} footer={<>
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    <button type="button" className="quiet-button" onClick={dismiss}>Cancel</button>
    <button type="button" className="button button-line" disabled={busy} onClick={() => void archive()}>{busy ? "Archiving" : "Archive"}</button>
  </>}>
    <ul className="archive-preview">
      <li>{working ? `${plural(working, "chat")} in progress stop now.` : "Nothing is in progress, so no work stops."}</li>
      {waiting > 0 && <li>{plural(waiting, "chat")} waiting for your approval {waiting === 1 ? "is" : "are"} cancelled.</li>}
      <li>Its routines and reminders pause until you restore it.</li>
      <li>Its chats, memory and folder access are kept. You can read the chats and restore {profile.name} at any time.</li>
    </ul>
  </Frame>;
}
