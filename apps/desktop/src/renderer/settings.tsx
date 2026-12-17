import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Activity, Blocks, Cpu, FolderOpen, Monitor, Moon, Palette, Plug, Search, ShieldCheck, Smartphone, Sun, UserRound, Wallet, X, type LucideIcon } from "lucide-react";
import type { ActionClass, CodexStatus, Decision, ModelOption, Settings } from "@opendual/protocol";
import type { CredentialState, DesktopApi, FolderStatus } from "../shared/bridge.ts";
import { AppsSection } from "./apps.tsx";
import { MemorySection } from "./memory.tsx";
import { Brain } from "lucide-react";
import { words } from "@opendual/conversation";
import { McpSection } from "./mcp.tsx";
import { checkConnection, codexNextStep, errorText, presetOf, presets, webAddress, zones, type Check } from "../shared/model-setup.ts";
import { FolderPicker } from "./folder.tsx";
import { builtInTools } from "../shared/tool-list.ts";
import { PhoneSection } from "./phone.tsx";
import { SpendingSection } from "./spending.tsx";
import { StatusSection } from "./status.tsx";
import { readQuietHours, type QuietHours } from "./quiet.ts";
import { applyTheme, readTheme, type Theme } from "./theme.ts";

export type SettingsTab = "model" | "folder" | "you" | "memory" | "approvals" | "apps" | "mcp" | "phone" | "spending" | "status" | "appearance";
type Tab = SettingsTab;
interface Section { id: Tab; label: string; icon: LucideIcon; keywords: string }
/** Grouped by what a setting belongs to: this computer, the owner, or this window. */
const groups: { label: string; sections: Section[] }[] = [
  { label: "This computer", sections: [
    { id: "model", label: "Model", icon: Cpu, keywords: "provider api key codex anthropic openai embeddings fast effort memory search" },
    { id: "folder", label: "Project folder", icon: FolderOpen, keywords: "files workspace code git directory" },
    { id: "apps", label: "Apps", icon: Blocks, keywords: "gmail calendar composio connect watch email" },
    { id: "mcp", label: "MCP servers", icon: Plug, keywords: "tools server" },
    { id: "phone", label: "Phone", icon: Smartphone, keywords: "android mobile pair companion" },
    { id: "spending", label: "Spending", icon: Wallet, keywords: "cost tokens usage money budget limit export csv" },
    { id: "status", label: "Status", icon: Activity, keywords: "host diagnostics version data folder restart" },
  ] },
  { label: "You", sections: [
    { id: "you", label: "About you", icon: UserRound, keywords: "name time zone notes rules owner profile shared" },
    { id: "memory", label: "Memory", icon: Brain, keywords: "facts share forget remember" },
    { id: "approvals", label: "Approval rules", icon: ShieldCheck, keywords: "policy allow ask deny permissions" },
  ] },
  { label: "This app", sections: [
    { id: "appearance", label: "Appearance", icon: Palette, keywords: "theme dark light quiet hours notifications" },
  ] },
];
/** The sections whose name or keywords hold every word of the search. */
export function matching(query: string): typeof groups {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return groups.map((group) => ({ ...group, sections: group.sections.filter(({ label, keywords }) =>
    words.every((word) => `${group.label} ${label} ${keywords}`.toLowerCase().includes(word))) }))
    .filter((group) => group.sections.length);
}
const themes: { id: Theme; label: string; icon: LucideIcon }[] = [
  { id: "system", label: "System", icon: Monitor },
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
];

function FolderSection({ api, moved }: { api: DesktopApi; moved: (folder: FolderStatus) => void }) {
  const [folder, setFolder] = useState<FolderStatus>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    void api.workspace().then((value) => { if (current) setFolder(value); }, (error: unknown) => { if (current) setProblem(errorText(error, "Could not load the folder.")); });
    return () => { current = false; };
  }, [api]);
  return <fieldset>
    <legend>Project folder</legend>
    <p className="settings-note">The one folder OpenDual can work in. It reads files there when a task needs them, and asks before it saves or runs anything.</p>
    <FolderPicker api={api} folder={folder} changed={(next) => { setFolder(next); moved(next); }} />
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    <p className="settings-note">After a change, counterparts that worked in the old folder have no file access until you turn it on again in their Abilities tab.
      Nothing in the old folder is moved or deleted.</p>
  </fieldset>;
}

/** Applies at once and is remembered on this computer; it is not part of the host's settings. */
function AppearanceSection() {
  const [theme, setTheme] = useState(readTheme);
  const [hours, setHours] = useState(readQuietHours);
  const [failed, setFailed] = useState(false);
  function change(next: QuietHours) {
    setHours(next);
    try { localStorage.setItem("opendual.quiet", JSON.stringify(next)); setFailed(false); }
    catch { setFailed(true); }
  }
  return (<>
    <fieldset>
      <legend>Theme</legend>
      <p className="settings-note">System follows the light or dark setting of Windows.</p>
      <div className="segmented" role="radiogroup" aria-label="Theme">
        {themes.map(({ id, label, icon: Icon }) => <label key={id}>
          <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => { setTheme(id); applyTheme(id); }} />
          <Icon aria-hidden="true" />{label}
        </label>)}
      </div>
    </fieldset>
    <fieldset>
      <legend>Quiet hours</legend>
      <label className="phone-toggle"><input type="checkbox" checked={hours.enabled}
        onChange={(event) => change({ ...hours, enabled: event.target.checked })} />Hide unread dots for finished work</label>
      <p className="settings-note">Uses this computer’s clock. Approvals stay visible and routines still run.</p>
      {hours.enabled && <div className="settings-grid">
        {(["start", "end"] as const).map((key) => <label key={key}>{key === "start" ? "From" : "Until"}
          <input type="time" value={hours[key]} onChange={(event) => { if (event.target.value) change({ ...hours, [key]: event.target.value }); }} />
        </label>)}
      </div>}
      {hours.enabled && hours.start === hours.end && <p className="settings-note">Choose different times to mute notifications.</p>}
      {failed && <p role="alert">Could not save quiet hours on this computer.</p>}
    </fieldset>
  </>);
}

const classes: Record<ActionClass, string> = { read: "Reading", write: "Writing", external: "Acting outside this computer", commitment: "Making commitments" };
const classNames = Object.keys(classes) as ActionClass[];
const decisions: Decision[] = ["allow", "ask", "deny"];
const efforts: Settings["effort"][] = ["low", "medium", "high", "xhigh", "max"];
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function SettingsDialog({ api, dismiss, initial = "model" }: { api: DesktopApi; dismiss: () => void; initial?: SettingsTab }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fastModels = useId();
  const [settings, setSettings] = useState<Settings>();
  /** The settings as the host last returned them, before any unsaved edit. */
  const [saved, setSaved] = useState<Settings>();
  const [credential, setCredential] = useState<CredentialState>();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [custom, setCustom] = useState(false);
  const [models, setModels] = useState<{ list: ModelOption[]; error?: string; loading?: boolean }>({ list: [] });
  // Typing an id by hand instead of picking one, for a model the provider does not list.
  const [typing, setTyping] = useState(false);
  const [codex, setCodex] = useState<CodexStatus>();
  const [codexChecks, recheckCodex] = useState(0);
  const [check, setCheck] = useState<Check & { testing?: boolean }>();
  const [tab, setTab] = useState<Tab>(initial);
  const [query, setQuery] = useState("");
  /** The notes shared with every counterpart, once the You section has loaded them, and as last saved. */
  const [notes, setNotes] = useState<{ text: string; saved: string }>();
  const saves = tab === "model" || tab === "approvals" || tab === "you";
  const found = matching(query);

  useEffect(() => {
    if (tab !== "you" || notes) return;
    let current = true;
    void api.ownerProfile().then((text) => { if (current) setNotes({ text, saved: text }); })
      .catch((error: unknown) => {
        if (!current) return;
        // An unreadable notes file would otherwise lock the editor; saving here replaces it.
        setNotes({ text: "", saved: "" });
        setFeedback({ text: errorText(error, "Could not load your notes."), error: true });
      });
    return () => { current = false; };
  }, [api, tab, notes]);

  useEffect(() => {
    let current = true;
    dialog.current?.showModal();
    void api.settings().then((value) => {
      if (current) { setSettings(value); setSaved(value); }
    }).catch((error: unknown) => {
      if (current) setFeedback({ text: error instanceof Error ? error.message : "Could not load settings.", error: true });
    });
    return () => { current = false; };
  }, [api]);

  // Before settings load (or when the host cannot start) the Anthropic key stays reachable, so a broken key can be replaced.
  const provider = settings?.provider ?? "anthropic";
  const baseUrl = settings?.baseUrl;
  // Without an address, a custom server's key would be looked up, saved and sent for OpenAI's.
  const unaddressed = custom && !webAddress(baseUrl);
  useEffect(() => {
    let current = true;
    setCredential(undefined);
    if (provider === "codex" || unaddressed) return;
    void api.credential(provider, baseUrl).then((value) => {
      if (current) setCredential(value);
    }).catch((error: unknown) => {
      if (current) setFeedback({ text: error instanceof Error ? error.message : "Could not read credential status.", error: true });
    });
    return () => { current = false; };
  }, [api, provider, baseUrl, unaddressed]);

  // The models the provider offers (for Codex, the ones your plan offers), so the model can be picked from a list.
  const keyState = credential?.source;
  useEffect(() => {
    let current = true;
    setModels({ list: [], loading: !unaddressed });
    if (!settings || unaddressed) return;
    const timer = setTimeout(() => {
      void api.models(provider, baseUrl).then((list) => {
        if (current) setModels({ list });
      }).catch((error: unknown) => {
        if (current) setModels({ list: [], error: error instanceof Error ? error.message : "Could not list models." });
      });
    }, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [api, provider, baseUrl, keyState, Boolean(settings), unaddressed]);

  useEffect(() => {
    let current = true;
    setCodex(undefined);
    if (provider !== "codex") return;
    void api.codexStatus().then((value) => { if (current) setCodex(value); }).catch(() => { if (current) setCodex({ found: false, signedIn: null }); });
    return () => { current = false; };
  }, [api, provider, codexChecks]);
  /** Bumped when the tested choice changes, so a late result is ignored. */
  const tests = useRef(0);
  useEffect(() => { tests.current += 1; setCheck(undefined); }, [provider, baseUrl, settings?.model, keyState]);

  async function testConnection() {
    if (!settings) return;
    const tested = ++tests.current;
    setCheck({ ok: false, text: "Testing…", testing: true });
    const outcome = await api.models(settings.provider, settings.baseUrl).then((models) => ({ models }),
      (error: unknown) => ({ error: errorText(error, "Could not reach the provider.") }));
    if (tested === tests.current) setCheck(checkConnection(settings, outcome));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    // The name field's own check is only on the page while About you is open; Save works from every section.
    const you = settings.owner;
    if (you && !you.name.trim() && you.timeZone !== (saved?.owner?.timeZone ?? localZone)) {
      setTab("you");
      setFeedback({ text: "Add your name to save your time zone.", error: true });
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      const { fastModel: input, embeddings: memory, owner: you, ...rest } = settings;
      const owner = you?.name.trim() ? { ...you, name: you.name.trim() } : undefined;
      const fastModel = settings.provider === "codex" ? undefined : input?.trim();
      // An empty embeddings model turns search by meaning off.
      const embeddings = memory?.model.trim() ? { ...memory, model: memory.model.trim() } : undefined;
      let next = await api.saveSettings({ ...rest, ...(fastModel && { fastModel }), ...(embeddings && { embeddings }), ...(owner && { owner }) });
      // Codex's access is kept with the folder, so it is sent only when it was changed here.
      if (next.provider === "codex" && saved && settings.codexSandbox !== saved.codexSandbox) {
        next = { ...next, codexSandbox: (await api.setWorkspaceAccess(settings.codexSandbox)).codexSandbox };
      }
      setSettings(next);
      setSaved(next);
      // Notes written before the app could edit them reach every counterpart only once saved here, from this section.
      if (notes && (notes.text !== notes.saved || (tab === "you" && !next.ownerNotesShared && notes.text.trim()))) {
        const text = await api.saveOwnerProfile(notes.text);
        setNotes({ text, saved: text });
        const shared = { ...next, ownerNotesShared: true };
        setSettings(shared);
        setSaved(shared);
      }
      setFeedback({ text: "Settings saved." });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "Could not save settings.", error: true });
    } finally {
      setBusy(false);
    }
  }

  /** Watches save at once, from the settings last loaded or saved, so edits left unsaved on other tabs stay out. */
  async function saveWatches(change: NonNullable<Settings["watches"]>) {
    if (!saved) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const next = await api.saveSettings({ ...saved, watches: { ...saved.watches, ...change } });
      setSaved(next);
      setSettings((current) => current && { ...current, watches: next.watches });
      setFeedback({ text: "Watches saved." });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "Could not save the watches.", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function submitKey(value: string | null) {
    setBusy(true);
    setFeedback(undefined);
    try {
      if (provider === "codex" || unaddressed) return;
      setCredential(await api.saveKey(provider, value, settings?.baseUrl));
      tests.current += 1;
      setCheck(undefined);
      setKey("");
      if (!settings) {
        const loaded = await api.settings();
        setSettings(loaded);
        setSaved(loaded);
      }
      setFeedback({ text: value === null ? "Saved key removed." : "API key stored securely." });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "Could not update the API key.", error: true });
    } finally {
      setBusy(false);
    }
  }

  const tools = [...new Set([...Object.keys(builtInTools), ...Object.keys(settings?.policy.tools ?? {})])];
  return (
    <dialog ref={dialog} className="settings" aria-labelledby="settings-title" onCancel={dismiss}>
      <header className="settings-heading"><h2 id="settings-title">Settings</h2><button type="button" className="icon-button" aria-label="Close settings" onClick={dismiss}><X aria-hidden="true" /></button></header>
      <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        <label className="settings-search"><Search aria-hidden="true" />
          <input type="search" aria-label="Search settings" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { const first = found[0]?.sections[0]; if (event.key === "Enter" && first) setTab(first.id); }} /></label>
        {found.map((group) => <div key={group.label} className="settings-group" role="group" aria-label={group.label}>
          <h3>{group.label}</h3>
          {group.sections.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            <Icon aria-hidden="true" />{label}
          </button>)}
        </div>)}
        {!found.length && <p className="settings-note">No setting matches.</p>}
      </nav>
      <div className="settings-body">
        {tab === "appearance" && <AppearanceSection />}
        {tab === "folder" && <FolderSection api={api} moved={({ codexSandbox }) => {
          setSaved((current) => current && { ...current, codexSandbox });
          setSettings((current) => current && { ...current, codexSandbox });
        }} />}
        {tab === "memory" && <MemorySection api={api} />}
        {tab === "apps" && <>
          <AppsSection api={api} />
          {settings && <fieldset disabled={busy}>
            <legend>Watch apps</legend>
            <p className="settings-note">OpenDual checks these every five minutes. Connect Gmail and Google Calendar above first.
              A run started by an email asks before anything beyond reading.</p>
            <label className="phone-toggle"><input type="checkbox" checked={Boolean(settings.watches?.email)} disabled={settings.provider === "codex"}
              onChange={(event) => void saveWatches({ email: event.target.checked })} />Start a run when new email arrives in Gmail</label>
            {settings.provider === "codex" && <p className="settings-note">Codex cannot ask before acting, so email starts no runs while it is the provider.</p>}
            <label className="phone-toggle"><input type="checkbox" checked={Boolean(settings.watches?.calendar)}
              onChange={(event) => void saveWatches({ calendar: event.target.checked })} />Prepare for meetings on Google Calendar</label>
            {feedback && <p className={feedback.error ? "inline-error" : "key-state"} role="status">{feedback.text}</p>}
          </fieldset>}
        </>}
        {tab === "mcp" && <McpSection api={api} />}
        {tab === "phone" && <PhoneSection api={api} />}
        {tab === "spending" && <SpendingSection api={api} />}
        {tab === "status" && <StatusSection api={api} />}
        {saves && (settings ? (
          <form id="owner-settings" onSubmit={(event) => void submit(event)}>
            {tab === "you" && <fieldset disabled={busy}>
              <legend>About you</legend>
              <p className="settings-note">Every counterpart is told your name and time zone with each request.</p>
              <div className="settings-grid">
                <label>Your name<input maxLength={80} value={settings.owner?.name ?? ""}
                  required={Boolean(settings.owner) && settings.owner?.timeZone !== (saved?.owner?.timeZone ?? localZone)}
                  onChange={(event) => setSettings({ ...settings, owner: { timeZone: settings.owner?.timeZone ?? localZone, name: event.target.value } })} /></label>
                <label>Time zone<select value={settings.owner?.timeZone ?? localZone}
                  onChange={(event) => setSettings({ ...settings, owner: { name: settings.owner?.name ?? "", timeZone: event.target.value } })}>
                  {zones(settings.owner?.timeZone ?? localZone).map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
                </select></label>
              </div>
            </fieldset>}
            {tab === "you" && <fieldset disabled={busy || !notes}>
              <legend>Shared with every counterpart</legend>
              <p className="settings-note">How you like to work, people they should know, and rules every counterpart follows.
                Each counterpart reads this with every request. Keep private details out.</p>
              {!saved?.ownerNotesShared && notes?.saved.trim() && <p className="settings-note">Right now only your default Dual reads these notes.
                Save changes here to share them with every counterpart.</p>}
              <textarea className="owner-notes" aria-label="Notes shared with every counterpart" rows={10} maxLength={32 * 1024}
                placeholder={"I prefer short updates in the morning.\nNever email a customer without asking me first."}
                value={notes?.text ?? ""} onChange={(event) => setNotes((current) => current && { ...current, text: event.target.value })} />
            </fieldset>}
            {tab === "model" && <fieldset disabled={busy}>
              <legend>Model and provider</legend>
              <div className="settings-grid">
                <label>Provider<select value={custom ? "custom" : presetOf(settings).id} onChange={(event) => {
                  const preset = presets.find((item) => item.id === event.target.value)!;
                  const { baseUrl: _, fastModel: _fastModel, ...rest } = settings;
                  setCustom(preset.id === "custom");
                  setKey(""); // a key typed for one server is never saved for another
                  // A model name belongs to one provider, so switching asks for a new one instead of sending the old.
                  const model = preset.provider === "codex" ? "default" : "";
                  if (preset.id === "custom") setSettings({ ...rest, baseUrl: settings.baseUrl, provider: "openai-compatible", model });
                  else setSettings({ ...rest, provider: preset.provider, model, ...(preset.baseUrl ? { baseUrl: preset.baseUrl } : {}) });
                }}>
                  {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                </select></label>
                {(custom || presetOf(settings).id === "custom") && <label>Server URL
                  <input type="url" required maxLength={2048} placeholder="https://example.com/v1" value={settings.baseUrl ?? ""}
                    onChange={(event) => {
                      setKey("");
                      const { baseUrl: _, ...rest } = settings;
                      setSettings(event.target.value ? { ...rest, baseUrl: event.target.value } : rest);
                    }} />
                </label>}
              </div>
              <div className="settings-grid">
                {(() => {
                  const codexDefault = settings.provider === "codex";
                  const listed = models.list.some((model) => model.id === settings.model) || (codexDefault && settings.model === "default");
                  // A list to pick from whenever the provider gave one, unless the owner chose to type an id or saved one it does not list.
                  const picking = !typing && (models.list.length > 0 || codexDefault) && (listed || !settings.model);
                  if (picking) {
                    const standard = models.list.find((model) => model.isDefault);
                    return <label>Model<select required value={settings.model} onChange={(event) => {
                      if (event.target.value === "__other__") setTyping(true);
                      else setSettings({ ...settings, model: event.target.value });
                    }}>
                      {!settings.model && <option value="" disabled>{models.loading ? "Loading models…" : "Choose a model"}</option>}
                      {codexDefault && <option value="default">Codex default{standard ? ` (${standard.name ?? standard.id})` : ""}</option>}
                      {models.list.map((model) => <option key={model.id} value={model.id}>
                        {model.name && model.name !== model.id ? `${model.name} · ${model.id}` : model.id}{model.isDefault && !codexDefault ? " (default)" : ""}
                      </option>)}
                      <option value={"__other__"}>Other model ID…</option>
                    </select></label>;
                  }
                  return <label>Model<input required maxLength={160} value={settings.model}
                    placeholder={codexDefault ? "default" : models.list[0]?.id ?? "Model ID"}
                    onChange={(event) => setSettings({ ...settings, model: event.target.value })} />
                    {(models.list.length > 0 || codexDefault) && <button type="button" className="quiet-button" onClick={() => {
                      setTyping(false);
                      if (!listed) setSettings({ ...settings, model: codexDefault ? "default" : "" });
                    }}>Choose from the list</button>}
                  </label>;
                })()}
                {settings.provider !== "codex" && <label>Fast model
                  <input list={fastModels} maxLength={160} placeholder="Use main model" value={settings.fastModel ?? ""}
                    onChange={(event) => setSettings({ ...settings, fastModel: event.target.value || undefined })} />
                  <datalist id={fastModels}>
                    {models.list.map((model) => <option key={model.id} value={model.id} label={model.name} />)}
                  </datalist>
                </label>}
                {settings.provider !== "openai-compatible" && <label>Effort<select value={settings.effort} onChange={(event) => setSettings({ ...settings, effort: event.target.value as Settings["effort"] })}>
                  {efforts.map((effort) => <option key={effort} value={effort}>{effort === "xhigh" ? "Extra high" : words(effort)}</option>)}
                </select></label>}
                {settings.provider === "codex" && <label>Codex may<select value={settings.codexSandbox}
                  onChange={(event) => setSettings({ ...settings, codexSandbox: event.target.value as Settings["codexSandbox"] })}>
                  <option value="read-only">Read files only</option>
                  <option value="workspace-write">Edit files in the workspace</option>
                </select></label>}
              </div>
              {presetOf(settings).hint && <p className="settings-note">{presetOf(settings).hint}</p>}
              {models.error && <p className="settings-note">Could not load the model list: {models.error}</p>}
              {settings.provider === "codex" && <div className="settings-note">
                <p>{!codex ? "Looking for Codex…" : codexNextStep(codex) ?? `Codex is ready: ${codex.signedIn}.`}
                  {codex && codexNextStep(codex) && <> <button type="button" className="quiet-button" onClick={() => recheckCodex((count) => count + 1)}>Check again</button></>}</p>
                <p>Runs use your own Codex and its sign-in; OpenDual never sees it. Codex uses its own tools inside its sandbox, so your
                  approval rules do not apply to a Codex run. Reminders are delivered as plain messages, and follow-up drafts need an API-key provider.</p>
                <p>Real-time turns require an API model provider.</p>
              </div>}
            </fieldset>}
            {tab === "model" && <fieldset disabled={busy}>
              <legend>Memory search</legend>
              <p className="settings-note">With an embeddings model, recall finds facts and past conversations by meaning as well as by keyword.
                Leave the model empty to search by keyword only.</p>
              <div className="settings-grid">
                <label>Embeddings server<input type="url" maxLength={2048} placeholder="http://localhost:11434/v1"
                  required={Boolean(settings.embeddings?.model.trim())} value={settings.embeddings?.baseUrl ?? ""}
                  onChange={(event) => setSettings({ ...settings, embeddings: { model: settings.embeddings?.model ?? "", baseUrl: event.target.value } })} /></label>
                <label>Embeddings model<input maxLength={160} placeholder="Off, e.g. nomic-embed-text or text-embedding-3-small"
                  value={settings.embeddings?.model ?? ""}
                  onChange={(event) => setSettings({ ...settings, embeddings: { baseUrl: settings.embeddings?.baseUrl ?? "", model: event.target.value } })} /></label>
              </div>
              <p className="settings-note">Every saved fact and conversation summary, tool results included, is sent to this server to be indexed,
                and so are your searches, including meeting titles and participants.
                A local server such as Ollama keeps them on this computer and needs no key. Another server uses the API key saved for it.</p>
            </fieldset>}
            {tab === "approvals" && <><fieldset disabled={busy}>
              <legend>When OpenDual may act</legend>
              <p className="settings-note">Allow runs without asking, Ask waits for your approval, Deny never runs.</p>
              {classNames.map((action) => <label key={action} className="policy-row">{classes[action]}
                <select value={settings.policy.classes[action]} onChange={(event) => setSettings({
                  ...settings, policy: { ...settings.policy, classes: { ...settings.policy.classes, [action]: event.target.value as Decision } },
                })}>{decisions.map((value) => <option key={value} value={value}>{words(value)}</option>)}</select>
              </label>)}
            </fieldset>
            <fieldset disabled={busy}>
              <legend>Per tool</legend>
              <p className="settings-note">Everything OpenDual can do on this computer. A choice here wins over the rules above.
                {settings.provider === "codex" && " Codex brings its own tools and does not use these."}</p>
              {tools.map((tool) => { const known = Object.hasOwn(builtInTools, tool) ? builtInTools[tool] : undefined; return <label key={tool} className="policy-row">
                <span className="policy-tool">{known?.label ?? words(tool)}{known && <small>{known.detail}</small>}</span>
                <select value={Object.hasOwn(settings.policy.tools ?? {}, tool) ? settings.policy.tools?.[tool] : ""}
                  onChange={(event) => {
                    const value = event.target.value as Decision | "";
                    const overrides = { ...settings.policy.tools };
                    if (value) Object.defineProperty(overrides, tool, { value, enumerable: true, configurable: true, writable: true });
                    else delete overrides[tool];
                    setSettings({ ...settings, policy: { ...settings.policy, tools: overrides } });
                  }}>
                  <option value="">{known?.alwaysAsks ? "Always asks" : "Follow the rules"}</option>
                  {decisions.filter((value) => !known?.alwaysAsks || value === "deny" || value === settings.policy.tools?.[tool])
                    .map((value) => <option key={value} value={value}>{words(value)}</option>)}
                </select>
              </label>; })}
            </fieldset></>}
          </form>
        ) : !feedback && <p className="key-state">Loading settings…</p>)}
        {tab === "model" && credential && provider !== "codex" && (
          <fieldset disabled={busy}>
            <legend>API key</legend>
            <p className="settings-note">For {settings ? presetOf(settings).name : "Anthropic (Claude)"}</p>
            <p className="key-state">{credential?.source === "stored" ? `Encrypted on this device${credential.origin ? `, sent only to ${credential.origin}` : ""}` :
              credential?.source === "environment" ? "Using a key from the environment" :
              provider === "openai-compatible" ? "No key saved. Local servers such as Ollama need none." : "No key saved"}</p>
            <p className="settings-note">Changing the key restarts the local host and stops active runs.</p>
            <div className="key-row">
              <input type="password" aria-label="New API key" autoComplete="off" placeholder="Enter API key" value={key}
                maxLength={4096} disabled={!credential?.available} onChange={(event) => setKey(event.target.value)} />
              <button type="button" className="button button-line" disabled={!key.trim() || !credential?.available} onClick={() => void submitKey(key)}>Save key</button>
            </div>
            {credential?.source === "stored" && <button type="button" className="quiet-button" onClick={() => void submitKey(null)}>Remove saved key</button>}
            {credential && !credential.available && <p className="inline-error">Secure storage is unavailable on this device.</p>}
          </fieldset>
        )}
        {tab === "model" && settings && settings.provider !== "codex" && <div className="test-row">
          <button type="button" className="button button-line" disabled={check?.testing || !settings.model || unaddressed} onClick={() => void testConnection()}>Test connection</button>
          {check && <p role="status" className={check.ok || check.testing ? "key-state" : "inline-error"}>{check.text}{check.next && <><br />{check.next}</>}</p>}
        </div>}
      </div>
      </div>
      {saves && <footer className="settings-footer">
        {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "inline-error" : ""}>{feedback.text}</p>}
        <button type="submit" className="button button-green" form="owner-settings" disabled={!settings || busy}>Save changes</button>
      </footer>}
    </dialog>
  );
}
