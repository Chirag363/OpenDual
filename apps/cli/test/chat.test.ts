import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { call, say, scriptedProvider } from "@opendual/core/providers/scripted";
import { defineTool } from "@opendual/core/tools";
import { startHost } from "@opendual/host";
import { hostIdentityProof, LOOPBACK } from "@opendual/host/config";
import { hostClient } from "@opendual/host-client";
import { conversationSchema } from "@opendual/protocol";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { terminalText } from "../src/terminal.ts";

// Keep one whole path real: a second process signs in from a data directory whose access was really restricted.
vi.unmock("../../host/src/windows-acl.ts");

it("authenticates the terminal chat, runs a tool, and displays a final-only reply", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-cli-"));
  const save = vi.fn(() => "Saved.");
  const tool = defineTool({
    name: "save", description: "Save a test value.", actionClass: "write",
    input: z.object({ text: z.string() }), run: save,
  });
  const scripted = scriptedProvider([call({ name: "save", input: { text: "CLI test" } }), say("Terminal request completed.")]);
  let host: Awaited<ReturnType<typeof startHost>> | undefined;
  try {
    host = await startHost({
      dataDir, port: 0, tools: [tool],
      provider: { id: scripted.id, turn: (request) => scripted.turn({ ...request, onText: undefined }) },
    });
    const child = spawn(process.execPath, [fileURLToPath(new URL("../src/cli.ts", import.meta.url))], {
      env: { ...process.env, OPENDUAL_PORT: new URL(host.url).port, OPENDUAL_DATA_DIR: dataDir },
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    const closed = once(child, "close", { signal: AbortSignal.timeout(4000) });
    child.stdin.end("Save a value.\n");
    try {
      const [exitCode] = await closed;
      expect(exitCode, output).toBe(0);
      expect(output).not.toContain("[y/N]");
      expect(output).toContain("Terminal request completed.");
      expect(save).toHaveBeenCalledTimes(1);
    } finally {
      child.kill();
    }
  } finally {
    await host?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}, 12_000);

it.each([false, true])("only sends credentials on the verified socket (valid proof: %s)", async (validProof) => {
  const token = "test-only-local-secret";
  const received: Array<{ method?: string; path?: string; auth?: string }> = [];
  const server = createServer((request, response) => {
    received.push({ method: request.method, path: request.url, auth: request.headers.authorization });
    const nonce = new URL(request.url ?? "", "http://127.0.0.1").searchParams.get("nonce") ?? "";
    const proof = validProof ? hostIdentityProof(token, port, nonce) : "A".repeat(43);
    response.writeHead(200, { "Content-Type": "application/json", Connection: "close" });
    response.end(JSON.stringify({ proof }));
  });
  server.listen(0, LOOPBACK);
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  try {
    await expect(hostClient(port, token).request("/v1/conversations", conversationSchema, { title: "Test" })).rejects.toThrow();
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ method: "GET", auth: undefined });
    expect(received[0]?.path).toMatch(/^\/v1\/identity\?/);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

it("keeps terminal output inert across streamed chunk boundaries", () => {
  const parts = ["\u001b[32mOpenDual\u001b[0m", "\n\u001b", "[32mtext\u009b\u202e"];
  const visible = parts.map(terminalText).join("");
  expect(visible).toContain("OpenDual\n");
  expect(visible).toMatch(/text$/);
  for (const control of ["\u001b", "\u009b", "\u202e"]) expect(visible).not.toContain(control);
});

it("lists saved chat IDs and reopens a transcript through the terminal", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-reopen-"));
  const host = await startHost({ dataDir, port: 0, provider: scriptedProvider([say("Saved automation result")]) });
  try {
    const port = Number(new URL(host.url).port);
    const { readToken } = await import("@opendual/host/config");
    const client = hostClient(port, readToken(dataDir));
    const chat = await client.request("/v1/conversations", conversationSchema, { title: "Routine chat" });
    const entry = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    async function cli(args: string[], input = "") {
      const child = spawn(process.execPath, [entry, ...args], {
        env: { ...process.env, OPENDUAL_PORT: String(port), OPENDUAL_DATA_DIR: dataDir },
      });
      let output = "";
      const capture = (part: Buffer) => { output += part.toString(); };
      child.stdout.on("data", capture);
      child.stderr.on("data", capture);
      child.stdin.end(input);
      try {
        const [code] = await once(child, "close", { signal: AbortSignal.timeout(5000) });
        expect(code, output).toBe(0);
        return output;
      } finally { child.kill(); }
    }
    expect(await cli(["--chats"])).toContain(chat.id);
    expect(await cli(["--resume", chat.id], "Run it.\n")).toContain("Saved automation result");
    expect(await cli(["--resume", chat.id])).toContain("Saved automation result");
  } finally {
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}, 15_000);
