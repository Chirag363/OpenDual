import { isLocal, presetOf, type ModelOption, type Preset, type Settings } from "@opendual/protocol";

export { isLocal, presetOf, presets, type Preset } from "@opendual/protocol";

/** An http(s) address a key can be saved for. */
export function webAddress(url: string | undefined): boolean {
  try {
    return /^https?:$/.test(new URL(url ?? "").protocol);
  } catch {
    return false;
  }
}

/** An error's message without Electron's "Error invoking remote method" prefix. */
export const errorText = (error: unknown, fallback: string) => error instanceof Error
  ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : fallback;

/** Every time zone this runtime knows, with the saved one first if the list lacks it. */
export const zones = (current: string) => {
  const known = Intl.supportedValuesOf("timeZone");
  return known.includes(current) ? known : [current, ...known];
};

/** A service's name within a sentence: "Custom server" only reads well as a label. */
export const nameInText = (preset: Preset) => preset.id === "custom" ? "the server" : preset.name;

export interface Check { ok: boolean; text: string; next?: string }

/** The result of listing the provider's models with the saved key: whether the model can be used, and what to do if not. */
export function checkConnection(settings: Pick<Settings, "provider" | "baseUrl" | "model">, outcome: { models: ModelOption[] } | { error: string }): Check {
  const preset = presetOf(settings);
  const name = nameInText(preset);
  if ("models" in outcome) {
    const listed = !outcome.models.length || outcome.models.some((model) => model.id === settings.model)
      || (settings.provider === "codex" && settings.model === "default");
    return listed ? { ok: true, text: preset.id.startsWith("opencode") ? "Model list loaded. Your first message checks the API key." : `Connected to ${name}.` }
      : { ok: false, text: `Connected, but ${name} does not offer ${settings.model}.`, next: "Choose a model from the list." };
  }
  const error = outcome.error.replace(/^Could not list models: /, "");
  const text = `Could not connect: ${error}`;
  if (settings.provider === "codex") return { ok: false, text, next: "Connect ChatGPT in Settings, Model, then check again." };
  if (/\b(401|403)\b|api key|authenticat|unauthori[sz]ed|permission/i.test(error)) {
    return { ok: false, text, next: `The key was not accepted. Paste it again${preset.keys ? `, or create a new one at ${preset.keys}` : ""}.` };
  }
  if (isLocal(settings.baseUrl) && /fetch failed|ECONNREFUSED|connect/i.test(error)) {
    return { ok: false, text, next: `Nothing answered at ${settings.baseUrl}. Start ${preset.id === "lmstudio" ? "LM Studio's local server" : preset.id === "ollama" ? "Ollama" : "the server"}, then test again.` };
  }
  if (/\b404\b/.test(error)) return { ok: false, text, next: "Check the server URL. It usually ends in /v1." };
  if (/timeout|timed out|aborted|fetch failed|ENOTFOUND|network/i.test(error)) {
    return { ok: false, text, next: "The server could not be reached. Check your internet connection and the server URL, then test again." };
  }
  if (/\b429\b|quota|billing|credit/i.test(error)) return { ok: false, text, next: "The provider refused for billing or rate limits. Check your account with them." };
  return { ok: false, text, next: "Check the provider, key and model, then test again." };
}

export type PresetGroup = "subscription" | "key" | "local";
/** How the owner gets at a preset's models: a plan they sign in to, a key they paste, or their own computer. */
export const groupOf = (preset: Preset): PresetGroup => preset.provider === "codex" ? "subscription" : isLocal(preset.baseUrl) ? "local" : "key";
