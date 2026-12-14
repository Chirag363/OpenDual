import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { CounterpartTemplate, Settings } from "@opendual/protocol";
import type { DesktopApi } from "../src/shared/bridge.ts";
import { CounterpartWizard, creationInput, sampleReply, type Draft } from "../src/renderer/counterpart-wizard.tsx";

const template: CounterpartTemplate = {
  id: "senior-developer", version: 1, role: "Senior Developer", style: "Be concrete.", description: "Review code.",
  responsibilities: ["Review code"], suggestedTools: [], suggestedApps: [], suggestedRoutines: [], firstTask: "Review it.",
};
const settings = { provider: "anthropic", model: "claude-test" } as Settings;
const draft: Draft = {
  template, name: " Dev ", style: "Be concrete.", responsibilities: "Review code\n\n Find missing tests ",
  access: "write", provider: "anthropic", modelId: "", color: "sky", traits: { tone: 80, detail: 60, initiative: 30 },
};
const id = "6f1c1c7e-8f0a-4f43-9d55-2f6e3f0f2a10";

it("sends the granted folder, trimmed responsibilities and the default model", () => {
  expect(creationInput(id, draft, settings, "/work")).toEqual({
    id, templateId: "senior-developer", templateVersion: 1, name: "Dev", role: "Senior Developer", style: "Be concrete.",
    responsibilities: ["Review code", "Find missing tests"], model: { kind: "inherit" }, workspace: { root: "/work", access: "write" },
    color: "sky", traits: { tone: 80, detail: 60, initiative: 30 },
  });
  expect(creationInput(id, { ...draft, access: "none" }, settings, "/work")?.workspace).toBeNull();
  expect(creationInput(id, draft, settings, null)?.workspace).toBeNull();
});

it("asks for a native model when the default is Codex", () => {
  const codex = { ...settings, provider: "codex" } as Settings;
  expect(creationInput(id, draft, codex, "/work")).toBeUndefined();
  expect(creationInput(id, { ...draft, modelId: "claude-x" }, codex, "/work")?.model)
    .toEqual({ kind: "configured", provider: "anthropic", modelId: "claude-x" });
  expect(creationInput(id, { ...draft, name: "  " }, settings, "/work")).toBeUndefined();
});

it("opens on the role step", () => {
  const html = renderToStaticMarkup(<CounterpartWizard api={{} as DesktopApi} dismiss={() => {}} finish={() => {}} />);
  expect(html).toContain("Choose a role");
  expect(html).toContain("1 / 4");
});

it("rewrites the sample reply as the personality dials move", () => {
  const direct = sampleReply("senior-developer", { tone: 90, detail: 10, initiative: 90 });
  const gentle = sampleReply("senior-developer", { tone: 10, detail: 90, initiative: 10 });
  expect(direct).toContain("Two problems");
  expect(direct).toContain("Approve and I'll write them");
  expect(gentle).toContain("Nice work overall");
  expect(gentle.split("\n").length).toBeGreaterThan(direct.split("\n").length);
});
