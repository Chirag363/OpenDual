// The model services the owner set up, so a chat or a bot can use any of them and not only the one in Settings.
import { presetOf, presets, type ModelService, type Settings } from "@opendual/protocol";
import { environmentKeys } from "./saved-keys.ts";

export interface ServiceFacts {
  env: NodeJS.ProcessEnv;
  /** The key for an OpenAI-compatible server, when there is one. */
  keyFor: (baseUrl: string | undefined) => string | undefined;
  /** Whether OpenDual is signed in to a ChatGPT plan. */
  chatGpt: () => Promise<boolean>;
}

/** The service in Settings first, then every other one with a key or a sign-in. */
// ponytail: a server without a key, or one no preset names, is listed only while Settings use it. Save addresses beside keys if owners switch between those.
export async function modelServices(settings: Pick<Settings, "provider" | "baseUrl">, { env, keyFor, chatGpt }: ServiceFacts): Promise<ModelService[]> {
  const main = presetOf(settings);
  const signedIn = main.provider === "codex" || await chatGpt();
  const others = presets.filter(({ id, provider, baseUrl }) => id !== main.id && (provider === "codex" ? signedIn
    : provider === "anthropic" ? environmentKeys.anthropic.some((name) => env[name])
    : baseUrl !== undefined && keyFor(baseUrl) !== undefined));
  return [{ ...main, baseUrl: main.baseUrl ?? settings.baseUrl }, ...others]
    .map(({ id, name, provider, baseUrl }) => ({ id, name, provider, ...(baseUrl && { baseUrl }) }));
}
