import { useEffect, useId, useState } from "react";
import { DEFAULT_COUNTERPART_ID, type ConfiguredModel, type Conversation, type CounterpartProfile, type ModelOption, type Settings } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText, presetOf } from "../shared/model-setup.ts";
import { Frame } from "./manage.tsx";
import { modelOf } from "./profile-panel.tsx";

type Provider = NonNullable<ConfiguredModel["provider"]>;

/** Choose the model for one chat, or for everything a counterpart does. */
export function ModelPicker({ api, profile, chat, settings, working, dismiss, savedChat, savedProfile, reload, openSettings, pendingModel, savedPending }: {
  api: DesktopApi;
  profile: CounterpartProfile;
  /** The open chat, or undefined before its first message. */
  chat: Conversation | undefined;
  settings: Settings;
  working: boolean;
  dismiss: () => void;
  savedChat: (chat: Conversation) => void;
  savedProfile: (profile: CounterpartProfile) => void;
  reload: () => void;
  openSettings: () => void;
  pendingModel?: ConfiguredModel | undefined;
  savedPending?: ((model: ConfiguredModel | null) => void) | undefined;
}) {
  const isDefault = profile.id === DEFAULT_COUNTERPART_ID;
  const own = profile.model.kind === "configured" ? profile.model : undefined;
  const start = pendingModel ?? chat?.model ?? own;
  const [provider, setProvider] = useState<Provider>(start?.provider ?? settings.provider);
  const [modelId, setModelId] = useState(start?.modelId ?? settings.model);
  const [scope, setScope] = useState<"chat" | "counterpart">(chat || savedPending ? "chat" : "counterpart");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [listing, setListing] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const options = useId();

  useEffect(() => {
    let current = true;
    setModels([]);
    setListing("Loading models…");
    void api.models(provider, provider === settings.provider ? settings.baseUrl : undefined).then((items) => {
      if (!current) return;
      setModels(items);
      setListing("");
    }).catch(() => { if (current) setListing(provider === "codex" ? "Could not reach ChatGPT. Check it in Settings, Model." : "Could not list models. Check this provider's key in Settings, Model, or type a model ID."); });
    return () => { current = false; };
  }, [api, provider, settings.provider, settings.baseUrl]);

  /** Null goes back to what the chat or counterpart would use without a choice of its own. */
  async function save(model: ConfiguredModel | null) {
    setBusy(true);
    setProblem("");
    try {
      if (scope === "chat" && chat) savedChat(await api.setChatModel(chat.id, model));
      else if (scope === "chat" && savedPending) savedPending(model);
      else savedProfile(await api.updateCounterpart(profile.id, { revision: profile.revision, model: model ?? { kind: "inherit" } }));
      dismiss();
    } catch (error) {
      setProblem(errorText(error, "Could not change the model."));
      setBusy(false);
      reload();
    }
  }

  const chosen = scope === "chat" ? pendingModel ?? chat?.model : own;
  const nothing = scope === "counterpart" && isDefault;
  return <Frame title="Choose a model" dismiss={dismiss} footer={<>
    {problem ? <p role="alert" className="inline-error">{problem}</p>
      : scope === "counterpart" && working && <p>Saving stops what {profile.name} is working on now.</p>}
    {chosen && <button type="button" className="quiet-button" disabled={busy} onClick={() => void save(null)}>
      {scope === "chat" ? `Use ${profile.name}'s model` : "Use your default model"}</button>}
    <button type="button" className="button button-green" disabled={busy || nothing || !modelId.trim()}
      onClick={() => void save({ kind: "configured", provider, modelId: modelId.trim() })}>{busy ? "Saving" : "Use this model"}</button>
  </>}>
    <fieldset className="model-scope">
      <legend>Use it for</legend>
      <label className="wizard-choice"><input type="radio" name="model-scope" checked={scope === "chat"} disabled={!chat && !savedPending} onChange={() => setScope("chat")} />
        {chat || savedPending ? "This chat only" : "This chat only (after its first message)"}</label>
      <label className="wizard-choice"><input type="radio" name="model-scope" checked={scope === "counterpart"} onChange={() => setScope("counterpart")} />
        Every chat with {profile.name}</label>
    </fieldset>
    {nothing ? <p className="settings-note">{profile.name} uses the model in Settings, now {modelOf(profile, settings)}.{" "}
      <button type="button" className="link-button" onClick={openSettings}>Open Settings</button></p> : <>
      <div className="settings-grid">
        <label>Provider<select value={provider} onChange={(event) => { setProvider(event.target.value as Provider); setModelId(event.target.value === "codex" ? "default" : ""); }}>
          <option value="anthropic">Anthropic</option>
          <option value="openai-compatible">{settings.provider === "openai-compatible" ? `OpenAI-compatible (${presetOf(settings).name})` : "OpenAI"}</option>
          <option value="codex">ChatGPT subscription</option>
        </select></label>
        <label>Model<input value={modelId} maxLength={200} list={options} placeholder={models[0]?.id ?? "Model ID"} onChange={(event) => setModelId(event.target.value)} /></label>
        <datalist id={options}>{models.map((item) => <option key={item.id} value={item.id} />)}</datalist>
      </div>
      <p className="settings-note">To use a different OpenAI-compatible provider, <button type="button" className="link-button" onClick={openSettings}>choose it in Settings</button>.</p>
      <p className="settings-note">{listing || (provider === "codex" ? "It uses the ChatGPT account connected in Settings. \"default\" picks the model for you." : "It uses the key you saved for this provider.")}</p>
    </>}
  </Frame>;
}
