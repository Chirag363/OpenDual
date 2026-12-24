// The model services OpenDual knows by name, for Settings and for telling the owner what a Dual runs on.
import type { ConfiguredModel, ProviderKind, Settings } from "./index.ts";

export interface Preset { id: string; name: string; provider: ProviderKind; baseUrl?: string; hint?: string; keys?: string }
const CLAUDE_PLANS = "Claude needs an API key here. Anthropic doesn't let other apps sign in with a Claude subscription without its approval.";
/** Every OpenAI-compatible preset is the same provider at a different address, each with its own saved key. */
export const presets: Preset[] = [
  { id: "anthropic", name: "Anthropic (Claude)", provider: "anthropic", hint: CLAUDE_PLANS, keys: "https://console.anthropic.com/settings/keys" },
  { id: "codex", name: "ChatGPT subscription", provider: "codex" },
  { id: "openai", name: "OpenAI", provider: "openai-compatible", baseUrl: "https://api.openai.com/v1", keys: "https://platform.openai.com/api-keys" },
  { id: "opencode", name: "OpenCode Console", provider: "openai-compatible", baseUrl: "https://opencode.ai/inference/openai/v1", hint: "Choose a chat or Responses model. Your first message checks the API key.", keys: "https://opencode.ai/auth" },
  { id: "opencode-go", name: "OpenCode Go", provider: "openai-compatible", baseUrl: "https://opencode.ai/inference/go/openai/v1", hint: "Uses your OpenCode Go plan. Subscribe and create a key in the OpenCode console. Your first message checks the key and the plan.", keys: "https://opencode.ai/console" },
  { id: "openrouter", name: "OpenRouter", provider: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", keys: "https://openrouter.ai/keys" },
  { id: "gemini", name: "Google Gemini", provider: "openai-compatible", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keys: "https://aistudio.google.com/apikey" },
  { id: "groq", name: "Groq", provider: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "deepseek", name: "DeepSeek", provider: "openai-compatible", baseUrl: "https://api.deepseek.com/v1" },
  { id: "mistral", name: "Mistral", provider: "openai-compatible", baseUrl: "https://api.mistral.ai/v1" },
  { id: "xai", name: "xAI (Grok)", provider: "openai-compatible", baseUrl: "https://api.x.ai/v1" },
  { id: "together", name: "Together AI", provider: "openai-compatible", baseUrl: "https://api.together.xyz/v1" },
  { id: "fireworks", name: "Fireworks", provider: "openai-compatible", baseUrl: "https://api.fireworks.ai/inference/v1" },
  { id: "cerebras", name: "Cerebras", provider: "openai-compatible", baseUrl: "https://api.cerebras.ai/v1" },
  { id: "ollama", name: "Ollama (on this computer)", provider: "openai-compatible", baseUrl: "http://localhost:11434/v1", hint: "Runs locally. No key needed." },
  { id: "lmstudio", name: "LM Studio (on this computer)", provider: "openai-compatible", baseUrl: "http://localhost:1234/v1", hint: "Runs locally. No key needed." },
  { id: "custom", name: "Other OpenAI-compatible server", provider: "openai-compatible" },
];
const trim = (url: string | undefined) => url?.replace(/\/+$/, "");
/** The preset that matches saved settings; an unknown address is a custom server. */
export function presetOf(settings: Pick<Settings, "provider" | "baseUrl">): Preset {
  if (settings.provider !== "openai-compatible") return presets.find((preset) => preset.provider === settings.provider)!;
  const url = trim(settings.baseUrl) ?? "https://api.openai.com/v1";
  return presets.find((preset) => preset.baseUrl && trim(preset.baseUrl) === url) ?? presets.at(-1)!;
}

/** Where a model chosen for a chat or a bot runs: its own service, or the one in Settings. */
export function serviceOf(model: Pick<ConfiguredModel, "provider" | "baseUrl"> | undefined, settings: Pick<Settings, "provider" | "baseUrl">): Pick<Settings, "provider" | "baseUrl"> {
  const provider = model?.provider ?? settings.provider;
  return { provider, baseUrl: model?.baseUrl ?? (provider === settings.provider ? settings.baseUrl : undefined) };
}

/** A server on this computer, which needs no key. */
export function isLocal(baseUrl: string | undefined): boolean {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl ?? "").hostname);
  } catch {
    return false;
  }
}
