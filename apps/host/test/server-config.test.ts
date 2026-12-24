import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { say, scriptedProvider } from "@opendual/core/providers/scripted";
import { keyEnvironment, readServerConfig, serverSettings, testServerModel } from "../src/server-config.ts";

it("validates the VPS owner and verifies a model turn without exposing errors from the provider", async () => {
  expect(serverSettings("Owner", "Europe/London", "openai", "model-id")).toMatchObject({
    owner: { name: "Owner", timeZone: "Europe/London" }, provider: "openai-compatible", model: "model-id", setupDone: true,
  });
  expect(() => serverSettings("Owner", "Nowhere/Invalid", "openai", "model-id")).toThrow();
  await expect(testServerModel(scriptedProvider([say("OK")]))).resolves.toBeUndefined();
  await expect(testServerModel(scriptedProvider([() => { throw new Error("secret from upstream"); }])))
    .rejects.toThrow("The model connection failed. Check the provider, model and key.");
});

it("sets up OpenCode Console and ties its key to that server", () => {
  const settings = serverSettings("Owner", "Europe/London", "opencode", "model-id");
  expect(settings).toMatchObject({ provider: "openai-compatible", baseUrl: "https://opencode.ai/inference/openai/v1" });
  expect(keyEnvironment(settings, "k")).toEqual({ OPENAI_API_KEY: "k", OPENDUAL_OPENAI_KEY_ORIGIN: settings.baseUrl });
  expect(serverSettings("Owner", "Europe/London", "opencode-go", "m").baseUrl).toBe("https://opencode.ai/inference/go/openai/v1");
  expect(keyEnvironment(serverSettings("Owner", "Europe/London", "openai", "m"), "k")).toEqual({ OPENAI_API_KEY: "k" });
  expect(() => serverSettings("Owner", "Europe/London", "other", "m")).toThrow();
});

it("sets up Codex on the owner's ChatGPT plan with no API key", async () => {
  const settings = serverSettings("Owner", "Europe/London", "codex", "gpt-6-luna");
  expect(settings).toMatchObject({ provider: "codex", model: "gpt-6-luna", setupDone: true });
  expect(keyEnvironment(settings, "")).toEqual({});
  const directory = await mkdtemp(join(tmpdir(), "opendual-server-"));
  try {
    expect(readServerConfig(directory)).toBeUndefined(); // no setup was run: the desktop app does it
    await writeFile(join(directory, "server.json"), JSON.stringify({ name: "Owner", timeZone: "Europe/London", provider: "codex", model: "gpt-6-luna", workspace: "/srv/opendual", key: "" }));
    expect(readServerConfig(directory)?.settings.provider).toBe("codex");
    await writeFile(join(directory, "server.json"), JSON.stringify({ name: "Owner", timeZone: "Europe/London", provider: "openai", model: "m", workspace: "/srv/opendual", key: "" }));
    expect(() => readServerConfig(directory)).toThrow("Invalid server configuration.");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
