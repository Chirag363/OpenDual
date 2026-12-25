// What each service says is left: asked only of that service, with only its own key, and never repeated word for word.
import type { ModelService, Spending } from "@opendual/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { serviceUsage } from "../src/service-usage.ts";

const service = (id: string, baseUrl?: string): ModelService => ({ id, name: id, provider: baseUrl ? "openai-compatible" : id as "codex", ...(baseUrl && { baseUrl }) });
const row = { counterpartId: "11111111-1111-4111-8111-111111111111", model: "m", inputTokens: 10, outputTokens: 5 };
const spending: Spending = { days: ["2026-12-23", "2026-12-24"], rows: [
  { ...row, day: "2026-12-23", provider: "openai-compatible", service: "deepseek" }, { ...row, day: "2026-12-24", provider: "openai-compatible", service: "deepseek" },
  { ...row, day: "2026-12-24", provider: "codex" }, // from before services were recorded
  { ...row, day: "2026-12-24", provider: "openai-compatible" },
] };
const services = [service("codex"), service("deepseek", "https://api.deepseek.com/v1"), service("openrouter", "https://openrouter.ai/api/v1"), service("opencode", "https://opencode.ai/inference/openai/v1"), service("ollama", "http://localhost:11434/v1")];
/** One row above was saved without the service it came from. */
const OLDER = "Tokens used before you updated OpenDual are not counted here.";
const plan = { limits: [{ minutes: 300, usedPercent: 42, resetsAt: 5 }], amounts: [] };

afterEach(() => { vi.unstubAllGlobals(); });

it("reads limits and credits where a service tells them, and says so where it does not", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    asked.push(`${url.href} ${new Headers(init.headers).get("authorization")} ${init.redirect}`);
    return Response.json(url.host === "openrouter.ai" ? { data: { limit: null, limit_remaining: null, usage_daily: 0.5, usage_monthly: 12 } }
      : { is_available: true, balance_infos: [{ currency: "USD", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }] });
  });
  const usage = await serviceUsage(services, spending, { keyFor: (url) => `key-of-${new URL(url!).host}`, chatGpt: async () => plan });
  expect(usage.map(({ id, limits, amounts, tokens }) => ({ id, limits: limits.length, amounts, tokens }))).toEqual([
    { id: "codex", limits: 1, amounts: [], tokens: { today: 15, month: 15 } },
    { id: "deepseek", limits: 0, amounts: [{ label: "Credits left", value: "$110.00" }], tokens: { today: 15, month: 30 } },
    { id: "openrouter", limits: 0, amounts: [{ label: "Spent today", value: "$0.50" }, { label: "Spent this month", value: "$12.00" }], tokens: { today: 0, month: 0 } },
    { id: "opencode", limits: 0, amounts: [], tokens: { today: 0, month: 0 } },
    { id: "ollama", limits: 0, amounts: [], tokens: { today: 0, month: 0 } },
  ]);
  expect(usage.map(({ note }) => note)).toEqual([null, OLDER, OLDER, expect.stringContaining("cannot read your credits from opencode"), expect.stringContaining("Runs on the same computer as OpenDual")]);
  expect(asked.sort()).toEqual(["https://api.deepseek.com/user/balance Bearer key-of-api.deepseek.com error", "https://openrouter.ai/api/v1/key Bearer key-of-openrouter.ai error"]);
});

it("speaks plainly of a server it has no name for", async () => {
  const [usage] = await serviceUsage([{ ...service("custom", "https://models.example/v1"), name: "Custom server" }], { ...spending, rows: [] }, { keyFor: () => undefined, chatGpt: async () => plan });
  expect(usage?.note).toBe("OpenDual cannot read your credits from this server. These are the tokens OpenDual used.");
});

it("shows an OpenCode Go plan's limits, and says when the key has no plan", async () => {
  const go = [service("opencode-go", "https://opencode.ai/inference/go/openai/v1")];
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    asked.push(url.href);
    return Response.json({ usage: { rolling: { status: "ok", percent: 30, resetsAt: "2026-12-24T15:00:00.000Z" }, weekly: { status: "rate-limited", percent: 100, resetsAt: "2026-12-28T00:00:00.000Z" }, monthly: { status: "ok", percent: 5, resetsAt: null } } });
  });
  const ask = () => serviceUsage(go, { days: spending.days, rows: [] }, { keyFor: () => "k", chatGpt: async () => plan });
  expect(await ask()).toMatchObject([{ note: null, amounts: [], limits: [
    { minutes: 300, usedPercent: 30, resetsAt: Date.parse("2026-12-24T15:00:00Z") }, { minutes: 10_080, usedPercent: 100 }, { minutes: 43_200, usedPercent: 5, resetsAt: null },
  ] }]);
  expect(asked).toEqual(["https://opencode.ai/inference/go/v1/usage"]);
  vi.stubGlobal("fetch", async () => new Response("OpenCode Go subscription required.", { status: 403 }));
  expect(await ask()).toMatchObject([{ limits: [], note: "This key has no active opencode-go plan." }]);
});

it("keeps the other services when one cannot be asked, without its own words", async () => {
  vi.stubGlobal("fetch", async () => new Response("bad key sk-secret", { status: 401 }));
  const usage = await serviceUsage(services.slice(0, 2), spending, { keyFor: () => "sk-secret", chatGpt: async () => plan });
  expect(usage[0]).toMatchObject({ limits: plan.limits, note: null });
  expect(usage[1]).toMatchObject({ amounts: [], tokens: { month: 30 }, note: expect.stringMatching(/^Could not ask deepseek\./) });
  expect(JSON.stringify(usage)).not.toContain("sk-secret");
});

it("does not let one slow service hold up the rest", async () => {
  vi.useFakeTimers();
  try {
    const usage = serviceUsage(services.slice(0, 1), spending, { keyFor: () => undefined, chatGpt: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(6_000);
    expect((await usage)[0]).toMatchObject({ tokens: { today: 15 }, note: expect.stringMatching(/^Could not ask codex\./) });
  } finally {
    vi.useRealTimers();
  }
});
