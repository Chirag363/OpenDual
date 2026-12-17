import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CodexStatus, ModelOption, Settings } from "@opendual/protocol";
import type { CredentialState, DesktopApi, FolderStatus } from "../shared/bridge.ts";
import { checkConnection, codexNextStep, errorText, isLocal, presetOf, presets, webAddress, zones, type Check } from "../shared/model-setup.ts";
import { FolderPicker } from "./folder.tsx";
import { tasksFor } from "./identity.tsx";
import { TwoCircles } from "./two-circles.tsx";

const steps = ["profile", "model", "folder", "first"] as const;
type Step = typeof steps[number];
const STEP_KEY = "opendual.setup";
const LATER_KEY = "opendual.setup.model-later";
const stepNames: Record<Step, string> = { profile: "You", model: "Model", folder: "Project folder", first: "First task" };

/** Where to pick up: the profile is saved in Settings, the later steps are remembered on this computer. */
function resumeAt(settings: Settings): Step {
  if (!settings.owner) return "profile";
  try { return steps.find((step) => step !== "profile" && step === localStorage.getItem(STEP_KEY)) ?? "model"; } catch { return "model"; }
}
function remember(step: Step | null) {
  try { if (step) localStorage.setItem(STEP_KEY, step); else localStorage.removeItem(STEP_KEY); } catch { /* setup resumes at the model step */ }
}

/** What to open once setup is done: a message ready to send, or the window that creates a counterpart. */
export type AfterSetup = { draft: string } | { create: true } | undefined;

/** First-run setup: who the owner is, which model to use, where it may work, and a first task. There is no account. */
export function Setup({ api, initial, finish }: { api: DesktopApi; initial: Settings; finish: (settings: Settings, next: AfterSetup) => void }) {
  const [settings, setSettings] = useState(initial);
  const [step, setStep] = useState<Step>(() => resumeAt(initial));
  /** The furthest step seen, so going back does not put the Dual to sleep. */
  const [reached, setReached] = useState(() => steps.indexOf(step));
  const [modelSkipped, setModelSkipped] = useState(() => { try { return localStorage.getItem(LATER_KEY) !== null; } catch { return false; } });
  const main = useRef<HTMLElement>(null);
  const shown = useRef(step);
  /** The name and time zone as they are typed, for the circles. */
  const [owner, setOwner] = useState<Settings["owner"]>();
  const [folder, setFolder] = useState<FolderStatus>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    void api.workspace().then((value) => { if (current) setFolder(value); }, () => {});
    return () => { current = false; };
  }, [api]);

  // The button that was pressed is gone, so a new step takes the focus and is read out. The first one focuses its field.
  useEffect(() => {
    if (shown.current !== step) main.current?.querySelector<HTMLElement>("h1")?.focus();
    shown.current = step;
  }, [step]);

  function skipModel(skipped: boolean) {
    setModelSkipped(skipped);
    try { if (skipped) localStorage.setItem(LATER_KEY, "1"); else localStorage.removeItem(LATER_KEY); } catch { /* only a label */ }
  }
  function go(next: Step) { remember(next); setProblem(""); setStep(next); setReached((most) => Math.max(most, steps.indexOf(next))); }
  async function save(change: Partial<Settings>) {
    setBusy(true);
    setProblem("");
    try {
      const saved = await api.saveSettings({ ...settings, ...change });
      setSettings(saved);
      return saved;
    } catch (error) {
      setProblem(errorText(error, "Could not save."));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  async function done(next: AfterSetup) {
    const saved = await save({ setupDone: true });
    if (!saved) return;
    remember(null);
    skipModel(false);
    finish(saved, next);
  }

  const index = steps.indexOf(step);
  const codex = settings.provider === "codex";
  const person = owner ?? settings.owner;
  const name = settings.owner?.name;
  return (
    <div className="setup">
      <main className="setup-main" ref={main}>
        <header className="setup-top">
          <div className="brand"><span className="brand-mark" aria-hidden="true" /><span>OpenDual</span></div>
          <p id="setup-step">Step {index + 1} of {steps.length}<span aria-hidden="true"> · </span><span>{stepNames[step]}</span></p>
        </header>
        {step === "profile" && <Profile settings={settings} busy={busy} typed={setOwner} save={(owner) => void save({ owner }).then((saved) => { if (saved) go("model"); })} />}
        {step === "model" && <Model name={name} api={api} settings={settings} saving={busy} back={() => go("profile")}
          later={() => { skipModel(true); go("folder"); }}
          save={(change) => void save(change).then((saved) => { if (saved) { skipModel(false); go("folder"); } })} />}
        {step === "folder" && <section aria-labelledby="setup-title">
          <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">Now give it somewhere to work.</h1>
          <p>Choose a project or a folder of documents. {codex ? "Codex starts there." : "OpenDual's file tools stay inside it."}</p>
          <FolderPicker api={api} folder={folder} changed={setFolder} />
          <ul className="setup-list">
            <li>{codex ? "Codex looks at files here with its own tools, and starts read-only." : "It opens files here when a task needs them. What it reads goes to the model you chose."}</li>
            <li>{codex ? "You can let it edit files from the bar above the message box." : "It asks you before it saves a file or runs a command."}</li>
            <li>You can change the folder any time in Settings.</li>
          </ul>
          <div className="setup-actions">
            <button type="button" className="quiet-button" onClick={() => go("model")}>Back</button>
            <button type="button" className="button button-green" onClick={() => go("first")}>{folder?.own === false ? "Continue" : "Continue without one"}</button>
          </div>
        </section>}
        {step === "first" && <section aria-labelledby="setup-title">
          <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">Meet your Dual. What should it do first?</h1>
          <p>Pick one and it goes in the message box for you to read and send.
            {codex ? " Codex works in its own sandbox and doesn't stop to ask." : " When a task saves something, a card in the chat asks you first."}</p>
          <div className="setup-tasks">
            {tasksFor(codex, folder?.own === false).map(({ icon: Icon, label, text }) => <button type="button" key={label} disabled={busy} onClick={() => void done({ draft: text })}>
              <Icon aria-hidden="true" /><strong>{label}</strong><span>{text}</span>
            </button>)}
          </div>
          <p>Want a specialist? <button type="button" className="link-button" disabled={busy} onClick={() => void done({ create: true })}>Create a counterpart</button> such
            as a Senior Developer or a Researcher, with its own memory and only the access you give it.</p>
          <div className="setup-actions">
            <button type="button" className="quiet-button" onClick={() => go("folder")}>Back</button>
            <button type="button" className="button button-line" disabled={busy} onClick={() => void done(undefined)}>Skip and start</button>
          </div>
        </section>}
        {problem && <p className="inline-error" role="alert">{problem}</p>}
      </main>
      <aside className="setup-side">
        <TwoCircles step={index} name={person?.name.trim() ?? ""} place={person?.timeZone.split("/").at(-1)?.replaceAll("_", " ") ?? ""}
          model={reached > steps.indexOf("model") && !modelSkipped ? presetOf(settings).name.replace(/ \(.*/, "") : undefined}
          folder={reached > steps.indexOf("model") && folder?.own === false ? folder.path?.split(/[\\/]/).at(-1) : undefined} />
        <p className="setup-line">{step === "first" && "One human. Two presences."}</p>
        <p className="setup-private">No account and no sign-up. Your chats, notes and memory are kept on this computer. Only what a task needs goes to the model you choose.</p>
      </aside>
    </div>
  );
}

function Profile({ settings, busy, typed, save }: { settings: Settings; busy: boolean; typed: (owner: NonNullable<Settings["owner"]>) => void; save: (owner: NonNullable<Settings["owner"]>) => void }) {
  const [name, setName] = useState(settings.owner?.name ?? "");
  const [timeZone, setTimeZone] = useState(settings.owner?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  return <form aria-labelledby="setup-title" onSubmit={(event) => { event.preventDefault(); save({ name: name.trim(), timeZone }); }}>
    <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">First, who are you?</h1>
    <p>OpenDual is your digital counterpart. It runs on this computer, works for you, and asks before it changes anything.</p>
    <fieldset disabled={busy}>
      <div className="settings-grid">
        <label>Your name<input required autoFocus={!settings.owner} maxLength={80} autoComplete="name" value={name} onChange={(event) => { setName(event.target.value); typed({ name: event.target.value, timeZone }); }} /></label>
        <label>Time zone<select value={timeZone} onChange={(event) => { setTimeZone(event.target.value); typed({ name, timeZone: event.target.value }); }}>
          {zones(timeZone).map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
        </select></label>
      </div>
    </fieldset>
    <div className="setup-actions"><span /><button type="submit" className="button button-green" disabled={busy || !name.trim()}>Continue</button></div>
  </form>;
}

type Kind = "codex" | "key" | "local";
const kinds: { id: Kind; name: string; detail: string }[] = [
  { id: "codex", name: "My ChatGPT plan", detail: "Through the Codex app, with no key. Codex brings its own tools, so OpenDual's notes, reminders and approval cards are off." },
  { id: "key", name: "An API key", detail: "From Anthropic, OpenAI, Google and others. You pay them for what you use. Everything in OpenDual works." },
  { id: "local", name: "A model on this computer", detail: "With Ollama or LM Studio. Free, and your chats stay here. Needs a capable machine." },
];
const kindOf = (id: string): Kind => id === "codex" ? "codex" : isLocal(presets.find((item) => item.id === id)?.baseUrl) ? "local" : "key";

function Model({ name, api, settings, saving, back, later, save }: {
  name?: string; api: DesktopApi; settings: Settings; saving: boolean; back: () => void; later: () => void;
  save: (change: Partial<Settings>) => void;
}) {
  const [choice, setChoice] = useState(() => ({ provider: settings.provider, baseUrl: settings.baseUrl, model: settings.model }));
  // "Other server" with no address yet would read as OpenAI, so it is remembered apart from the address.
  const [custom, setCustom] = useState(() => presetOf(settings).id === "custom");
  const preset = custom ? presets.at(-1)! : presetOf(choice);
  const kind = kindOf(preset.id);
  const [codex, setCodex] = useState<CodexStatus>();
  const [codexChecks, recheck] = useState(0);
  const [credential, setCredential] = useState<CredentialState>();
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [check, setCheck] = useState<Check>();
  const [connecting, setConnecting] = useState(false);
  const busy = saving || connecting;
  const addressed = !custom || webAddress(choice.baseUrl);
  const keyed = (credential?.source ?? "missing") !== "missing";

  useEffect(() => {
    let current = true;
    setCodex(undefined);
    void api.codexStatus().then((value) => { if (current) setCodex(value); }, () => { if (current) setCodex({ found: false, signedIn: null }); });
    return () => { current = false; };
  }, [api, codexChecks]);
  useEffect(() => {
    let current = true;
    setCredential(undefined);
    // Without an address, a custom server's key would be looked up (and saved) for OpenAI.
    if (choice.provider === "codex" || !addressed) return;
    void api.credential(choice.provider, choice.baseUrl).then((value) => { if (current) setCredential(value); }, () => {});
    return () => { current = false; };
  }, [api, choice.provider, choice.baseUrl, addressed]);
  useEffect(() => {
    let current = true;
    setModels([]);
    // The list needs a key, except from local servers.
    if (choice.provider === "codex" || (!isLocal(choice.baseUrl) && !keyed)) return;
    void api.models(choice.provider, choice.baseUrl).then((list) => { if (current) setModels(list); }, () => {});
    return () => { current = false; };
  }, [api, choice.provider, choice.baseUrl, keyed]);

  function change(next: Partial<typeof choice>) { setCheck(undefined); setChoice((current) => ({ ...current, ...next })); }
  function pick(id: string) {
    const next = presets.find((item) => item.id === id)!;
    setCustom(next.id === "custom");
    setKey(""); // a key typed for one server is never saved for another
    change({ provider: next.provider, baseUrl: next.baseUrl, model: next.provider === "codex" ? "default" : "" });
  }

  const codexStep = codex && codexNextStep(codex);
  const needsKey = kind === "key" && !custom;
  const ready = kind === "codex" ? Boolean(codex && !codexStep) : addressed && (!needsKey || keyed || Boolean(key.trim()));

  /** One button: save the key if one was typed, ask the provider for its models, and go on once the chosen one is there. */
  // ponytail: a provider that lists models without checking the key lets a wrong key through until the first message.
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    const { provider, baseUrl } = choice;
    const model = choice.model.trim();
    if (provider === "codex") return save({ provider, model: model || "default", baseUrl: undefined, fastModel: undefined });
    setConnecting(true);
    setCheck(undefined);
    try {
      if (key.trim()) {
        setCredential(await api.saveKey(provider, key.trim(), baseUrl));
        setKey("");
      }
      const list = await api.models(provider, baseUrl);
      setModels(list);
      if (!model) {
        const standard = list.find((item) => item.isDefault);
        if (standard) setChoice((current) => ({ ...current, model: standard.id }));
        setCheck({ ok: true, text: `Connected to ${preset.name}.`, next: standard ? "Continue with this model, or choose another." : "Now choose a model." });
        return;
      }
      const result = checkConnection({ provider, baseUrl, model }, { models: list });
      setCheck(result);
      if (result.ok) save({ provider, model, baseUrl, fastModel: undefined });
    } catch (error) {
      setCheck(checkConnection({ provider, baseUrl, model }, { error: errorText(error, "Could not reach the provider.") }));
    } finally {
      setConnecting(false);
    }
  }

  return <form aria-labelledby="setup-title" onSubmit={(event) => void connect(event)}>
    <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">{name && `Hi ${name}. `}Give your Dual a mind.</h1>
    <p>It thinks with a model you choose. Nothing comes built in, so use one you already have.</p>
    <fieldset disabled={busy}>
      <legend className="sr-only">Where the model comes from</legend>
      <div className="setup-kinds">
        {kinds.map(({ id, name, detail }) => <label key={id}>
          <input type="radio" name="kind" checked={kind === id} onChange={() => pick(id === "codex" ? "codex" : id === "local" ? "ollama" : "anthropic")} />
          <span><strong>{name}</strong><span>{detail}</span>
            {id === "codex" && codex && !codexStep && <em>Ready: {codex.signedIn}</em>}</span>
        </label>)}
      </div>
      {kind === "codex" && <div className="setup-codex" role="status">
        <p>{!codex ? "Looking for Codex…" : codexStep ?? "Codex is ready. OpenDual never sees your ChatGPT sign-in."}</p>
        {codexStep && <button type="button" className="button button-line" onClick={() => recheck((count) => count + 1)}>Check again</button>}
      </div>}
      {kind !== "codex" && <div className="settings-grid">
        <label>{kind === "local" ? "App" : "Provider"}<select value={preset.id} onChange={(event) => pick(event.target.value)}>
          {presets.filter((item) => kindOf(item.id) === kind).map((item) => <option key={item.id} value={item.id}>{item.name.replace(" (on this computer)", "")}</option>)}
        </select></label>
        {custom && <label>Server URL<input type="url" required maxLength={2048} placeholder="https://example.com/v1"
          value={choice.baseUrl ?? ""} onChange={(event) => { setKey(""); change({ baseUrl: event.target.value || undefined }); }} /></label>}
        {kind === "key" && <label>API key{custom ? " (if it needs one)" : ""}<input type="password" autoComplete="off" maxLength={4096} disabled={!credential?.available}
          placeholder={credential?.source === "stored" ? "Saved. Paste a new one to replace it" : credential?.source === "environment" ? "Using a key from the environment" : "Paste your key"}
          value={key} onChange={(event) => { setCheck(undefined); setKey(event.target.value); }} /></label>}
        {(kind === "local" || keyed || custom) && <label>Model{models.length
          ? <select value={choice.model} onChange={(event) => change({ model: event.target.value })}>
            {!models.some((model) => model.id === choice.model) && <option value={choice.model}>{choice.model || "Choose a model"}</option>}
            {models.map((model) => <option key={model.id} value={model.id}>{model.name ?? model.id}{model.isDefault ? " (default)" : ""}</option>)}
          </select>
          : <input maxLength={160} placeholder="Listed once connected" value={choice.model} onChange={(event) => change({ model: event.target.value })} />}</label>}
      </div>}
      {needsKey && preset.keys && !keyed && <p className="settings-note">Create a key at{" "}
        <button type="button" className="link-button" onClick={() => void api.openLink(preset.keys!).catch(() => {})}>{new URL(preset.keys).hostname}</button>.
        It is encrypted on this computer and sent only to {preset.name}.</p>}
      {kind === "local" && <p className="settings-note">Open {preset.name.replace(" (on this computer)", "")} and download a model in it first.</p>}
      {kind === "key" && credential && !credential.available && <p className="inline-error">Secure storage is unavailable on this device, so a key can't be saved.</p>}
    </fieldset>
    <p role="status" className={check && !check.ok ? "inline-error" : "key-state"}>{connecting ? "Connecting…" : check && <>{check.text}{check.next && <><br />{check.next}</>}</>}</p>
    <div className="setup-actions">
      <button type="button" className="quiet-button" disabled={busy} onClick={back}>Back</button>
      {/* Offline, or no key yet: setup must not trap anyone, and Settings is the way back. */}
      <button type="button" className="quiet-button setup-later" disabled={busy} onClick={later}>Do this later</button>
      <button type="submit" className="button button-green" disabled={!ready || busy}>{kind === "codex" || (choice.model.trim() && !key.trim()) ? "Continue" : "Connect"}</button>
    </div>
  </form>;
}
