import { expect, it } from "vitest";
import { say, scriptedProvider } from "@opendual/core/providers/scripted";
import { serverSettings, testServerModel } from "../src/server-config.ts";

it("validates the VPS owner and verifies a model turn without exposing errors from the provider", async () => {
  expect(serverSettings("Owner", "Europe/London", "openai", "model-id")).toMatchObject({
    owner: { name: "Owner", timeZone: "Europe/London" }, provider: "openai-compatible", model: "model-id", setupDone: true,
  });
  expect(() => serverSettings("Owner", "Nowhere/Invalid", "openai", "model-id")).toThrow();
  await expect(testServerModel(scriptedProvider([say("OK")]))).resolves.toBeUndefined();
  await expect(testServerModel(scriptedProvider([() => { throw new Error("secret from upstream"); }])))
    .rejects.toThrow("The model connection failed. Check the provider, model and key.");
});
