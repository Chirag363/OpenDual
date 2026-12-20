import { useEffect, useRef, useState } from "react";
import { SkeletonRows } from "./skeleton.tsx";
import { X } from "lucide-react";
import type { Conversation, CounterpartProfile, CounterpartTemplate, CreateCounterpart, Settings, Traits } from "@opendual/protocol";
import { AbilityPicker, appSlug, type Grants } from "./abilities.tsx";
import { appName } from "./apps.tsx";
import { avatarPresetForTemplate, type Color } from "@opendual/conversation";
import { lines, PersonaFields, type Persona } from "./persona.tsx";
import { FolderPicker } from "./folder.tsx";
import { modelOf } from "./profile-panel.tsx";
import type { DesktopApi, FolderStatus } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";

type Step = "role" | "identity" | "access" | "review";
const steps: Step[] = ["role", "identity", "access", "review"];

export interface Draft extends Persona, Grants {
  template?: CounterpartTemplate;
}

const starting: Record<string, { color: Color; traits: Traits }> = {
  personal: { color: "coral", traits: { tone: 35, detail: 30, initiative: 25 } },
  "senior-developer": { color: "sky", traits: { tone: 75, detail: 60, initiative: 35 } },
  researcher: { color: "lilac", traits: { tone: 55, detail: 70, initiative: 40 } },
};

/** What the host gets. */
export function creationInput(id: string, draft: Draft, folder: string | null): CreateCounterpart | undefined {
  const { template } = draft;
  if (!template || !draft.name.trim() || !draft.style.trim()) return undefined;
  return {
    id, templateId: template.id, templateVersion: template.version,
    name: draft.name.trim(), role: template.role, style: draft.style.trim(),
    responsibilities: lines(draft.responsibilities),
    model: { kind: "inherit" },
    color: draft.color, avatar: draft.avatar, traits: draft.traits,
    workspace: folder && draft.access !== "none" ? { root: folder, access: draft.access } : null,
    ...(draft.web && { web: true }), ...(draft.apps.length > 0 && { apps: draft.apps }), ...(draft.servers.length > 0 && { servers: draft.servers }),
  };
}

/** Choose a role, name it, grant a project folder, review, then open its first chat with a suggested task. */
export function CounterpartWizard({ api, dismiss, finish }: {
  api: DesktopApi;
  dismiss: () => void;
  finish: (conversation: Conversation, firstTask: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // One id for every attempt, so a retry after a lost response finds the same counterpart.
  const [id] = useState(() => crypto.randomUUID());
  const [templates, setTemplates] = useState<CounterpartTemplate[]>();
  const [settings, setSettings] = useState<Settings>();
  const [status, setStatus] = useState<FolderStatus>();
  const folder = status?.path ?? null;
  const [profiles, setProfiles] = useState<CounterpartProfile[]>([]);
  const [step, setStep] = useState<Step>("role");
  const [draft, setDraft] = useState<Draft>({
    name: "", style: "", responsibilities: "", access: "none", web: false, apps: [], servers: [],
    color: "amber", avatar: { kind: "preset", id: avatarPresetForTemplate(undefined) }, traits: { tone: 50, detail: 50, initiative: 30 },
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void api.counterparts().then((items) => { if (active) setProfiles(items); }).catch(() => {}); // only names who else shares an app
    void Promise.all([api.templates(), api.settings(), api.workspace()]).then(([items, saved, workspace]) => {
      if (!active) return;
      setTemplates(items);
      setSettings(saved);
      setStatus(workspace);
    }).catch((error: unknown) => { if (active) setProblem(errorText(error, "Could not load roles. Close and try again.")); });
    return () => { active = false; };
  }, [api]);

  function choose(template: CounterpartTemplate) {
    setDraft((current) => ({
      ...current, template,
      name: template.id === "custom" ? "" : template.role,
      style: template.style,
      responsibilities: template.responsibilities.join("\n"),
      // Suggestions only set the switches on the next step: nothing is granted until the owner creates it.
      access: template.suggestedTools.includes("write_file") ? "write" : "none",
      web: template.suggestedTools.includes("web_fetch"), apps: [], servers: [],
      avatar: { kind: "preset", id: avatarPresetForTemplate(template.id) },
      ...(starting[template.id] ?? { color: "amber", traits: { tone: 50, detail: 50, initiative: 30 } }),
    }));
    setStep("identity");
  }

  const input = creationInput(id, draft, folder);
  async function create() {
    if (!input || !draft.template) return;
    setBusy(true);
    setProblem("");
    try {
      const profile = await api.createCounterpart(input);
      const conversation = await api.create(profile.name, profile.id);
      finish(conversation, draft.template.firstTask);
    } catch (error) {
      setProblem(errorText(error, "Could not create the counterpart."));
    } finally {
      setBusy(false);
    }
  }

  const index = steps.indexOf(step);
  const name = draft.name.trim() || "This counterpart";
  const next = step === "identity" ? !!draft.name.trim() && !!draft.style.trim() : true;
  return (
    <dialog ref={dialog} className="settings counterpart-wizard" aria-labelledby="wizard-title" onCancel={dismiss}>
      <header className="settings-heading">
        <h2 id="wizard-title">Create counterpart</h2>
        <span className="setup-progress" aria-label={`Step ${index + 1} of 4`}>{index + 1} / 4</span>
        <button type="button" className="icon-button" aria-label="Close" onClick={dismiss}><X aria-hidden="true" /></button>
      </header>
      <div className="settings-body">
        {step === "role" && <fieldset>
          <legend>Choose a role</legend>
          <p className="settings-note">Each counterpart has its own chats and memory. It can only use what you grant it.</p>
          {!templates && !problem && <SkeletonRows rows={3} label="Loading templates" />}
          <div className="setup-tasks">
            {templates?.map((template) => <button type="button" key={template.id} aria-pressed={draft.template?.id === template.id} onClick={() => choose(template)}>
              <strong>{template.role}</strong>
              <span>{template.description}</span>
              {template.responsibilities.length > 0 && <span>Can: {template.responsibilities.join(", ").toLowerCase()}</span>}
            </button>)}
          </div>
        </fieldset>}

        {step === "identity" && <PersonaFields persona={draft} set={(change) => setDraft({ ...draft, ...change })}
          role={draft.template?.role} templateId={draft.template?.id} />}

        {step === "access" && <fieldset>
          <legend>What {name} can use</legend>
          <p className="settings-note">Enabled tools run automatically, including actions that send or change things. You can change these later in its Abilities tab.</p>
          <FolderPicker api={api} folder={status} changed={setStatus} />
          <AbilityPicker api={api} name={name} folder={folder} grants={draft} change={(next) => setDraft((current) => ({ ...current, ...next }))}
            suggested={draft.template?.suggestedApps.map(appSlug)} others={profiles} />
        </fieldset>}

        {step === "review" && <fieldset>
          <legend>Review</legend>
          <dl className="wizard-review">
            <dt>Name</dt><dd>{name} · {draft.template?.role}</dd>
            <dt>Handles</dt><dd>{draft.responsibilities.split("\n").filter((line) => line.trim()).join(", ") || "Nothing listed yet"}</dd>
            <dt>Files</dt><dd>{input?.workspace ? `${input.workspace.access === "write" ? "Read and write" : "Read only"} in ${input.workspace.root}` : "No access"}</dd>
            <dt>Web pages</dt><dd>{draft.web ? "Can open them" : "No access"}</dd>
            <dt>Apps</dt><dd>{draft.apps.map((item) => `${appName(item.app)}${item.label ? ` (${item.label})` : ""}: available actions`).join(", ") || "None"}</dd>
            {draft.servers.length > 0 && <><dt>MCP servers</dt><dd>{draft.servers.map((item) => item.name).join(", ")}</dd></>}
            <dt>Asks first</dt><dd>Everything it writes, sends or changes, and every fact it saves to memory</dd>
            <dt>Memory</dt><dd>Private. Share facts from Settings, Memory.</dd>
            <dt>Model</dt><dd>Your default model, {settings ? modelOf(undefined, settings) : "loading"}</dd>
          </dl>
        </fieldset>}
      </div>
      <footer className="settings-footer">
        {problem && <p role="alert" className="inline-error">{problem}</p>}
        {index > 0 && <button type="button" className="quiet-button" disabled={busy} onClick={() => setStep(steps[index - 1]!)}>Back</button>}
        {step !== "role" && step !== "review" && <button type="button" className="button button-primary" disabled={!next} onClick={() => setStep(steps[index + 1]!)}>Continue</button>}
        {step === "review" && <button type="button" className="button button-primary" disabled={!input || busy} onClick={() => void create()}>
          {busy ? "Creating" : "Create and open chat"}</button>}
      </footer>
    </dialog>
  );
}
