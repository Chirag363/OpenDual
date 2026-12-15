import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile, type CounterpartTemplate, type Inbox, type Settings } from "@opendual/protocol";
import type { DesktopApi } from "../src/shared/bridge.ts";
import { CounterpartWizard, creationInput, type Draft } from "../src/renderer/counterpart-wizard.tsx";
import { sampleReply } from "../src/renderer/persona.tsx";
import { ArchiveCounterpart, EditCounterpart } from "../src/renderer/manage.tsx";
import { ModelPicker } from "../src/renderer/model-picker.tsx";
import { InboxPanel } from "../src/renderer/inbox.tsx";

const template: CounterpartTemplate = {
  id: "senior-developer", version: 1, role: "Senior Developer", style: "Be concrete.", description: "Review code.",
  responsibilities: ["Review code"], suggestedTools: [], suggestedApps: [], suggestedRoutines: [], firstTask: "Review it.",
};
const settings = { provider: "anthropic", model: "claude-test" } as Settings;
const draft: Draft = {
  template, name: " Dev ", style: "Be concrete.", responsibilities: "Review code\n\n Find missing tests ",
  access: "write", web: false, apps: [], servers: [], provider: "anthropic", modelId: "", color: "sky", traits: { tone: 80, detail: 60, initiative: 30 },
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

it("sends only the apps, servers and web access that were turned on", () => {
  expect(Object.keys(creationInput(id, draft, settings, "/work")!)).not.toContain("web");
  const apps = [{ account: "ca_work", app: "gmail", access: "read" as const }];
  const servers = [{ name: "notes", id: "0".repeat(32) }];
  expect(creationInput(id, { ...draft, web: true, apps, servers }, settings, "/work")).toMatchObject({ web: true, apps, servers });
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

const profile: CounterpartProfile = {
  id, templateId: "senior-developer", templateVersion: 1, revision: 3, name: "Atlas", role: "Senior Developer", style: "Be concrete.",
  responsibilities: ["Review code"], model: { kind: "inherit" }, mode: "copilot", status: "active",
};

it("says what archiving stops before it happens", () => {
  const activity = [
    { counterpartId: id, conversationId: "a", title: "Review", state: "working" },
    { counterpartId: id, conversationId: "b", title: "Write", state: "waiting" },
    { counterpartId: "other", conversationId: "c", title: "Plan", state: "working" },
  ] as const;
  const html = renderToStaticMarkup(<ArchiveCounterpart api={{} as DesktopApi} profile={profile} activity={[...activity]} dismiss={() => {}} saved={() => {}} reload={() => {}} />);
  expect(html).toContain("1 chat in progress stop now.");
  expect(html).toContain("1 chat waiting for your approval is cancelled.");
  expect(html).toContain("routines and reminders pause");
  const idle = renderToStaticMarkup(<ArchiveCounterpart api={{} as DesktopApi} profile={profile} activity={[]} dismiss={() => {}} saved={() => {}} reload={() => {}} />);
  expect(idle).toContain("no work stops");
});

it("edits from the saved profile and warns that saving stops current work", () => {
  const html = renderToStaticMarkup(<EditCounterpart api={{} as DesktopApi} profile={profile} settings={settings} working dismiss={() => {}} saved={() => {}} reload={() => {}} />);
  expect(html).toContain('value="Atlas"');
  expect(html).toContain('value="Senior Developer"');
  expect(html).toContain("Saving stops what Atlas is working on now.");
  expect(html).not.toContain("Its model");
  const codex = { ...settings, provider: "codex" } as Settings;
  expect(renderToStaticMarkup(<EditCounterpart api={{} as DesktopApi} profile={profile} settings={codex} working={false} dismiss={() => {}} saved={() => {}} reload={() => {}} />))
    .toContain("Codex cannot ask before it acts");
});

it("lists waiting work before finished work in the Inbox, each under the counterpart that did it", () => {
  const inbox: Inbox = {
    active: [{ counterpartId: id, conversationId: "6f1c1c7e-8f0a-4f43-9d55-2f6e3f0f2a11", title: "Write the review", state: "waiting" }],
    recent: [{ counterpartId: id, conversationId: "6f1c1c7e-8f0a-4f43-9d55-2f6e3f0f2a12", runId: "6f1c1c7e-8f0a-4f43-9d55-2f6e3f0f2a13",
      title: "List the files", outcome: "max_steps", finishedAt: Date.parse("2026-01-02T10:00:00Z") }],
  };
  const html = renderToStaticMarkup(<InboxPanel inbox={inbox} profiles={[profile]} open={() => {}} close={() => {}} />);
  expect(html.indexOf("Write the review")).toBeLessThan(html.indexOf("List the files"));
  expect(html).toContain("Needs your approval");
  expect(html).toMatch(/Max steps · (2 Jan|Jan 2)/);
  expect(html).toContain("Atlas");
  expect(renderToStaticMarkup(<InboxPanel inbox={{ active: [], recent: [] }} profiles={[]} open={() => {}} close={() => {}} />)).toContain("Nothing is waiting for you.");
});

it("offers only a name and colour for the default Dual, whose replies follow its own prompt", () => {
  const dual = { ...profile, id: DEFAULT_COUNTERPART_ID, templateId: "personal", name: "Dual" };
  const html = renderToStaticMarkup(<EditCounterpart api={{} as DesktopApi} profile={dual} settings={settings} working={false}
    dismiss={() => {}} saved={() => {}} reload={() => {}} />);
  expect(html).toContain("Name and colour");
  expect(html).not.toContain("type=\"range\"");
  expect(html).not.toContain("How it should communicate");
});

it("offers a model for one chat or for every chat, and sends the default Dual to Settings", () => {
  const chat = { id, title: "Review", createdAt: 1, counterpartId: id };
  const picker = (props: Partial<Parameters<typeof ModelPicker>[0]>) => renderToStaticMarkup(<ModelPicker api={{} as DesktopApi} profile={profile} chat={chat}
    settings={settings} working dismiss={() => {}} savedChat={() => {}} savedProfile={() => {}} reload={() => {}} openSettings={() => {}} {...props} />);
  expect(picker({})).toContain("This chat only");
  expect(picker({})).not.toContain("Use Atlas&#x27;s model");
  expect(picker({ chat: { ...chat, model: { kind: "configured", provider: "anthropic", modelId: "chat-model" } } })).toMatch(/value="chat-model"[\s\S]*Use Atlas&#x27;s model/);
  expect(picker({ chat: undefined })).toContain("after its first message");
  // Under Codex a counterpart without a model needs one for everything it does, and saving that stops its work.
  expect(picker({ settings: { ...settings, provider: "codex" } as Settings })).toContain("Saving stops what Atlas is working on now.");
  expect(picker({ chat: undefined, profile: { ...profile, id: DEFAULT_COUNTERPART_ID } })).toContain("uses the model in Settings");
});
