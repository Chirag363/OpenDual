import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Settings } from "@opendual/protocol";
import type { DesktopApi } from "../src/shared/bridge.ts";
import { tasksFor } from "../src/renderer/identity.tsx";
import { Setup } from "../src/renderer/setup.tsx";

const settings: Settings = {
  provider: "anthropic", model: "claude-test", effort: "high", codexSandbox: "read-only", setupDone: false,
  policy: { classes: { read: "allow", write: "ask", external: "ask", commitment: "ask" }, approvalTimeoutMs: 120_000 },
};
const api = {} as DesktopApi;
const owner = { name: "Ana", timeZone: "Europe/Ljubljana" };
const render = (initial: Settings) => renderToStaticMarkup(<Setup api={api} initial={initial} finish={() => {}} />);

it("starts with the owner, asks for no account, and resumes at the model once the owner is saved", () => {
  const fresh = render(settings);
  expect(fresh).toContain("Who will it work for?");
  expect(fresh).toContain("No account and no sign-up");
  expect(fresh).toMatch(/aria-current="step"[^>]*><span[^>]*>1</);
  const resumed = render({ ...settings, owner });
  expect(resumed).toContain("Choose how it thinks");
  expect(resumed).toContain("<small>Ana</small>");
  // Nothing to go on with until there is a key.
  expect(resumed).toMatch(/type="submit"[^>]*disabled=""/);
});

it("opens on the kind of model already saved, with a custom server's address", () => {
  const picked = (initial: Partial<Settings>) => /checked=""\/><span><strong>([^<]+)/.exec(render({ ...settings, owner, ...initial }))?.[1];
  expect(picked({})).toBe("An API key");
  expect(picked({ provider: "codex", model: "default" })).toBe("My ChatGPT plan");
  expect(picked({ provider: "openai-compatible", baseUrl: "http://localhost:11434/v1" })).toBe("A model on this computer");
  const custom = { provider: "openai-compatible", baseUrl: "https://llm.example/v1", model: "qwen3" } as const;
  expect(picked(custom)).toBe("An API key");
  expect(render({ ...settings, owner, ...custom })).toContain("https://llm.example/v1");
});

it("suggests only tasks the setup can do", () => {
  const labels = (codex: boolean, folder: boolean) => tasksFor(codex, folder).map(({ label }) => label);
  expect(labels(false, true)).toEqual(["Explain my folder", "Set a reminder", "Save a note", "See what it can do"]);
  expect(labels(false, false)).not.toContain("Explain my folder");
  expect(labels(true, true)).toEqual(["Explain my folder", "Plan my day", "See what it can do"]);
});
