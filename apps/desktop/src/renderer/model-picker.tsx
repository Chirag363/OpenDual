import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type ConfiguredModel, type Conversation, type CounterpartProfile, type ModelOption, type Settings } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText, presetOf } from "../shared/model-setup.ts";
import { Logo } from "./logo.tsx";
import { modelOf } from "./profile-panel.tsx";

type Provider = NonNullable<ConfiguredModel["provider"]>;

/** Include an existing selection even if the provider does not list it. */
export function modelChoices(models: ModelOption[], provider: Provider, selectedProvider: Provider, selectedId: string, query: string): ModelOption[] {
  const options = [...models];
  if (provider === "codex" && !options.some((item) => item.id === "default")) options.unshift({ id: "default", name: "Automatic" });
  if (provider === selectedProvider && selectedId && !options.some((item) => item.id === selectedId)) options.unshift({ id: selectedId });
  return options.filter((item) => `${item.name ?? ""} ${item.id}`.toLowerCase().includes(query.toLowerCase().trim()));
}

/** Provider and model choices attached to the composer. Selection applies to this chat by default. */
export function ModelPicker({ api, profile, chat, settings, working, savedChat, savedProfile, reload, openSettings, pendingModel, savedPending }: {
  api: DesktopApi;
  profile: CounterpartProfile;
  chat: Conversation | undefined;
  settings: Settings;
  working: boolean;
  savedChat: (chat: Conversation) => void;
  savedProfile: (profile: CounterpartProfile) => void;
  reload: () => void;
  openSettings: () => void;
  pendingModel?: ConfiguredModel | undefined;
  savedPending: (model: ConfiguredModel | null) => void;
}) {
  const own = profile.model.kind === "configured" ? profile.model : undefined;
  const selected = pendingModel ?? chat?.model ?? own;
  const selectedProvider = selected?.provider ?? settings.provider;
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<Provider>(selectedProvider);
  const [scope, setScope] = useState<"chat" | "counterpart">("chat");
  const [query, setQuery] = useState("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [listing, setListing] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const compatible = settings.provider === "openai-compatible" ? presetOf(settings) : undefined;
  const providers: { id: Provider; name: string; logo: string }[] = [
    { id: "anthropic", name: "Anthropic", logo: "anthropic" },
    { id: "openai-compatible", name: compatible?.name ?? "OpenAI", logo: compatible?.id ?? "openai" },
    { id: "codex", name: "ChatGPT subscription", logo: "codex" },
  ];
  const label = providers.find((item) => item.id === selectedProvider)?.name ?? "Provider";

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); root.current?.querySelector<HTMLButtonElement>(".composer-model")?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setModels([]);
    setListing("Loading models…");
    void api.models(provider, provider === settings.provider ? settings.baseUrl : undefined).then((items) => {
      if (current) { setModels(items); setListing(""); }
    }).catch(() => { if (current) setListing("Could not load models. Check the provider connection in Settings."); });
    return () => { current = false; };
  }, [open, api, provider, settings.provider, settings.baseUrl]);

  async function save(model: ConfiguredModel | null) {
    setBusy(true);
    setProblem("");
    try {
      if (scope === "chat" && chat) savedChat(await api.setChatModel(chat.id, model));
      else if (scope === "chat") savedPending(model);
      else savedProfile(await api.updateCounterpart(profile.id, { revision: profile.revision, model: model ?? { kind: "inherit" } }));
      setOpen(false);
    } catch (error) {
      setProblem(errorText(error, "Could not change the model."));
      reload();
    } finally { setBusy(false); }
  }

  const scopeModel = scope === "counterpart" ? own : selected;
  const scopeProvider = scopeModel?.provider ?? settings.provider;
  const scopeId = scopeModel?.modelId ?? settings.model;
  const visible = modelChoices(models, provider, scopeProvider, scopeId, query);
  const currentOverride = scope === "chat" ? pendingModel ?? chat?.model : own;
  const modelName = pendingModel?.modelId ?? modelOf(profile, settings, chat);
  return <div className="composer-model-picker" ref={root}>
    <button type="button" className="composer-model" aria-label="Choose provider and model" title={`${label} · ${modelName}`} aria-expanded={open}
      onClick={() => { if (!open) { setProvider(selectedProvider); setQuery(""); setProblem(""); } setOpen(!open); }}>
      <span>{modelName}</span><ChevronDown aria-hidden="true" />
    </button>
    {open && <div className="model-menu" role="group" aria-label="Choose provider and model">
      <label className="model-search"><Search aria-hidden="true" /><input ref={search} type="search" aria-label="Search models" placeholder="Search models…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <div className="model-menu-content">
        <div className="model-providers" role="group" aria-label="Provider">
          {providers.map((item) => <button type="button" key={item.id} className="model-provider" aria-label={item.name} title={item.name} aria-pressed={provider === item.id}
            onClick={() => { setProvider(item.id); setQuery(""); setProblem(""); }}><Logo id={item.logo} name={item.name} /></button>)}
        </div>
        <div className="model-choices" aria-label={`${providers.find((item) => item.id === provider)?.name} models`}>
          {visible.map((item) => <button type="button" key={item.id} className="model-choice" disabled={busy || (scope === "counterpart" && profile.id === DEFAULT_COUNTERPART_ID)}
            aria-pressed={provider === scopeProvider && item.id === scopeId}
            onClick={() => void save({ kind: "configured", provider, modelId: item.id })}>
            <span>{item.name && item.name !== item.id ? <>{item.name}<small>{item.id}</small></> : item.id}</span>
            {provider === scopeProvider && item.id === scopeId && <Check aria-hidden="true" />}
          </button>)}
          {!visible.length && <p className="model-menu-note">{listing || (query ? "No models match your search." : "No models available for this provider.")}</p>}
          {listing && visible.length > 0 && <p className="model-menu-note">{listing}</p>}
        </div>
      </div>
      <div className="model-menu-footer">
        <label>Apply to <select aria-label="Apply model to" value={scope} onChange={(event) => setScope(event.target.value as "chat" | "counterpart")}>
          <option value="chat">This chat</option><option value="counterpart" disabled={profile.id === DEFAULT_COUNTERPART_ID}>Every chat with {profile.name}</option>
        </select></label>
        {currentOverride && <button type="button" className="quiet-button" disabled={busy} onClick={() => void save(null)}>{scope === "chat" ? `Use ${profile.name}'s model` : "Use default model"}</button>}
        {scope === "counterpart" && working && <p className="model-menu-note">Changing the counterpart model stops its current work.</p>}
        {problem && <p role="alert" className="inline-error">{problem}</p>}
        <button type="button" className="link-button" onClick={() => { setOpen(false); openSettings(); }}>Manage providers in Settings</button>
      </div>
    </div>}
  </div>;
}
