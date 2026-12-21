import { mkdirSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptedProvider } from "@opendual/core/providers/scripted";
import { controlResponseSchema, startedSchema } from "@opendual/protocol/controls";
import { afterEach, expect, it, vi } from "vitest";
import type { ZodType } from "zod";
import { readToken } from "../src/config.ts";
import { startHost, type HostOptions } from "../src/host.ts";
import { KeyFile } from "../src/key-file.ts";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const step of cleanup.splice(0).reverse()) await step();
});

const { fetch } = globalThis;
const hostClient = (port: number, token: string) => ({
  async request<T>(path: string, schema: ZodType<T>, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw Object.assign(new Error(text), { status: response.status });
    return schema.parse(JSON.parse(text));
  },
});

async function folder(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "opendual-controls-")));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** A server's host, as main.ts starts it, with restarts counted instead of done. */
async function server(extra: Partial<HostOptions> = {}) {
  const base = await folder();
  const dataDir = join(base, "state", "host");
  const root = join(base, "projects");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(join(root, "site"), { recursive: true });
  const restart = vi.fn();
  const start = async () => {
    const host = await startHost({
      dataDir, port: 0, provider: scriptedProvider([]), serverWorkspace: root,
      manage: { vault: new KeyFile(dataDir), serverRoot: root, restart }, ...extra,
    });
    cleanup.push(() => host.close());
    return { host, client: hostClient(Number(new URL(host.url).port), readToken(dataDir)) };
  };
  const running = await start();
  const ask = async (method: string, ...args: unknown[]) =>
    running.client.request("/v1/control", controlResponseSchema, { method, args });
  return { base, dataDir, root, restart, ask, start, ...running };
}

it("saves a server's keys in a file of its own, never sends them back, and restarts to use them", async () => {
  const { dataDir, ask, restart } = await server();
  const answer = await ask("saveKey", "openai-compatible", "sk-server-only", "https://openrouter.ai/api/v1");
  expect(answer).toMatchObject({ value: { source: "stored", available: true, origin: "https://openrouter.ai" }, restarting: true });
  await vi.waitFor(() => expect(restart).toHaveBeenCalled());
  expect(JSON.stringify(await ask("credential", "openai-compatible", "https://openrouter.ai/api/v1"))).not.toContain("sk-server-only");
  // A key belongs to one server: another address has none.
  expect((await ask("credential", "openai-compatible", "https://api.groq.com")).value).toMatchObject({ source: "missing" });
  expect(new KeyFile(dataDir).saved()).toEqual({ "openai-compatible": { "https://openrouter.ai": "sk-server-only" } });
  await expect(ask("saveKey", "anthropic", "has a space")).rejects.toThrow("without spaces");
  await ask("saveKey", "openai-compatible", null, "https://openrouter.ai/api/v1");
  expect(new KeyFile(dataDir).saved()).toEqual({});
});

it("offers a server's apps without a key, and asks for one to connect", async () => {
  vi.stubEnv("COMPOSIO_API_KEY", "");
  const { ask } = await server();
  expect((await ask("apps")).value).toEqual({ key: { source: "missing", available: true }, connections: [] });
  await expect(ask("connectApp", "gmail")).rejects.toThrow("Add your Composio key first.");
});

it("has no controls on a host that was not given any", async () => {
  const app = await server({ manage: undefined });
  await expect(app.ask("apps")).rejects.toMatchObject({ status: 404 });
  await expect(app.client.request("/v1/restart", startedSchema, {}, "POST")).rejects.toMatchObject({ status: 404 });
});
