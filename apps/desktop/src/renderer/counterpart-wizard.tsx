import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Conversation, CounterpartProfile, CounterpartTemplate, CreateCounterpart, Settings, Traits } from "@opendual/protocol";
import { AbilityPicker, appSlug, type Grants } from "./abilities.tsx";
import { appName } from "./apps.tsx";
import type { Color } from "@opendual/conversation";
import { lines, PersonaFields, type Persona } from "./persona.tsx";
import { FolderPicker } from "./folder.tsx";
import type { DesktopApi, FolderStatus } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";

type Step = "role" | "identity" | "access" | "review";
const steps: Step[] = ["role", "identity", "access", "review"];
type Native = "anthropic" | "openai-compatible";

export interface Draft extends Persona, Grants {
  template?: CounterpartTemplate;
  provider: Native;
  modelId: string;
}

const starting: Record<string, { color: Color; traits: Traits }> = {
  personal: { color: "coral", traits: { tone: 35, detail: 30, initiative: 25 } },
  "senior-developer": { color: "sky", traits: { tone: 75, detail: 60, initiative: 35 } },
  researcher: { color: "lilac", traits: { tone: 55, detail: 70, initiative: 40 } },
};

/** What the host gets. Codex runs tools in its own sandbox, so a scoped counterpart names a native model instead. */
export function creationInput(id: string, draft: Draft, settings: Settings | undefined, folder: string | null): CreateCounterpart | undefined {
  const { template } = draft;
  if (!template || !draft.name.trim() || !draft.style.trim()) return undefined;
  const codex = settings?.provider === "codex";
  if (codex && !draft.modelId.trim()) return undefined;
  return {
    id, templateId: template.id, templateVersion: template.version,
    name: draft.name.trim(), role: template.role, style: draft.style.trim(),
    responsibilities: lines(draft.responsibilities),
    model: codex ? { kind: "configured", provider: draft.provider, modelId: draft.modelId.trim() } : { kind: "inherit" },
    color: draft.color, traits: draft.traits,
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
    name: "", style: "", responsibilities: "", access: "none", web: false, apps: [], servers: [], provider: "anthropic", modelId: "",
    color: "amber", traits: { tone: 50, detail: 50, initiative: 30 },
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
      ...(starting[template.id] ?? { color: "amber", traits: { tone: 50, detail: 50, initiative: 30 } }),
    }));
    setStep("identity");
  }

  const input = creationInput(id, draft, settings, folder);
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
          {!templates && !problem && <p role="status">Loading…</p>}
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
          <p className="settings-note">Anything that writes, sends or changes something waits for your approval. You can skip this and change it later in its Abilities tab.</p>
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
            <dt>Web pages</dt><dd>{draft.web ? "Can open them, following your approval rules" : "No access"}</dd>
            <dt>Apps</dt><dd>{draft.apps.map((item) => `${appName(item.app)}${item.label ? ` (${item.label})` : ""}: ${item.access === "write" ? "reads, and acts after approval" : "reads"}`).join(", ") || "None"}</dd>
            {draft.servers.length > 0 && <><dt>MCP servers</dt><dd>{draft.servers.map((item) => item.name).join(", ")}</dd></>}
            <dt>Asks first</dt><dd>Everything it writes, sends or changes, and every fact it saves to memory</dd>
            <dt>Memory</dt><dd>Private. Share facts from Settings, Memory.</dd>
            <dt>Model</dt><dd>{settings?.provider === "codex" ? "Needs its own model (below)" : `Your default model, ${settings?.model ?? "loading"}`}</dd>
          </dl>
          {settings?.provider === "codex" && <div className="settings-grid">
            <p className="settings-note wizard-wide">Codex cannot ask before it acts, so this counterpart uses an API model. Save that provider's key in Settings, Model.</p>
            <label>Provider<select value={draft.provider} onChange={(event) => setDraft({ ...draft, provider: event.target.value as Native })}>
              <option value="anthropic">Anthropic</option>
              <option value="openai-compatible">OpenAI-compatible</option>
            </select></label>
            <label>Model ID<input value={draft.modelId} maxLength={200} placeholder="claude-sonnet-5-5" onChange={(event) => setDraft({ ...draft, modelId: event.target.value })} /></label>
          </div>}
        </fieldset>}
      </div>
      <footer className="settings-footer">
        {problem && <p role="alert" className="inline-error">{problem}</p>}
        {index > 0 && <button type="button" className="quiet-button" disabled={busy} onClick={() => setStep(steps[index - 1]!)}>Back</button>}
        {step !== "role" && step !== "review" && <button type="button" className="button button-green" disabled={!next} onClick={() => setStep(steps[index + 1]!)}>Continue</button>}
        {step === "review" && <button type="button" className="button button-green" disabled={!input || busy} onClick={() => void create()}>
          {busy ? "Creating" : "Create and open chat"}</button>}
      </footer>
    </dialog>
  );
}
