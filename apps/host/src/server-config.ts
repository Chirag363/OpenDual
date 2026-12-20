import { readFileSync } from "node:fs";
import { join } from "node:path";
import { settingsSchema } from "@opendual/protocol";
import type { Provider } from "@opendual/core/types";
import { defaultSettings } from "./host.ts";

export function serverSettings(name: string, timeZone: string, provider: string, model: string) {
  if (provider !== "anthropic" && provider !== "openai") throw new Error("Choose anthropic or openai.");
  new Intl.DateTimeFormat("en", { timeZone });
  return settingsSchema.parse({
    ...defaultSettings({ OPENDUAL_PROVIDER: provider === "openai" ? "openai-compatible" : provider, OPENDUAL_MODEL: model }),
    setupDone: true, owner: { name, timeZone },
  });
}

export function readServerConfig(directory: string) {
  const fields = JSON.parse(readFileSync(join(directory, "server.json"), "utf8")) as Record<string, unknown>;
  const { name, timeZone, provider, model, workspace, key } = fields;
  if (typeof name !== "string" || typeof timeZone !== "string" || typeof provider !== "string" ||
      typeof model !== "string" || typeof workspace !== "string" || typeof key !== "string" || !key) {
    throw new Error("Invalid server configuration.");
  }
  return { settings: serverSettings(name, timeZone, provider, model), workspace, key };
}

export async function testServerModel(provider: Provider): Promise<void> {
  try {
    await provider.turn({
      system: "Reply with OK.", messages: [{ role: "user", content: "Connection check" }],
      tools: [], maxTokens: 128, signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("The model connection failed. Check the provider, model and key.");
  }
}
