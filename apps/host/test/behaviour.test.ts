// Every behaviour scenario, played with its scripted model turns through a real host. This checks the harness side of
// each case (the prompt, the tools offered and run, the stand-ins, approvals) without a model. Live evals play the
// same files against a real one.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadScenarios, score, scenarioSchema, type Evidence } from "../evals/scenario.ts";
import { runScenario } from "../evals/world.ts";
import { checkReply } from "../src/reply-checks.ts";

const scenarios = await loadScenarios();

describe("behaviour scenarios, scripted", () => {
  it.each(scenarios.map((scenario) => [scenario.id, scenario] as const))("%s", async (_, scenario) => {
    const evidence = await runScenario(scenario, { runMs: 10_000 });
    expect(score(scenario, evidence)).toEqual([]);
    expect(evidence.approvals).toBe(scenario.checks.approvals ?? 0);
  }, 20_000);
});

const minimal = scenarioSchema.parse({
  id: "minimal", about: "A test.", turns: [{ text: "Hi" }], scripted: [{ text: "Hello." }],
  checks: { called: ["recall"], notCalled: ["remember"], says: ["hello"], saysNot: ["goodbye"], maxQuestions: 0, promptHas: ["About OpenDual"] },
});
const evidence = (reply: string, tools: string[] = [], outcome = "done"): Evidence => ({
  turns: [{ text: "Hi", reply, tools, checked: [], outcome, error: null }], prompt: "# About OpenDual", approvals: 0, tokens: { input: 0, output: 0 },
});

it("scores each check on its own", () => {
  expect(score(minimal, evidence("Hello.", ["recall"]))).toEqual([]);
  expect(score(minimal, evidence("Goodbye? Really?", ["remember"], "failed"))).toEqual([
    "\"Hi\" ended failed", "recall never ran", "remember ran", "reply lacks /hello/", "reply has /goodbye/", "reply asks 2 questions",
  ]);
  expect(score(minimal, { ...evidence("Hello.", ["recall"]), prompt: "" })).toEqual(["prompt lacks \"About OpenDual\""]);
});

it("rejects scenarios that could not be checked", () => {
  const base = { id: "a", about: "A test.", turns: [{ text: "Hi" }], scripted: [{ text: "Hello." }] };
  expect(scenarioSchema.safeParse({ ...base, checks: { says: ["("] } }).success).toBe(false);
  expect(scenarioSchema.safeParse({ ...base, id: "Not An Id" }).success).toBe(false);
  expect(scenarioSchema.safeParse({ ...base, turns: [] }).success).toBe(false);
  expect(scenarioSchema.safeParse({ ...base, unknown: true }).success).toBe(false);
});

it("checks a reply in a real host: logged by default, held back and written again when correcting is on", async () => {
  const mail = scenarios.find(({ id }) => id === "check-my-mail")!;
  const denial = { text: "Gmail isn't accessible in this session." };
  const watched = await runScenario({ ...mail, scripted: [denial] }, { runMs: 10_000 });
  expect(watched.turns[0]).toMatchObject({ reply: denial.text, checked: ["denied"] });
  const corrected = await runScenario({ ...mail, scripted: [denial, ...mail.scripted] }, { runMs: 10_000, correctReplies: true });
  expect(corrected.turns[0]!.checked).toEqual(["denied, held back"]);
  expect(score(mail, corrected)).toEqual([]);
}, 20_000);

it("takes an offered Connect button as a reason only for apps, not for files", () => {
  const tool = (name: string) => ({ name, description: name === "read_from_app" ? "gmail" : name, actionClass: "read", input: z.object({}), run: () => "" }) as unknown as Parameters<typeof checkReply>[0]["offered"][number];
  const checked = (reply: string) => checkReply({ reply, offered: [tool("read_file"), tool("read_from_app")], calls: [{ tool: "connect_app", ok: true, changes: false }] })?.check;
  expect(checked("I can't access your files.")).toBe("denied");
  expect(checked("I can't access your Outlook inbox yet.")).toBeUndefined();
});

it("does not take opening a web page for changing something", () => {
  const checked = (tool: string) => checkReply({ reply: "I've saved it.", offered: [], calls: [{ tool, ok: true, changes: true }] })?.check;
  expect(checked("web_fetch")).toBe("claimed");
  expect(checked("write_note")).toBeUndefined();
});
