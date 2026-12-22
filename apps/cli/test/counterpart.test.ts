import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { say, scriptedProvider } from "@opendual/core/providers/scripted";
import { startHost } from "@opendual/host";
import { readToken } from "@opendual/host/config";
import { hostClient } from "@opendual/host-client";
import { conversationsSchema, counterpartProfileSchema, dualStateSchema } from "@opendual/protocol";
import { expect, it } from "vitest";

it("lists counterparts and chats with the one named, never with someone else", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-cli-"));
  const host = await startHost({ dataDir, port: 0, tools: [], provider: scriptedProvider([say("Hello from Atlas.")]) });
  const port = new URL(host.url).port;
  /** Runs the CLI to the end with one line typed in, and returns what it printed. */
  async function cli(args: string[], typed = "") {
    const child = spawn(process.execPath, [fileURLToPath(new URL("../src/cli.ts", import.meta.url)), ...args], {
      env: { ...process.env, OPENDUAL_PORT: port, OPENDUAL_DATA_DIR: dataDir },
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stdin.end(typed);
    const [code] = await once(child, "close");
    return { code: code as number, output };
  }
  try {
    const client = hostClient(Number(port), readToken(dataDir));
    const create = (name: string) => client.request("/v1/counterparts", counterpartProfileSchema, {
      id: crypto.randomUUID(), templateId: "senior-developer", templateVersion: 1, name, model: { kind: "configured", modelId: "test-model" },
    });
    const atlas = await create("Atlas");

    const list = await cli(["--list"]);
    expect(list.output).toContain("(default)");
    expect(list.output).toMatch(/^Atlas · .+ · Ready$/m);

    // Once the Dual is set up, the list is by area, and nobody from before is left out.
    const area = { id: crypto.randomUUID(), name: "Coding" };
    await client.request("/v1/dual/setup", dualStateSchema, {
      dual: { profession: "senior-engineer", title: "Senior engineer", standards: "", never: "", voice: { tone: 50, detail: 50, initiative: 50 }, areas: [area] },
      bots: [{ id: crypto.randomUUID(), templateId: "code-reviewer", areaId: area.id }],
    });
    expect((await cli(["--list"])).output).toMatch(/\(default\) · Senior engineer · Ready\n\nCoding\nCode reviewer · .+ · Ready\n\nOther bots\nAtlas · /);

    const chat = await cli(["--counterpart", "atlas"], "Hi\n");
    expect(chat.output).toContain("Atlas › Hello from Atlas.");
    expect(await client.request(`/v1/conversations?counterpartId=${atlas.id}`, conversationsSchema)).toHaveLength(1);

    const typo = await cli(["--counterpart", "Altas"], "Hi\n");
    expect(typo).toMatchObject({ code: 1, output: expect.stringContaining('No counterpart is called "Altas". You have: ') });
    const twin = await create("ATLAS");
    const unclear = await cli(["--counterpart", "Atlas"], "Hi\n");
    expect(unclear).toMatchObject({ code: 1, output: expect.stringContaining(twin.id) });
    expect((await cli(["--direct", "--counterpart", "Atlas"])).code).toBe(1);
    // None of the refused ones sent anything to the default Dual.
    expect(await client.request("/v1/conversations", conversationsSchema)).toEqual([]);
  } finally {
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}, 30_000); // starts five CLI processes against a real host
