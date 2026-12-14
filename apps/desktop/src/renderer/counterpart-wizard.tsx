import { useEffect, useRef, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import type { Conversation, CounterpartTemplate, CreateCounterpart, Settings, Traits } from "@opendual/protocol";
import { palette, type Color } from "./identity.tsx";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";

type Step = "role" | "identity" | "access" | "review";
const steps: Step[] = ["role", "identity", "access", "review"];
type Native = "anthropic" | "openai-compatible";

export interface Draft {
  template?: CounterpartTemplate;
  name: string;
  style: string;
  responsibilities: string;
  access: "none" | "read" | "write";
  provider: Native;
  modelId: string;
  color: Color;
  traits: Traits;
}

const starting: Record<string, { color: Color; traits: Traits }> = {
  personal: { color: "coral", traits: { tone: 35, detail: 30, initiative: 25 } },
  "senior-developer": { color: "sky", traits: { tone: 75, detail: 60, initiative: 35 } },
};
const dials = [
  { key: "tone", title: "Tone", left: "Gentle", right: "Direct" },
  { key: "detail", title: "Detail", left: "Brief", right: "Thorough" },
  { key: "initiative", title: "Initiative", left: "Asks first", right: "Proposes and acts" },
] as const;

/** A sample reply written from the dials, so the owner hears the personality before creating it. */
export function sampleReply(templateId: string | undefined, { tone, detail, initiative }: Traits): string {
  const direct = tone > 65, gentle = tone < 35, brief = detail < 35, thorough = detail > 65;
  const opener = direct ? "Two problems, one minor." : gentle ? "Nice work overall! A couple of small things:" : "Looks good. A few notes:";
  if (templateId === "senior-developer") {
    const body = brief ? "1. A retry can orphan a profile.\n2. No folder picker." : thorough
      ? "1. A retry can orphan a profile: the chat is created after the counterpart, and an edited retry is refused.\n2. There is no folder picker, so the grant is the host's folder.\n3. The Codex path has no end-to-end test."
      : "1. A retry can orphan a profile after a failed chat create.\n2. No folder picker yet.";
    const close = initiative > 65 ? "I've drafted the fixes. Approve and I'll write them." : initiative < 35 ? "Want me to look into either?" : "I can draft fixes for these if you like.";
    return `${opener}\n${body}\n${close}`;
  }
  if (templateId === "personal") {
    const plan = brief ? "Interview prep first, then the domain email." : "Your 13:00 interview is the big one, so prep comes first. After that, the domain email needs a reply before Friday.";
    return `${gentle ? "Good morning! " : ""}${plan}${initiative > 65 ? " I've drafted the reply for you to check." : " Want me to draft the reply?"}`;
  }
  return `${gentle ? "Happy to help! " : ""}Tell me what to handle and what I may touch.${initiative > 65 ? " I'll propose a first task." : " I'll ask before doing anything."}`;
}

/** What the host gets. Codex runs tools in its own sandbox, so a scoped counterpart names a native model instead. */
export function creationInput(id: string, draft: Draft, settings: Settings | undefined, folder: string | null): CreateCounterpart | undefined {
  const { template } = draft;
  if (!template || !draft.name.trim() || !draft.style.trim()) return undefined;
  const codex = settings?.provider === "codex";
  if (codex && !draft.modelId.trim()) return undefined;
  return {
    id, templateId: template.id, templateVersion: template.version,
    name: draft.name.trim(), role: template.role, style: draft.style.trim(),
    responsibilities: draft.responsibilities.split("\n").map((line) => line.trim()).filter(Boolean),
    model: codex ? { kind: "configured", provider: draft.provider, modelId: draft.modelId.trim() } : { kind: "inherit" },
    color: draft.color, traits: draft.traits,
    workspace: folder && draft.access !== "none" ? { root: folder, access: draft.access } : null,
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
  const [folder, setFolder] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("role");
  const [draft, setDraft] = useState<Draft>({
    name: "", style: "", responsibilities: "", access: "none", provider: "anthropic", modelId: "",
    color: "amber", traits: { tone: 50, detail: 50, initiative: 30 },
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void Promise.all([api.templates(), api.settings(), api.workspace()]).then(([items, saved, workspace]) => {
      if (!active) return;
      setTemplates(items);
      setSettings(saved);
      setFolder(workspace.path);
    }).catch((error: unknown) => { if (active) setProblem(errorText(error, "Could not load roles. Close and try again.")); });
    return () => { active = false; };
  }, [api]);

  function choose(template: CounterpartTemplate) {
    setDraft((current) => ({
      ...current, template,
      name: template.id === "custom" ? "" : template.role,
      style: template.style,
      responsibilities: template.responsibilities.join("\n"),
      access: template.id === "senior-developer" ? "write" : "none",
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

        {step === "identity" && <div className="wizard-persona">
          <fieldset>
            <legend>Give it a personality</legend>
            <div className="settings-grid wizard-grid">
              <label>Name<input value={draft.name} maxLength={80} autoFocus onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
              <div className="wizard-colors" role="radiogroup" aria-label="Signature colour">Signature colour
                <div>{(Object.keys(palette) as Color[]).map((color) => <button type="button" role="radio" key={color} aria-checked={draft.color === color}
                  aria-label={color} className="swatch" style={{ "--cp": palette[color] } as CSSProperties} onClick={() => setDraft({ ...draft, color })} />)}</div>
              </div>
            </div>
            {dials.map(({ key, title, left, right }) => <label className="wizard-dial" key={key}>
              <span><span>{left}</span><strong>{title}</strong><span>{right}</span></span>
              <input type="range" min={0} max={100} value={draft.traits[key]} style={{ accentColor: palette[draft.color] }}
                onChange={(event) => setDraft({ ...draft, traits: { ...draft.traits, [key]: Number(event.target.value) } })} />
            </label>)}
            <div className="settings-grid wizard-grid">
              <label className="wizard-wide">How it should communicate
                <textarea rows={2} maxLength={500} value={draft.style} onChange={(event) => setDraft({ ...draft, style: event.target.value })} /></label>
              <label className="wizard-wide">What it handles, one per line
                <textarea rows={3} value={draft.responsibilities} onChange={(event) => setDraft({ ...draft, responsibilities: event.target.value })} /></label>
            </div>
          </fieldset>
          <aside className="wizard-preview" aria-label="Preview" style={{ "--cp": palette[draft.color] } as CSSProperties}>
            <div className="panel-identity">
              <span className="avatar" style={{ width: 48, height: 48, fontSize: 20 }} aria-hidden="true">{(draft.name.trim() || "?").slice(0, 1).toUpperCase()}</span>
              <div><h3>{name}</h3><span className="role-chip">{draft.template?.role}</span></div>
            </div>
            <p className="wizard-sample">{sampleReply(draft.template?.id, draft.traits)}</p>
            <p className="panel-note">A sample written from your choices. The real replies come from your model.</p>
          </aside>
        </div>}

        {step === "access" && <fieldset>
          <legend>Project folder</legend>
          {folder ? <>
            <p className="settings-note">{name} can only open files inside the folder you grant. Every file it writes waits for your approval.</p>
            <p className="wizard-path" title={folder}>{folder}</p>
            {(["none", "read", "write"] as const).map((access) => <label key={access} className="wizard-choice">
              <input type="radio" name="access" checked={draft.access === access} onChange={() => setDraft({ ...draft, access })} />
              {access === "none" ? "No access" : access === "read" ? "Read files" : "Read files, and write after approval"}
            </label>)}
          </> : <p className="settings-note">No project folder is configured for OpenDual, so {name} starts without file access.
            You can create it now and grant a folder later.</p>}
          <p className="settings-note">Apps and shell commands are not available to counterparts yet.</p>
        </fieldset>}

        {step === "review" && <fieldset>
          <legend>Review</legend>
          <dl className="wizard-review">
            <dt>Name</dt><dd>{name} · {draft.template?.role}</dd>
            <dt>Handles</dt><dd>{draft.responsibilities.split("\n").filter((line) => line.trim()).join(", ") || "Nothing listed yet"}</dd>
            <dt>Files</dt><dd>{input?.workspace ? `${input.workspace.access === "write" ? "Read and write" : "Read only"} in ${input.workspace.root}` : "No access"}</dd>
            <dt>Asks first</dt><dd>Every file write and every fact it saves to memory</dd>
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
