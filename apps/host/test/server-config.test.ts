import { expect, it } from "vitest";
import { say, scriptedProvider } from "@opendual/core/providers/scripted";
import { keyEnvironment, serverSettings, testServerModel } from "../src/server-config.ts";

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
  expect(keyEnvironment(serverSettings("Owner", "Europe/London", "openai", "m"), "k")).toEqual({ OPENAI_API_KEY: "k" });
  expect(() => serverSettings("Owner", "Europe/London", "other", "m")).toThrow();
});
