import { expect, it } from "vitest";
import { checkConnection, groupOf, presetOf, presets } from "../src/shared/model-setup.ts";
import { isOpenAiPage } from "@opendual/protocol/web-link";

const ollama = { provider: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "llama3.2" } as const;

it("passes when the provider lists the model, or lists none", () => {
  expect(checkConnection(ollama, { models: [{ id: "llama3.2" }] })).toMatchObject({ ok: true });
  expect(checkConnection(ollama, { models: [] })).toMatchObject({ ok: true });
  expect(checkConnection({ provider: "codex", model: "default" }, { models: [{ id: "gpt-5" }] })).toMatchObject({ ok: true });
  expect(checkConnection(ollama, { models: [{ id: "qwen3" }] })).toMatchObject({ ok: false, next: "Choose a model from the list." });
  const own = { ...ollama, baseUrl: "https://models.example/v1" };
  expect(checkConnection(own, { models: [] }).text).toBe("Connected to the server.");
  expect(checkConnection(own, { models: [{ id: "qwen3" }] }).text).toBe("Connected, but the server does not offer llama3.2.");
});

it("says what to do next for each kind of failure", () => {
  const claude = { provider: "anthropic", model: "claude-test" } as const;
  expect(checkConnection(claude, { error: "Could not list models: 401: invalid x-api-key" }).next).toContain("console.anthropic.com");
  expect(checkConnection(ollama, { error: "Could not list models: fetch failed" }).next).toBe("Nothing answered at http://localhost:11434/v1. Start Ollama, then test again.");
  const openai = { provider: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-5" } as const;
  expect(checkConnection(openai, { error: "fetch failed" }).next).toContain("internet connection");
  expect(checkConnection({ ...openai, baseUrl: "https://example.com" }, { error: "404: Not Found" }).next).toContain("/v1");
  expect(checkConnection(openai, { error: "429: You exceeded your current quota" }).next).toContain("billing");
  expect(checkConnection(openai, { error: "500: oops" })).toMatchObject({ ok: false, text: "Could not connect: 500: oops" });
});

it("knows the preset for saved settings and groups presets by how you get in", () => {
  expect(presetOf(ollama).id).toBe("ollama");
  expect(presetOf({ provider: "openai-compatible", baseUrl: "https://example.com/v1" }).id).toBe("custom");
  const group = (id: string) => groupOf(presets.find((preset) => preset.id === id)!);
  expect(["codex", "anthropic", "openai", "ollama", "custom"].map(group)).toEqual(["subscription", "key", "key", "local", "key"]);
});

it("opens a ChatGPT sign-in only on OpenAI's own pages", () => {
  for (const url of ["https://auth.openai.com/oauth/authorize?x=1", "https://chatgpt.com/auth"]) expect(isOpenAiPage(url)).toBe(true);
  for (const url of ["http://auth.openai.com/", "https://openai.com.evil.example/", "https://evilopenai.com/", "javascript:alert(1)", "nope"]) expect(isOpenAiPage(url)).toBe(false);
});
