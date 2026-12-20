import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineTool } from "@opendual/core/tools";
import { call, say, scriptedProvider } from "@opendual/core/providers/scripted";
import { conversationSchema, evalCaseSchema, runSchema } from "@opendual/protocol";
import { expect, it } from "vitest";
import { z, type ZodType } from "zod";
import { readToken } from "../src/config.ts";
import { defaultSettings, startHost } from "../src/host.ts";
import { loadScenarios, scenarioSchema } from "../evals/scenario.ts";

const presence = { kind: "desktop", name: "Test", can: ["text", "owner"] } as const;

it("reports a bad answer as a private, redacted scenario that replays", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-eval-case-"));
  const previousKey = process.env.COMPOSIO_API_KEY;
  const previousKeys = process.env.OPENDUAL_OPENAI_KEYS;
  process.env.COMPOSIO_API_KEY = "composio-private-key";
  process.env.OPENDUAL_OPENAI_KEYS = JSON.stringify({ "https://gpu.lan/v1": "custom-secret-key-123" });
  const provider = scriptedProvider([
    call({ name: "web_fetch", input: { url: "https://private.example/invoice" } }),
    say("Priya, the invoice came from ravi.k@corp.example: https://private.example/invoice"),
  ]);
  const web = defineTool({
    name: "web_fetch", description: "A stand-in page.", actionClass: "read", input: z.looseObject({}),
    run: () => "From ravi.k@corp.example: invoice https://private.example/invoice",
  });
  const host = await startHost({
    dataDir, port: 0, provider, standIns: [web], allowRealApps: false,
    initialSettings: { ...defaultSettings({}), owner: { name: "Priya Raman", timeZone: "Asia/Kolkata" } },
  });
  try {
    const hostToken = readToken(dataDir);
    const auth = { Authorization: `Bearer ${hostToken}` };
    const request = async <T>(path: string, schema: ZodType<T>, body?: object): Promise<T> => {
      const response = await fetch(host.url + path, {
        method: body ? "POST" : "GET", body: body && JSON.stringify(body),
        headers: body ? { ...auth, "Content-Type": "application/json" } : auth,
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(data));
      return schema.parse(data);
    };
    const chat = await request("/v1/conversations", conversationSchema, { title: "Report" });
    const queued = await request("/v1/presence/events", runSchema, { presence, event: {
      type: "owner.message", conversationId: chat.id,
      text: `Priya Raman asks: who sent the invoice at https://private.example/invoice? Key custom-secret-key-123 Token ${hostToken}`,
    } });
    await expect.poll(async () => (await request(`/v1/runs/${queued.id}`, runSchema)).status).toBe("finished");
    const saved = await request(`/v1/runs/${queued.id}/eval-case`, evalCaseSchema, {});
    expect(saved.id).toMatch(/^reported-[a-f0-9]{12}$/);
    const path = join(dataDir, "evals", "scenarios", `${saved.id}.json`);
    const scenario = scenarioSchema.parse(JSON.parse(await readFile(path, "utf8")));
    expect(scenario.turns[0]!.text).toBe("Sam asks: who sent the invoice at https://example.com/1? Key [key] Token [key]");
    expect(scenario.standIns.web_fetch?.result).toBe("From person1@example.com: invoice https://example.com/1");
    expect(scenario.scripted.at(-1)?.text).toBe("Sam, the invoice came from person1@example.com: https://example.com/1");
    expect(JSON.stringify(scenario)).not.toMatch(/Priya|Raman|ravi\.k|private\.example|composio-private-key|custom-secret-key/);
    expect(JSON.stringify(scenario)).not.toContain(hostToken);
    expect((await loadScenarios(join(dataDir, "evals", "scenarios"))).map(({ id }) => id)).toEqual([saved.id]);
    // Replaying a report must not disconnect apps in the host that is still running.
    expect(process.env.COMPOSIO_API_KEY).toBe("composio-private-key");
  } finally {
    await host.close();
    if (previousKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = previousKey;
    if (previousKeys === undefined) delete process.env.OPENDUAL_OPENAI_KEYS;
    else process.env.OPENDUAL_OPENAI_KEYS = previousKeys;
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 30_000);
